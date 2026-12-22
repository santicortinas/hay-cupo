-- Planes por cantidad de clases al mes: la alumna reserva donde hay lugar hasta usarlas. Y la dueña puede frenarle las reservas.
set local lock_timeout = '5s';

-- Un plan es por semana (veces) o por mes (clases), nunca las dos.
alter table planes alter column veces drop not null, add column clases smallint check (clases between 1 and 60),
  add constraint por_semana_o_por_mes check ((veces is null) <> (clases is null));

-- 'plan': la reservó con las clases de su plan del mes.
alter table lugares drop constraint lugares_tipo_check, add constraint lugares_tipo_check check (tipo in ('fija', 'recupera', 'plan'));

-- Aparte de alumnas, porque esa tabla también la ve la profe.
create table reservas_frenadas (
  alumna_id uuid primary key,
  estudio_id uuid not null,
  desde timestamptz not null default now(),
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade
);
alter table reservas_frenadas enable row level security;
create policy ver on reservas_frenadas for select to hc_app using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select on reservas_frenadas to hc_app;

create function frenar_reservas(p_alumna uuid, p_si boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if not exists (select from alumnas where id = p_alumna and estudio_id = e and activa) then raise exception 'No encontramos a esa alumna.'; end if;
  if p_si then
    insert into reservas_frenadas (alumna_id, estudio_id) values (p_alumna, e) on conflict do nothing;
  else
    delete from reservas_frenadas where alumna_id = p_alumna;
  end if;
end $$;

-- Cuántas clases de su plan lleva usadas ese mes. Se cuenta cada vez, sin guardar un saldo que pueda quedar mal.
-- Avisar tarde la usa igual. Avisar a tiempo, o que la cancele el estudio, la devuelve.
create function clases_usadas(p_alumna uuid, p_dia date) returns integer language sql stable set search_path = public, pg_temp as $$
  select count(*)::int from lugares l join clases c on c.id = l.clase_id
  where l.alumna_id = p_alumna and l.tipo = 'plan' and c.cancelada is null and l.a_tiempo is distinct from true
    and date_trunc('month', dia_de(c.inicio)::timestamp) = date_trunc('month', p_dia::timestamp);
$$;

-- Por qué no puede reservar con su plan. null: puede. Lo mismo que traba, pero sin una recuperación.
create function traba_plan(p_alumna uuid, c clases) returns text language sql stable set search_path = public, pg_temp as $$
  select case
    when p.clases is null then 'La alumna no tiene un plan por mes.'
    when c.cancelada is not null then 'Esa clase está cancelada.'
    when c.inicio <= now() then 'Esa clase ya empezó.'
    when dia_de(c.inicio) >= date_trunc('month', hoy()::timestamp) + interval '2 months' then 'Todavía no se puede reservar esa clase.'
    when exists (select from pausas x where x.alumna_id = p_alumna and dia_de(c.inicio) >= x.desde and dia_de(c.inicio) < x.vuelve)
      then 'La alumna está en pausa ese día.'
    when exists (select from lugares l where l.clase_id = c.id and l.alumna_id = p_alumna) then 'La alumna ya está anotada en esa clase.'
    when clases_usadas(p_alumna, dia_de(c.inicio)) >= p.clases then 'La alumna ya usó las clases de su plan de ese mes.'
    when (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) >= c.cupo
      then 'No quedan camas libres en esa clase.'
  end
  from (select (select q.clases from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = p_alumna) as clases) p;
$$;

-- Quien la llama ya trabó el estudio.
create function reservar_plan(p_alumna uuid, c clases, p_cama integer) returns integer
language plpgsql set search_path = public, pg_temp as $$
declare k integer; motivo text := traba_plan(p_alumna, c);
begin
  if motivo is not null then raise exception '%', motivo; end if;
  select n into k from generate_series(1, c.cupo) n
  where (p_cama is null or n = p_cama)
    and not exists (select from lugares o where o.clase_id = c.id and o.cama = n and o.falta_avisada is null)
  order by n limit 1;
  if k is null then raise exception 'Esa cama se acaba de ocupar. Elegí otra.'; end if;
  insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) values (c.estudio_id, c.id, p_alumna, k, 'plan');
  delete from alertas where clase_id = c.id and alumna_id = p_alumna;
  perform anotar(c.id, p_alumna, 'Clase reservada');
  return k;
