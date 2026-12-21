-- Etapa 4: faltas, recuperaciones y su registro. También: cancelar un día entero, mover un horario,
-- borrar una alumna y sumar profes. Sigue todo por funciones: la app no escribe en las tablas.
set local lock_timeout = '5s';

alter table estudios
  add column horas_aviso smallint not null default 12 check (horas_aviso between 0 and 168),
  add column max_por_mes smallint not null default 2 check (max_por_mes between 1 and 31);
alter table alumnas add column activa boolean not null default true;
alter table miembros
  add column activo boolean not null default true,
  add column clave_provisoria boolean not null default false;

-- por_cancelacion: la dio el estudio al cancelar, no cuenta para el máximo del mes.
alter table recuperaciones add unique (estudio_id, id), add column por_cancelacion boolean not null default false;
update recuperaciones r set por_cancelacion = true from lugares l where l.id = r.lugar_id and l.falta_avisada is null;

-- a_tiempo se guarda: si después cambia la regla del estudio, las faltas viejas no se tocan.
alter table lugares add column a_tiempo boolean, add column recuperacion_id uuid,
  add foreign key (estudio_id, recuperacion_id) references recuperaciones (estudio_id, id) on delete set null (recuperacion_id);
update lugares l set a_tiempo = l.falta_avisada <= c.inicio - interval '12 hours'
from clases c where c.id = l.clase_id and l.falta_avisada is not null;
update lugares l set recuperacion_id = r.id from recuperaciones r where r.usada_en = l.id;

-- Quién cambió qué y cuándo. Nunca se modifica ni se borra desde la app.
create table cambios (
  id bigint generated always as identity primary key,
  estudio_id uuid not null,
  clase_id uuid not null,
  alumna_id uuid not null,
  miembro_id uuid not null,
  que text not null,
  avisada timestamptz,
  cuando timestamptz not null default now(),
  foreign key (estudio_id, clase_id) references clases (estudio_id, id) on delete cascade,
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade,
  foreign key (estudio_id, miembro_id) references miembros (estudio_id, id)
);
create index on cambios (clase_id);
alter table cambios enable row level security;
create policy ver on cambios for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select on cambios to hc_app;

-- Una alumna borrada en otra pestaña no puede volver a recibir cama ni pausa.
create function alumna_activa() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if not exists (select from alumnas where id = new.alumna_id and activa) then raise exception 'Esa alumna está borrada.'; end if;
  return new;
end $$;
create trigger alumna_activa before insert on fijas for each row execute function alumna_activa();
create trigger alumna_activa before insert on pausas for each row execute function alumna_activa();

-- Piezas internas.

create index on recuperaciones (alumna_id);
create index on lugares (recuperacion_id) where recuperacion_id is not null;
create index on recuperaciones (pausa_id) where pausa_id is not null;

create function exigir_miembro() returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid;
begin
  select id into e from estudios where id = mi_estudio() for update;
  if not found then raise insufficient_privilege using message = 'No tenés acceso a este estudio.'; end if;
  return e;
end $$;

create function anotar(p_clase uuid, p_alumna uuid, p_que text, p_avisada timestamptz default null) returns void
language sql set search_path = public, pg_temp as $$
  insert into cambios (estudio_id, clase_id, alumna_id, miembro_id, que, avisada)
  values (mi_estudio(), p_clase, p_alumna, mi_id(), p_que, p_avisada);
$$;

create function falta_usada() returns void language plpgsql set search_path = public, pg_temp as $$
begin
  if soy_duena() then raise exception 'Ya tiene otra clase reservada con esta recuperación. Sacala de esa clase primero.'; end if;
  raise exception 'Esta falta la tiene que corregir la dueña.';
end $$;

-- Cada horario da una sola clase por semana: así, al mover un horario, no se repite la de esa semana.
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
    and l.tipo = 'fija' and l.falta_avisada is null and p.alumna_id = l.alumna_id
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

-- Último día para usarla: si ese día el estudio no tiene clases, pasa al siguiente que tenga.
-- Se calcula al mirar y no al cargar, porque un feriado se puede avisar después.
create function vence_real(p_estudio uuid, p_vence date) returns date
language sql stable set search_path = public, pg_temp as $$
  select coalesce((
    select d::date from estudios s
    cross join lateral generate_series(p_vence::timestamp, p_vence::timestamp + interval '31 days', interval '1 day') d
    where s.id = p_estudio and case when d::date <= s.clases_hasta
      then exists (select from clases c where c.estudio_id = s.id and c.cancelada is null
        and c.inicio >= d at time zone 'America/Argentina/Buenos_Aires'
        and c.inicio < (d + interval '1 day') at time zone 'America/Argentina/Buenos_Aires')
      else exists (select from horarios h where h.estudio_id = s.id and h.activo and h.dia = extract(isodow from d)) end
    order by d limit 1), p_vence);
$$;

-- Por qué no puede recuperar en esa clase. null: puede. La usan la lista de lugares y la reserva, para que digan lo mismo.
create function traba(r recuperaciones, c clases) returns text language sql stable set search_path = public, pg_temp as $$
  select case
    when r.usada_en is not null then 'Esa recuperación ya se usó.'
    when c.cancelada is not null then 'Esa clase está cancelada.'
    when c.inicio <= now() then 'Esa clase ya empezó.'
    when dia_de(c.inicio) > vence_real(r.estudio_id, r.vence) then 'La recuperación vence antes de esa clase.'
    when exists (select from pausas p where p.alumna_id = r.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve)
      then 'La alumna está en pausa ese día.'
    when exists (select from lugares l where l.clase_id = c.id and l.alumna_id = r.alumna_id) then 'La alumna ya está anotada en esa clase.'
    when not r.por_cancelacion and (
        select count(*) from recuperaciones o join lugares l on l.id = o.usada_en join clases k on k.id = l.clase_id
        where o.alumna_id = r.alumna_id and not o.por_cancelacion
          and date_trunc('month', dia_de(k.inicio)::timestamp) = date_trunc('month', dia_de(c.inicio)::timestamp)
      ) >= (select max_por_mes from estudios where id = r.estudio_id) then 'La alumna ya llegó al máximo de recuperaciones de ese mes.'
    when (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) >= c.cupo
      then 'No quedan camas libres en esa clase.'
  end;
$$;

-- Faltas. Las carga la dueña o la profe de esa clase, hasta una semana después.
-- p_avisada va en hora argentina; vacía es "ahora". Sirve también para corregir una falta ya cargada.
-- Devuelve la recuperación que le queda disponible, solo a la dueña.
create function cargar_falta(p_lugar uuid, p_avisada timestamp, p_no_aviso boolean) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_miembro(); l lugares; c clases; r recuperaciones; s estudios; t timestamptz; bien boolean;
begin
  select * into l from lugares where id = p_lugar and estudio_id = e;
  select * into c from clases where id = l.clase_id and (soy_duena() or profe_id = mi_id());
  if not found then raise exception 'No encontramos a esa alumna en la clase.'; end if;
  if c.cancelada is not null then raise exception 'Esa clase está cancelada.'; end if;
  if c.inicio < now() - interval '7 days' then raise exception 'Pasó más de una semana: esa clase ya no se puede cambiar.'; end if;
  if p_no_aviso and c.inicio > now() then raise exception 'La clase todavía no empezó. Elegí cuándo avisó.'; end if;
  t := case when p_no_aviso then c.inicio else coalesce(p_avisada at time zone 'America/Argentina/Buenos_Aires', now()) end;
  if t > now() then raise exception 'El aviso no puede ser en el futuro.'; end if;
  if t < c.inicio - interval '1 year' then raise exception 'Revisá la fecha en que avisó.'; end if;
  t := least(t, c.inicio);
  select * into s from estudios where id = e;
  bien := t <= c.inicio - make_interval(hours => s.horas_aviso) and not coalesce(p_no_aviso, false);

  if l.tipo = 'fija' then
    select * into r from recuperaciones where lugar_id = l.id;
    if bien and r.id is null then
      insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence)
      values (e, l.alumna_id, l.id, dia_de(c.inicio) + s.dias_recuperar) returning * into r;
    elsif not bien and r.id is not null then
      if r.usada_en is not null then perform falta_usada(); end if;
      delete from recuperaciones where id = r.id;
      r := null;
    end if;
  else
    -- Venía a recuperar: si avisó a tiempo la conserva, con el mismo vencimiento. Si no, la pierde.
    select * into r from recuperaciones where id = l.recuperacion_id;
    if bien then
      update recuperaciones set usada_en = null where id = r.id and usada_en = l.id;
    else
      if r.usada_en <> l.id then perform falta_usada(); end if;
      update recuperaciones set usada_en = l.id where id = r.id;
      r := null;
    end if;
  end if;
  perform anotar(c.id, l.alumna_id, case when l.falta_avisada is null then 'Falta cargada' else 'Aviso corregido' end, t);
  update lugares set falta_avisada = t, a_tiempo = bien where id = l.id;
  perform congelar(e);
  return case when soy_duena() then (select id from recuperaciones where id = r.id and usada_en is null) end;