end $$;

create function asignar_plan(p_alumna uuid, p_clase uuid, p_cama integer) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases;
begin
  if not exists (select from alumnas where id = p_alumna and estudio_id = e and activa) then raise exception 'No encontramos a esa alumna.'; end if;
  select * into c from clases where id = p_clase and estudio_id = e;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  return reservar_plan(p_alumna, c, p_cama);
end $$;

-- Quiénes pueden usar su plan en esta clase, y cuántas les quedan ese mes. Solo le responde a la dueña.
create function candidatas_plan(p_clase uuid) returns table (alumna uuid, nombre text, quedan integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.nombre, p.clases - clases_usadas(a.id, dia_de(c.inicio))
  from clases c join planes p on p.estudio_id = c.estudio_id and p.clases is not null
  join planes_alumna x on x.plan_id = p.id join alumnas a on a.id = x.alumna_id and a.activa
  where c.id = p_clase and c.estudio_id = mi_estudio() and soy_duena() and traba_plan(a.id, c) is null;
$$;

create or replace function salida_de_recuperacion() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (select from alumnas where id = old.alumna_id) then
    perform anotar(old.clase_id, old.alumna_id, case old.tipo when 'plan' then 'Reserva quitada' else 'Recuperación quitada' end);
  end if;
  return null;
end $$;
drop trigger salida_de_recuperacion on lugares;
create trigger salida_de_recuperacion after delete on lugares for each row
  when (old.tipo <> 'fija' and old.falta_avisada is null) execute function salida_de_recuperacion();

-- Lo que sigue ya existía: cambia solo lo necesario para que valga también para las clases del plan.

create or replace function quitar_recuperacion(p_lugar uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); l lugares;
begin
  select x.* into l from lugares x join clases c on c.id = x.clase_id
  where x.id = p_lugar and x.estudio_id = e and x.tipo <> 'fija' and x.falta_avisada is null
    and c.inicio > now() and c.cancelada is null;
  if not found then raise exception 'Esa clase ya empezó o la alumna ya no está anotada.'; end if;
  update recuperaciones set usada_en = null where usada_en = l.id;
  delete from lugares where id = l.id;
  perform congelar(e);
  -- La cama que se liberó puede ser la de una alumna fija que estaba afuera.
  perform completar(e);
end $$;

create or replace function reabrir_clase(p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases;
begin
  select k.* into c from clases k join horarios h on h.id = k.horario_id
  where k.id = p_clase and k.estudio_id = e and k.cancelada is not null and h.activo;
  if not found then raise exception 'Esa clase no se puede volver a abrir.'; end if;
  if c.inicio <= now() then raise exception 'Esa clase ya pasó.'; end if;
  if exists (select from recuperaciones r join lugares l on l.id = r.lugar_id
             where l.clase_id = c.id and r.por_cancelacion and r.usada_en is not null) then
    raise exception 'No se puede volver a abrir: una alumna ya usó la recuperación de esta clase.';
  end if;
  delete from recuperaciones r using lugares l where l.id = r.lugar_id and l.clase_id = c.id and r.por_cancelacion;
  -- Se arma de nuevo con las fijas de hoy, por si algo cambió mientras estaba cancelada.
  delete from lugares where clase_id = c.id and falta_avisada is null and tipo <> 'plan';
  update clases set cancelada = null where id = c.id;
  -- Quien había avisado tarde a su recuperación la vuelve a perder: la clase al final se da.
  update recuperaciones r set usada_en = l.id from lugares l
  where l.clase_id = c.id and l.tipo = 'recupera' and l.a_tiempo = false and r.id = l.recuperacion_id and r.usada_en is null;
  perform completar(e);
end $$;

create or replace function completar(e uuid) returns void language sql set search_path = public, pg_temp as $$
  insert into clases (estudio_id, horario_id, inicio, profe_id, cupo)
  select h.estudio_id, h.id, x.inicio, h.profe_id, h.cupo
  from estudios s
  join horarios h on h.estudio_id = s.id and h.activo
  cross join lateral generate_series(hoy()::timestamp, s.clases_hasta::timestamp, interval '1 day') d
  cross join lateral (select (d + h.hora) at time zone 'America/Argentina/Buenos_Aires' as inicio) x
  where s.id = e and extract(isodow from d) = h.dia and x.inicio > now()
    and not exists (select from clases c where c.horario_id = h.id
      and date_trunc('week', dia_de(c.inicio)::timestamp) = date_trunc('week', d))
    and not exists (select from clases c where c.estudio_id = e and c.inicio = x.inicio
      and c.cancelada is distinct from 'Horario dado de baja')
  on conflict do nothing;

  delete from lugares l using clases c, pausas p
  where c.id = l.clase_id and c.estudio_id = e and c.inicio > now() and c.cancelada is null
    and l.tipo <> 'recupera' and l.falta_avisada is null and p.alumna_id = l.alumna_id
    and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve
    and not exists (select from recuperaciones r where r.lugar_id = l.id);

  insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo)
  select c.estudio_id, c.id, f.alumna_id, f.cama, 'fija'
  from clases c join fijas f on f.horario_id = c.horario_id
  where c.estudio_id = e and c.inicio > now() and c.cancelada is null and f.cama <= c.cupo
    and not exists (select from pausas p where p.alumna_id = f.alumna_id
      and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve)
  on conflict do nothing;
$$;

create or replace function cambiar_horario(p_horario uuid, p_dia integer, p_hora time, p_profe uuid, p_cupo integer) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h horarios; ocupada integer; soltadas integer := 0;
begin
  select * into h from horarios where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  if p_dia is null or p_dia not between 1 and 7 or p_hora is null then raise exception 'Elegí el día y la hora.'; end if;
  if p_cupo is null or p_cupo not between 1 and 30 then raise exception 'Las camas tienen que ser entre 1 y 30.'; end if;
  if not exists (select from miembros where id = p_profe and estudio_id = e and activo) then raise exception 'Elegí la profe.'; end if;
  if exists (select from horarios where estudio_id = e and dia = p_dia and hora = p_hora and activo and id <> h.id) then
    raise exception 'Ya hay una clase ese día a esa hora.';
  end if;
  if h.dia <> p_dia or h.hora <> p_hora then
    -- Quien recuperaba eligió esa fecha y hora: no se la muda, su recuperación vuelve a estar disponible.
    update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
    where r.usada_en = l.id and l.falta_avisada is null and c.horario_id = h.id and c.inicio > now() and c.cancelada is null;
    get diagnostics soltadas = row_count;
    soltadas := soltadas + (select count(*) from lugares l join clases c on c.id = l.clase_id
      where l.tipo = 'plan' and l.falta_avisada is null and c.horario_id = h.id and c.inicio > now() and c.cancelada is null);
    delete from lugares l using clases c where c.id = l.clase_id and c.horario_id = h.id and c.inicio > now()
      and c.cancelada is null and l.tipo <> 'fija' and l.falta_avisada is null;
    update clases c set inicio = x.inicio
    from (select k.id, (date_trunc('week', dia_de(k.inicio)::timestamp) + make_interval(days => p_dia - 1) + p_hora)
            at time zone 'America/Argentina/Buenos_Aires' as inicio
          from clases k where k.horario_id = h.id and k.inicio > now() and k.cancelada is null) x
    where c.id = x.id and x.inicio > now()
      and not exists (select from clases o where o.estudio_id = e and o.inicio = x.inicio and o.horario_id <> h.id
        and o.cancelada is distinct from 'Horario dado de baja');
  end if;
  select max(cama) into ocupada from (
    select cama from fijas where horario_id = h.id
    union all
    select l.cama from lugares l join clases c on c.id = l.clase_id
    where c.horario_id = h.id and c.inicio > now() and c.cancelada is null and l.falta_avisada is null) x;
  if ocupada > p_cupo then raise exception 'La cama % está ocupada. Liberala antes de sacar camas.', ocupada; end if;
  update horarios set dia = p_dia, hora = p_hora, profe_id = p_profe, cupo = p_cupo where id = h.id;
  update clases set cupo = p_cupo, profe_id = case when profe_id = h.profe_id then p_profe else profe_id end
  where horario_id = h.id and inicio > now();
  perform congelar(e);
  perform completar(e);
  return soltadas;
end $$;

create or replace function terminar_horario(p_horario uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); soltadas integer;
begin
  update horarios set activo = false where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  delete from fijas where horario_id = p_horario;
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and c.horario_id = p_horario and c.inicio > now();
  get diagnostics soltadas = row_count;
  soltadas := soltadas + (select count(*) from lugares l join clases c on c.id = l.clase_id
    where l.tipo = 'plan' and l.falta_avisada is null and c.horario_id = p_horario and c.inicio > now() and c.cancelada is null);
  perform congelar(e);
  delete from lugares l using clases c where c.id = l.clase_id and c.horario_id = p_horario and c.inicio > now()
    and l.falta_avisada is null and not exists (select from recuperaciones r where r.lugar_id = l.id);
  -- Las que tienen faltas quedan, para no perder el registro ni de dónde salió la recuperación.
  delete from clases c where c.horario_id = p_horario and c.inicio > now()
    and not exists (select from lugares l where l.clase_id = c.id) and not exists (select from cambios k where k.clase_id = c.id);
  update clases set cancelada = 'Horario dado de baja' where horario_id = p_horario and inicio > now() and cancelada is null;
  return soltadas;
end $$;

create or replace function poner_fija(p_horario uuid, p_cama integer, p_alumna uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h horarios;
begin
  select * into h from horarios where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  if p_cama is null or p_cama not between 1 and h.cupo then raise exception 'Esa cama no existe en este horario.'; end if;
  if not exists (select from alumnas where id = p_alumna and estudio_id = e) then raise exception 'Elegí la alumna.'; end if;
  if exists (select from fijas where horario_id = h.id and cama = p_cama) then raise exception 'Esa cama ya tiene alumna fija.'; end if;
  if exists (select from fijas where horario_id = h.id and alumna_id = p_alumna) then
    raise exception 'Esa alumna ya tiene cama en este horario.';
  end if;
  insert into fijas (estudio_id, horario_id, alumna_id, cama) values (e, h.id, p_alumna, p_cama);
  -- Donde ya venía a recuperar, ese lugar pasa a ser el fijo y la recuperación le queda para otra clase.
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and l.alumna_id = p_alumna and c.horario_id = h.id and c.inicio > now() and c.cancelada is null and l.falta_avisada is null;
  update lugares l set tipo = 'fija', recuperacion_id = null from clases c
  where c.id = l.clase_id and l.alumna_id = p_alumna and c.horario_id = h.id and c.inicio > now() and c.cancelada is null
    and l.tipo <> 'fija' and l.falta_avisada is null;
  perform congelar(e);
  perform completar(e);
  return sin_lugar(p_alumna);
end $$;

create or replace function alumna_panel() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  perform asegurar(a.estudio_id);
  return (select json_build_object(
    'nombre', a.nombre, 'estudio', s.nombre, 'horas', s.horas_aviso,
    'whatsapp', (select g.whatsapp from paginas g where g.estudio_id = s.id and g.publicada),
    'frenada', exists (select from reservas_frenadas f where f.alumna_id = a.id),
    'plan', (select json_build_object('clases', q.clases, 'usadas', clases_usadas(a.id, hoy()),
        'proximo', clases_usadas(a.id, (date_trunc('month', hoy()::timestamp) + interval '1 month')::date))
      from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null),
    'pausa', (select json_build_object('desde', p.desde, 'vuelve', p.vuelve) from pausas p where p.alumna_id = a.id and p.vuelve > hoy()),
    'recuperar', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.vence >= hoy() - 31 and v.vence >= hoy()), '[]'),
    'clases', coalesce((select json_agg(json_build_object(
        'lugar', l.id, 'fecha', dia_de(c.inicio), 'hora', to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', m.nombre, 'recupera', l.tipo = 'recupera', 'delPlan', l.tipo = 'plan', 'cancelada', c.cancelada is not null, 'falta', l.falta_avisada is not null,
        'aTiempo', now() <= c.inicio - make_interval(hours => s.horas_aviso)) order by c.inicio)
      from lugares l join clases c on c.id = l.clase_id join miembros m on m.id = c.profe_id
      where l.alumna_id = a.id and c.inicio > now() and c.inicio < now() + interval '28 days'
        and c.cancelada is distinct from 'Horario dado de baja'), '[]'),
    'opciones', coalesce((select json_agg(json_build_object(
        'clase', o.id, 'fecha', dia_de(o.inicio), 'hora', to_char(o.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', o.profe, 'libre', o.libre, 'alerta', exists (select from alertas t where t.clase_id = o.id and t.alumna_id = a.id)) order by o.inicio)
      from (
        select u.id, u.inicio, u.profe, bool_or(u.motivo is null) as libre from (
        select c.id, c.inicio, m.nombre as profe, t.motivo
        from recuperaciones r join clases c on c.estudio_id = r.estudio_id and c.inicio > now() and dia_de(c.inicio) <= r.vence + 31
        join miembros m on m.id = c.profe_id
        cross join lateral (select traba(r, c) as motivo) t
        where r.alumna_id = a.id and r.usada_en is null and r.vence >= hoy() - 31
        union all
        select c.id, c.inicio, m.nombre, traba_plan(a.id, c)
        from clases c join miembros m on m.id = c.profe_id
        where c.estudio_id = a.estudio_id and c.inicio > now()
          and exists (select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null)) u
        where (u.motivo is null or u.motivo = 'No quedan camas libres en esa clase.')
          and not exists (select from reservas_frenadas f where f.alumna_id = a.id)
        group by u.id, u.inicio, u.profe) o), '[]'))
  from estudios s where s.id = a.estudio_id);
end $$;

create or replace function alumna_reservar(p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); r recuperaciones; c clases;
begin
  perform from estudios where id = a.estudio_id for update;
  if exists (select from reservas_frenadas where alumna_id = a.id) then
    raise exception 'Tu estudio congeló tus reservas. Escribiles para resolverlo.';
  end if;
  select * into c from clases where id = p_clase and estudio_id = a.estudio_id;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  select x.* into r from recuperaciones x where x.alumna_id = a.id and x.usada_en is null and x.vence >= hoy() - 31
  order by traba(x, c) is not null, x.vence limit 1;
  -- Primero lo que tiene para recuperar, porque vence. Si ahí no puede, usa su plan del mes.
  if (r.id is null or traba(r, c) is not null) and exists (
      select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null) then
    perform reservar_plan(a.id, c, null);
    return;
  end if;
  if r.id is null then raise exception 'No tenés clases para recuperar.'; end if;
  perform reservar(r, c, null);
  perform anotar(c.id, a.id, 'Recuperación reservada');
end $$;

create or replace function alumna_alerta(p_clase uuid, p_poner boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  if not p_poner then
    delete from alertas where alumna_id = a.id and clase_id = p_clase;
    return;
  end if;
  if exists (select from reservas_frenadas where alumna_id = a.id) then
    raise exception 'Tu estudio congeló tus reservas. Escribiles para resolverlo.';
  end if;
  if not exists (select from recuperaciones r join clases c on c.id = p_clase and c.estudio_id = r.estudio_id
      where r.alumna_id = a.id and r.usada_en is null and traba(r, c) = 'No quedan camas libres en esa clase.')
    and not exists (select from clases c where c.id = p_clase and c.estudio_id = a.estudio_id and traba_plan(a.id, c) = 'No quedan camas libres en esa clase.') then
    raise exception 'Esa clase cambió. Mirá de nuevo los lugares.';
  end if;
  insert into alertas (alumna_id, clase_id, estudio_id) values (a.id, p_clase, a.estudio_id) on conflict do nothing;
end $$;

create or replace function avisos_pendientes() returns table (endpoint text, p256dh text, auth text, fecha date, hora text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := coalesce(mi_estudio(), (select estudio_id from cuentas_alumna where usuario_id = current_setting('app.usuario', true)));
begin
  if not exists (select from alertas where estudio_id = e) then return; end if;
  delete from alertas t using clases c where c.id = t.clase_id and t.estudio_id = e and c.inicio <= now();
  return query
  with puede as (
    select t.alumna_id, t.clase_id, t.avisada, not exists (select from reservas_frenadas f where f.alumna_id = t.alumna_id) and (traba_plan(t.alumna_id, c) is null
      or exists (select from recuperaciones r where r.alumna_id = t.alumna_id and r.usada_en is null and traba(r, c) is null)) as si
    from alertas t join clases c on c.id = t.clase_id where t.estudio_id = e for update of t),
  cambia as (
    update alertas t set avisada = case when p.si then now() end from puede p
    where t.alumna_id = p.alumna_id and t.clase_id = p.clase_id and p.si = (t.avisada is null)
    returning t.alumna_id, t.clase_id, t.avisada)
  select s.endpoint, s.p256dh, s.auth, dia_de(c.inicio), to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI')
  from cambia x join suscripciones s on s.alumna_id = x.alumna_id join clases c on c.id = x.clase_id
  where x.avisada is not null;
end $$;

create or replace function alumna_progreso() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); este date := date_trunc('month', hoy()::timestamp)::date; semana date := date_trunc('week', hoy()::timestamp)::date;
begin
  perform asegurar(a.estudio_id);
  return (
    with todas as materialized (
      select l.id, l.tipo, dia_de(c.inicio) as dia, c.inicio, m.nombre as profe, c.cancelada is not null as cancelada,
        l.falta_avisada is not null as falta, c.inicio + interval '1 hour' <= now() as paso
      from lugares l join clases c on c.id = l.clase_id join miembros m on m.id = c.profe_id
      where l.alumna_id = a.id and c.cancelada is distinct from 'Horario dado de baja'),
    vino as (select *, row_number() over (order by inicio) as n from todas where paso and not falta and not cancelada),
    -- Su horario fijo de este mes, más lo que recupera de otros meses. Avisar que no va la descuenta, y recuperarla la devuelve.
    fijas_mes as (select * from todas where tipo = 'fija' and date_trunc('month', dia::timestamp) = este),
    mes as (
      select exists (select from todas x where x.id in (t.id, r.usada_en) and not x.falta and not x.cancelada) as anotada,
        exists (select from vino v where v.id in (t.id, r.usada_en)) as hecha
      from fijas_mes t left join recuperaciones r on r.lugar_id = t.id where not t.cancelada or r.id is not null
      union all
      select true, t.paso from todas t
      where t.tipo = 'recupera' and not t.falta and not t.cancelada and date_trunc('month', t.dia::timestamp) = este
        and not exists (select from recuperaciones r join fijas_mes f on f.id = r.lugar_id where r.usada_en = t.id)),
    -- Una semana sin clases (feriado, pausa) no corta la racha. La actual suma si ya vino, pero no corta.
    semanas as (
      select date_trunc('week', dia::timestamp)::date as s, bool_or(not falta) as si
      from todas where paso and not cancelada group by 1)
    select json_build_object(
      'nombre', a.nombre, 'estudio', e.nombre, 'hoy', hoy(), 'vePlan', coalesce(k.alumna_ve, true),
      -- Con un plan por mes, cuenta sobre las clases del plan.
      'mes', coalesce((select json_build_object('total', greatest(q.clases, u), 'anotadas', u,
          'hechas', (select count(*) from vino where tipo = 'plan' and date_trunc('month', dia::timestamp) = este))
        from planes_alumna x join planes q on q.id = x.plan_id and q.clases is not null cross join lateral clases_usadas(a.id, hoy()) u
        where x.alumna_id = a.id), (select json_build_object('total', count(*), 'anotadas', count(*) filter (where anotada), 'hechas', count(*) filter (where hecha)) from mes)),
      'anio', (select count(*) from vino where extract(year from dia) = extract(year from hoy())),
      'total', (select count(*) from vino),
      'racha', (select count(*) from semanas where si and s > coalesce((select max(s) from semanas where not si and s < semana), '-infinity')),
      'hitos', coalesce((select json_agg(json_build_object('n', n, 'fecha', dia) order by n) from vino
        where n in (10, 25, 50, 100) or n % 100 = 0), '[]'),
      'historial', coalesce((select json_agg(json_build_object('id', id, 'fecha', dia, 'hora', to_char(inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', profe, 'recupera', tipo = 'recupera', 'cancelada', cancelada, 'falta', falta) order by inicio desc)
        from todas where paso and dia >= este - interval '11 months'), '[]'))
    from estudios e left join cobros k on k.estudio_id = e.id where e.id = a.estudio_id);
end $$;

create or replace function alumna_plan() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); k cobros;
begin
  select * into k from cobros where estudio_id = a.estudio_id;
  if not coalesce(k.alumna_ve, true) then return null; end if;
  return json_build_object(
    'planes', coalesce((select json_agg(json_build_object('nombre', p.nombre, 'descripcion', p.descripcion, 'precio', p.precio, 'suyo', x.plan_id is not null)
        order by p.veces nulls last, p.clases, p.precio)
      from planes p left join planes_alumna x on x.plan_id = p.id and x.alumna_id = a.id
      where p.estudio_id = a.estudio_id and (p.activo or x.plan_id is not null)), '[]'),
    'alias', k.alias,
    'cuotas', coalesce((select json_agg(json_build_object('mes', q.mes, 'plan', q.plan, 'monto', q.monto, 'pagado', pagado(q.id), 'vence', q.vence,
        'vencida', q.vence < hoy() and pagado(q.id) < q.monto,
        'pagos', coalesce((select json_agg(json_build_object('monto', p.monto, 'fecha', p.fecha, 'medio', p.medio) order by p.fecha)
          from pagos p where p.cuota_id = q.id and p.anulado is null), '[]')) order by q.mes desc)
      from cuotas q where q.alumna_id = a.id and (q.mes > hoy() - 366 or pagado(q.id) < q.monto)), '[]'));
end $$;

create or replace function pagina_publica(p_slug text) returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'nombre', e.nombre, 'publicada', p.publicada, 'descripcion', p.descripcion, 'direccion', p.direccion,
    'whatsapp', p.whatsapp, 'color', p.color, 'logo', p.logo_version,
    'horarios', coalesce((select json_agg(json_build_object('dia', h.dia, 'horas', h.horas) order by h.dia) from (
        select dia, json_agg(to_char(hora, 'HH24:MI') order by hora) as horas
        from horarios where estudio_id = e.id and activo group by dia) h), '[]'),
    'planes', case when p.con_precios then (select json_agg(json_build_object('nombre', x.nombre, 'descripcion', x.descripcion, 'precio', x.precio) order by x.veces nulls last, x.clases, x.precio)
      from planes x where x.estudio_id = e.id and x.activo) end)
  from estudios e join paginas p on p.estudio_id = e.id
  where e.slug = p_slug and (p.publicada or (soy_duena() and e.id = mi_estudio()));
$$;

drop function guardar_plan(uuid, text, text, integer, integer);
create or replace function guardar_plan(p_id uuid, p_nombre text, p_descripcion text, p_veces integer, p_precio integer, p_clases integer default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := trim(p_nombre); d text := nullif(trim(p_descripcion), ''); i uuid;
begin
  if n is null or length(n) not between 1 and 60 then raise exception 'Escribí el nombre del plan, de hasta 60 letras.'; end if;
  if length(d) > 200 then raise exception 'La descripción puede tener 200 letras como máximo.'; end if;
  if (p_veces is null) = (p_clases is null) then raise exception 'Elegí cuántas veces por semana o cuántas clases por mes.'; end if;
  if p_clases not between 1 and 60 then raise exception 'Las clases por mes van de 1 a 60.'; end if;
  if p_veces not between 1 and 7 then raise exception 'Las veces por semana van de 1 a 7.'; end if;
  if p_precio is null or p_precio not between 1 and 10000000 then raise exception 'El precio puede ser de $1 a $10.000.000.'; end if;
  if exists (select from planes where estudio_id = e and activo and lower(nombre) = lower(n) and id is distinct from p_id) then
    raise exception 'Ya tenés un plan con ese nombre.';
  end if;
  if p_id is null then
    insert into planes (estudio_id, nombre, descripcion, veces, clases, precio) values (e, n, d, p_veces, p_clases, p_precio) returning id into i;
  else
    update planes set nombre = n, descripcion = d, veces = p_veces, clases = p_clases, precio = p_precio where id = p_id and estudio_id = e returning id into i;
    if i is null then raise exception 'No encontramos ese plan.'; end if;
  end if;
  return i;
end $$;

-- Lo que la app puede ejecutar.
revoke execute on all functions in schema public from public;
grant execute on function guardar_plan(uuid, text, text, integer, integer, integer), frenar_reservas(uuid, boolean),
  asignar_plan(uuid, uuid, integer), candidatas_plan(uuid) to hc_app;
-- La app cuenta las usadas al listar alumnas. Con sus permisos: solo ve lo de su estudio.
grant execute on function clases_usadas(uuid, date) to hc_app;
-- La demo que ya existe. En una nueva lo da demo/permisos.sql.
do $$ begin
  if exists (select from pg_roles where rolname = 'hc_demo') then
    grant execute on function guardar_plan(uuid, text, text, integer, integer, integer) to hc_demo;
  end if;
end $$;