end $$;

-- Al final viene, o la falta se cargó por error. Vuelve a su cama, y si está ocupada a otra libre.
create function quitar_falta(p_lugar uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_miembro(); l lugares; c clases; r recuperaciones; k integer;
begin
  select * into l from lugares where id = p_lugar and estudio_id = e and falta_avisada is not null;
  select * into c from clases where id = l.clase_id and (soy_duena() or profe_id = mi_id());
  if not found then raise exception 'No encontramos esa falta.'; end if;
  if c.cancelada is not null then raise exception 'Esa clase está cancelada.'; end if;
  if c.inicio < now() - interval '7 days' then raise exception 'Pasó más de una semana: esa clase ya no se puede cambiar.'; end if;
  if exists (select from pausas p where p.alumna_id = l.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve) then
    raise exception '%', case when soy_duena() then 'La alumna está en pausa ese día.' else 'Esta falta la tiene que corregir la dueña.' end;
  end if;
  select n into k from generate_series(1, c.cupo) n
  where not exists (select from lugares o where o.clase_id = c.id and o.cama = n and o.falta_avisada is null)
  order by n <> l.cama, n limit 1;
  if k is null then raise exception 'La clase está completa: su cama ya la usa otra alumna.'; end if;
  if l.tipo = 'fija' then
    select * into r from recuperaciones where lugar_id = l.id;
    if r.usada_en is not null then perform falta_usada(); end if;
    delete from recuperaciones where id = r.id;
  else
    select * into r from recuperaciones where id = l.recuperacion_id;
    if r.usada_en <> l.id then perform falta_usada(); end if;
    update recuperaciones set usada_en = l.id where id = r.id;
  end if;
  perform anotar(c.id, l.alumna_id, 'Falta quitada');
  update lugares set falta_avisada = null, a_tiempo = null, cama = k where id = l.id;
  return k;
end $$;

-- Reserva. El estudio queda trabado mientras dura, y una_por_cama es la segunda barrera: la última cama es de una sola.
create function asignar(p_recuperacion uuid, p_clase uuid, p_cama integer) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); r recuperaciones; c clases; k integer; nuevo uuid; motivo text;
begin
  select * into r from recuperaciones where id = p_recuperacion and estudio_id = e;
  if not found then raise exception 'No encontramos esa recuperación.'; end if;
  select * into c from clases where id = p_clase and estudio_id = e;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  motivo := traba(r, c);
  if motivo is not null then raise exception '%', motivo; end if;
  select n into k from generate_series(1, c.cupo) n
  where (p_cama is null or n = p_cama)
    and not exists (select from lugares o where o.clase_id = c.id and o.cama = n and o.falta_avisada is null)
  order by n limit 1;
  if k is null then raise exception 'Esa cama se acaba de ocupar. Elegí otra.'; end if;
  insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, recuperacion_id)
  values (e, c.id, r.alumna_id, k, 'recupera', r.id) returning id into nuevo;
  update recuperaciones set usada_en = nuevo where id = r.id;
  perform anotar(c.id, r.alumna_id, 'Recuperación asignada');
  return k;
end $$;

create function quitar_recuperacion(p_lugar uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); l lugares;
begin
  select x.* into l from lugares x join clases c on c.id = x.clase_id
  where x.id = p_lugar and x.estudio_id = e and x.tipo = 'recupera' and x.falta_avisada is null
    and c.inicio > now() and c.cancelada is null;
  if not found then raise exception 'Esa clase ya empezó o la alumna ya no está anotada.'; end if;
  update recuperaciones set usada_en = null where usada_en = l.id;
  delete from lugares where id = l.id;
  perform anotar(l.clase_id, l.alumna_id, 'Recuperación quitada');
  perform congelar(e);
  perform completar(e);
end $$;

create function guardar_reglas(p_horas integer, p_dias integer, p_max integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if p_horas is null or p_horas not between 0 and 168 then raise exception 'El aviso puede ser de 0 a 168 horas.'; end if;
  if p_dias is null or p_dias not between 1 and 365 then raise exception 'Los días para recuperar pueden ser de 1 a 365.'; end if;
  if p_max is null or p_max not between 1 and 31 then raise exception 'El máximo por mes puede ser de 1 a 31.'; end if;
  update estudios set horas_aviso = p_horas, dias_recuperar = p_dias, max_por_mes = p_max where id = e;
end $$;

-- Cambios a lo de la etapa 3.

-- Una recuperación que se perdió por avisar tarde no vuelve por entrar en pausa.
create or replace function vaciar(p_alumna uuid, p_desde date, p_vuelve date) returns void
language sql set search_path = public, pg_temp as $$
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and l.alumna_id = p_alumna and c.inicio > now() and l.falta_avisada is null
    and dia_de(c.inicio) >= p_desde and dia_de(c.inicio) < p_vuelve;
  delete from lugares l using clases c
  where c.id = l.clase_id and l.alumna_id = p_alumna and c.inicio > now() and c.cancelada is null
    and dia_de(c.inicio) >= p_desde and dia_de(c.inicio) < p_vuelve and l.falta_avisada is null
    and not exists (select from recuperaciones r where r.lugar_id = l.id);
$$;

-- Estas dos ya no aceptan a una profe que se fue.
create or replace function crear_horario(p_dia integer, p_hora time, p_profe uuid, p_cupo integer) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h uuid;
begin
  if p_dia is null or p_dia not between 1 and 7 or p_hora is null then raise exception 'Elegí el día y la hora.'; end if;
  if p_cupo is null or p_cupo not between 1 and 30 then raise exception 'Las camas tienen que ser entre 1 y 30.'; end if;
  if not exists (select from miembros where id = p_profe and estudio_id = e and activo) then raise exception 'Elegí la profe.'; end if;
  if exists (select from horarios where estudio_id = e and dia = p_dia and hora = p_hora and activo) then
    raise exception 'Ya hay una clase ese día a esa hora.';
  end if;
  insert into horarios (estudio_id, dia, hora, profe_id, cupo) values (e, p_dia, p_hora, p_profe, p_cupo) returning id into h;
  perform completar(e);
  return h;
end $$;

create or replace function cambiar_profe(p_clase uuid, p_profe uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if not exists (select from miembros where id = p_profe and estudio_id = e and activo) then raise exception 'Elegí la profe.'; end if;
  update clases set profe_id = p_profe where id = p_clase and estudio_id = e and cancelada is null and inicio > now();
  if not found then raise exception 'Esa clase ya empezó o está cancelada.'; end if;
end $$;

create or replace function guardar_alumna(p_alumna uuid, p_nombre text, p_telefono text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g'); a uuid := p_alumna;
begin
  if length(n) not between 1 and 80 then raise exception 'Escribí el nombre, con 80 letras como máximo.'; end if;
  if p_telefono is not null and p_telefono !~ '^\+[0-9]{8,15}$' then
    raise exception 'Revisá el teléfono: tiene que incluir la característica.';
  end if;
  if exists (select from alumnas where estudio_id = e and activa and lower(nombre) = lower(n) and id is distinct from a) then
    raise exception 'Ya hay una alumna con ese nombre. Agregale el apellido o una inicial.';
  end if;
  if a is null then
    insert into alumnas (estudio_id, nombre) values (e, n) returning id into a;
  else
    update alumnas set nombre = n where id = a and estudio_id = e and activa;
    if not found then raise exception 'No encontramos a esa alumna.'; end if;
  end if;
  if p_telefono is null then
    delete from contactos where alumna_id = a and estudio_id = e;
  else
    insert into contactos (alumna_id, estudio_id, telefono) values (a, e, p_telefono)
    on conflict (alumna_id) do update set telefono = excluded.telefono;
  end if;
  return a;
end $$;

-- Se va de todo lo que viene y se borra su teléfono. Si ya vino a clases o tiene cuotas, queda el nombre en esa historia.
create function borrar_alumna(p_alumna uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  update alumnas set activa = false where id = p_alumna and estudio_id = e and activa;
  if not found then raise exception 'No encontramos a esa alumna.'; end if;
  delete from fijas where alumna_id = p_alumna;
  delete from contactos where alumna_id = p_alumna;
  delete from recuperaciones r where r.alumna_id = p_alumna and (r.usada_en is null
    or exists (select from lugares l join clases c on c.id = l.clase_id where l.id = r.usada_en and c.inicio > now()));
  delete from lugares l using clases c where c.id = l.clase_id and l.alumna_id = p_alumna and c.inicio > now()
    and not exists (select from recuperaciones r where r.lugar_id = l.id);
  delete from pausas where alumna_id = p_alumna;
  delete from alumnas a where a.id = p_alumna
    and not exists (select from lugares where alumna_id = a.id) and not exists (select from cuotas where alumna_id = a.id)
    and not exists (select from cambios where alumna_id = a.id);
end $$;

-- Ahora también cambia el día y la hora. Las clases que vienen se mudan dentro de su misma semana;
-- las canceladas, y la de esta semana si el horario nuevo ya pasó, quedan donde están.
-- Devuelve cuántas recuperaciones reservadas quedaron libres de nuevo.
drop function cambiar_horario(uuid, uuid, integer);
create function cambiar_horario(p_horario uuid, p_dia integer, p_hora time, p_profe uuid, p_cupo integer) returns integer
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
    delete from lugares l using clases c where c.id = l.clase_id and c.horario_id = h.id and c.inicio > now()
      and c.cancelada is null and l.tipo = 'recupera' and l.falta_avisada is null;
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

create or replace function terminar_horario(p_horario uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  update horarios set activo = false where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  delete from fijas where horario_id = p_horario;
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and c.horario_id = p_horario and c.inicio > now();
  perform congelar(e);
  delete from lugares l using clases c where c.id = l.clase_id and c.horario_id = p_horario and c.inicio > now()
    and l.falta_avisada is null and not exists (select from recuperaciones r where r.lugar_id = l.id);
  -- Las que tienen faltas quedan, para no perder el registro ni de dónde salió la recuperación.
  delete from clases c where c.horario_id = p_horario and c.inicio > now()
    and not exists (select from lugares l where l.clase_id = c.id) and not exists (select from cambios k where k.clase_id = c.id);
  update clases set cancelada = 'Horario dado de baja' where horario_id = p_horario and inicio > now() and cancelada is null;
end $$;

-- También gana una recuperación quien avisó tarde: esa clase al final no se dio.
create or replace function cancelar_clase(p_clase uuid, p_motivo text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases; m text := btrim(coalesce(p_motivo, '')); limite date; n integer;
begin
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  select * into c from clases where id = p_clase and estudio_id = e;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  if c.cancelada is not null then raise exception 'Esa clase ya estaba cancelada.'; end if;
  if c.inicio <= now() then raise exception 'Esa clase ya empezó.'; end if;
  select dia_de(c.inicio) + dias_recuperar into limite from estudios where id = e;
  update clases set cancelada = m where id = c.id;
  -- Se compara sin los días de una pausa en curso: congelar, más abajo, los vuelve a sumar una sola vez.
  update recuperaciones r set usada_en = null, pausa_id = null, vence = greatest(limite,
    r.vence - coalesce((select p.vuelve - p.desde from pausas p where p.id = r.pausa_id and p.vuelve > hoy()), 0))
  from lugares l where r.usada_en = l.id and l.clase_id = c.id;
  delete from lugares where clase_id = c.id and tipo = 'recupera' and falta_avisada is null;
  insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence, por_cancelacion)
  select e, l.alumna_id, l.id, limite, true from lugares l
  where l.clase_id = c.id and l.tipo = 'fija' and not exists (select from recuperaciones r where r.lugar_id = l.id);
  get diagnostics n = row_count;
  perform congelar(e);
  return n;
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
  delete from lugares where clase_id = c.id and falta_avisada is null;
  update clases set cancelada = null where id = c.id;
  perform completar(e);
end $$;

-- Un día entero, por ejemplo un feriado. Devuelve cuántas recuperaciones se dieron.
create function cancelar_dia(p_dia date, p_motivo text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); x uuid; n integer;
begin
  for x in select id from clases where estudio_id = e and dia_de(inicio) = p_dia and inicio > now() and cancelada is null loop
    n := coalesce(n, 0) + cancelar_clase(x, p_motivo);
  end loop;
  if n is null then raise exception 'Ese día no quedan clases para cancelar.'; end if;
  return n;
end $$;

create function reabrir_dia(p_dia date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); x uuid; alguna boolean := false;
begin
  for x in select c.id from clases c join horarios h on h.id = c.horario_id
    where c.estudio_id = e and dia_de(c.inicio) = p_dia and c.inicio > now() and c.cancelada is not null and h.activo loop
    perform reabrir_clase(x);
    alguna := true;
  end loop;
  if not alguna then raise exception 'Ese día no hay clases para volver a abrir.'; end if;
end $$;

-- Profes. La cuenta para ingresar la crea lib/profes.ts con el otro usuario de la base.
create function agregar_profe(p_usuario text, p_nombre text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g'); m uuid;
begin
  if length(n) not between 1 and 80 then raise exception 'Escribí el nombre, con 80 letras como máximo.'; end if;
  if exists (select from miembros where estudio_id = e and activo and lower(nombre) = lower(n)) then
    raise exception 'Ya hay una profe con ese nombre. Agregale el apellido o una inicial.';
  end if;
  insert into miembros (estudio_id, usuario_id, rol, nombre, clave_provisoria) values (e, p_usuario, 'profe', n, true) returning id into m;
  return m;
end $$;

create function sacar_profe(p_profe uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if exists (select from horarios where profe_id = p_profe and estudio_id = e and activo)
    or exists (select from clases where profe_id = p_profe and estudio_id = e and inicio > now() and cancelada is null) then
    raise exception 'Todavía tiene clases a cargo. Pasáselas a otra profe primero.';
  end if;
  update miembros set activo = false, usuario_id = null where id = p_profe and estudio_id = e and rol = 'profe' and activo;
  if not found then raise exception 'No encontramos a esa profe.'; end if;
end $$;

-- La dueña le da una contraseña nueva a una profe que se la olvidó.
create function clave_provisoria(p_profe uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  update miembros set clave_provisoria = true where id = p_profe and estudio_id = e and rol = 'profe' and activo;
  if not found then raise exception 'No encontramos a esa profe.'; end if;
end $$;

create function clave_propia() returns void language sql security definer set search_path = public, pg_temp as $$
  update miembros set clave_provisoria = false where id = mi_id();
$$;

revoke execute on all functions in schema public from public;
grant execute on function vence_real(uuid, date), traba(recuperaciones, clases), cargar_falta(uuid, timestamp, boolean),
  quitar_falta(uuid), asignar(uuid, uuid, integer), quitar_recuperacion(uuid), guardar_reglas(integer, integer, integer),
  borrar_alumna(uuid), cambiar_horario(uuid, integer, time, uuid, integer), cancelar_dia(date, text), reabrir_dia(date),
  agregar_profe(text, text), sacar_profe(uuid), clave_provisoria(uuid), clave_propia() to hc_app;
