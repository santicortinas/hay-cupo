-- Arreglos de la segunda auditoría: pausas y cuotas, planes por mes con lugar fijo, reservas de más y pantallas viejas.
set local lock_timeout = '5s';

-- Para ordenar nombres: sin esto, las tildes, la ñ y las minúsculas van después de la Z.
create collation castellano (provider = icu, locale = 'es');

-- Si se cobra lo decide la regla del día en que se cargó la pausa: cambiarla después no toca las que ya estaban.
alter table pausas add column cobra boolean;
update pausas p set cobra = coalesce((select k.cobra_pausa from cobros k where k.estudio_id = p.estudio_id), true);
alter table pausas alter column cobra set not null;
create function pausa_con_su_regla() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.cobra := coalesce((select cobra_pausa from cobros where estudio_id = new.estudio_id), true);
  return new;
end $$;
create trigger pausa_con_su_regla before insert on pausas for each row execute function pausa_con_su_regla();

-- desde: la cuota cubre solo desde ese día (empezó con el mes en curso). null: el mes completo.
alter table cuotas add column desde date;

drop function con_pausa(uuid, date, integer);
create function con_pausa(p_alumna uuid, p_mes date, p_base integer, p_desde date default null) returns integer
language sql stable set search_path = public, pg_temp as $$
  select round(p_base * (1 - coalesce(sum(least(p.vuelve, m.fin) - greatest(p.desde, m.ini)) filter (where p.id is not null), 0)::numeric / (m.fin - m.ini)))::int
  from (select coalesce(p_desde, p_mes) as ini, (p_mes + interval '1 month')::date as fin) m
  left join pausas p on p.alumna_id = p_alumna and not p.cobra and p.desde < m.fin and p.vuelve > m.ini
  group by m.ini, m.fin;
$$;

create or replace function ajustar_cuotas(a uuid) returns void language plpgsql set search_path = public, pg_temp as $$
declare q record; borrada boolean := not exists (select from alumnas where id = a and activa);
begin
  for q in
    select c.*, case when borrada then 0 else con_pausa(a, c.mes, c.base, c.desde) end as nuevo
    from cuotas c where c.alumna_id = a
      -- Una borrada no debe los meses que todavía no empezaron. Lo que ya debía, queda.
      and case when borrada then c.mes > hoy() else not c.a_mano and c.mes >= date_trunc('month', hoy()::timestamp)::date end
  loop
    -- Baja hasta lo que ya pagó: devolver plata lo decide la dueña.
    q.nuevo := greatest(q.nuevo, pagado(q.id));
    if q.nuevo <> q.monto then
      update cuotas set monto = q.nuevo where id = q.id;
      insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo)
      values (q.estudio_id, q.id, mi_id(), q.monto, q.nuevo, case when borrada then 'Se borró a la alumna' else 'Cambió su pausa' end);
    end if;
  end loop;
end $$;

create or replace function borrada_en_cuotas() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  perform ajustar_cuotas(new.id);
  return null;
end $$;

create or replace function poner_plan(p_alumna uuid, p_plan uuid, p_monto integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; p planes;
begin
  if not exists (select from alumnas where id = p_alumna and estudio_id = e and activa) then raise exception 'No encontramos a esa alumna.'; end if;
  if p_plan is null then
    delete from planes_alumna where alumna_id = p_alumna;
    return;
  end if;
  select * into p from planes where id = p_plan and estudio_id = e;
  if not found then raise exception 'No encontramos ese plan.'; end if;
  if not p.activo and not exists (select from planes_alumna where alumna_id = p_alumna and plan_id = p.id) then
    raise exception 'Ese plan ya no se ofrece. Elegí otro.';
  end if;
  insert into planes_alumna (alumna_id, estudio_id, plan_id) values (p_alumna, e, p.id)
  on conflict (alumna_id) do update set plan_id = excluded.plan_id;
  if p_monto is not null then
    if p_monto not between 0 and 10000000 then raise exception 'La cuota puede ser de $0 a $10.000.000.'; end if;
    if exists (select from cuotas where alumna_id = p_alumna and mes = m) then
      raise exception 'Ya tiene la cuota de este mes. Para cambiarla, andá a Cuotas.';
    end if;
    insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan, desde, a_mano)
    values (e, p_alumna, m, p_monto, p_monto, greatest(m + 9, hoy()), p.nombre, case when p_monto <> p.precio then hoy() end,
      -- Si ya tenía una pausa este mes, el monto lo eligió la dueña sabiéndolo: no se descuenta de nuevo.
      exists (select from pausas x where x.alumna_id = p_alumna and x.desde < (m + interval '1 month')::date and x.vuelve > hoy()));
  end if;
end $$;

create or replace function crear_cuotas(p_mes date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; n integer;
begin
  if p_mes is null or p_mes not in (m, (m + interval '1 month')::date) then
    raise exception 'Se pueden crear las cuotas de este mes o del que viene.';
  end if;
  insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan)
  select e, a.id, p_mes, p.precio,
    con_pausa(a.id, p_mes, p.precio),
    -- Quien empieza después del 10 no nace vencida.
    greatest(p_mes + 9, hoy()), p.nombre
  from alumnas a join planes_alumna x on x.alumna_id = a.id join planes p on p.id = x.plan_id
  where a.estudio_id = e and a.activa and not exists (select from cuotas q where q.alumna_id = a.id and q.mes = p_mes);
  get diagnostics n = row_count;
  return n;
end $$;

-- Con un plan por mes, las clases de su lugar fijo también cuentan. La fija que avisó a tiempo o que canceló el estudio
-- sigue contando, porque a cambio tiene una recuperación. La del plan, en esos casos, vuelve al plan.
create or replace function clases_usadas(p_alumna uuid, p_dia date) returns integer language sql stable set search_path = public, pg_temp as $$
  select count(*)::int from lugares l join clases c on c.id = l.clase_id
  where l.alumna_id = p_alumna
    and case l.tipo when 'plan' then c.cancelada is null and l.a_tiempo is distinct from true
          when 'fija' then c.cancelada is null or exists (select from recuperaciones r where r.lugar_id = l.id) else false end
    and date_trunc('month', dia_de(c.inicio)::timestamp) = date_trunc('month', p_dia::timestamp);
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
    soltadas := (select count(distinct l.alumna_id) from lugares l join clases c on c.id = l.clase_id
      where l.tipo <> 'fija' and l.falta_avisada is null and c.horario_id = h.id and c.inicio > now() and c.cancelada is null);
    -- Quien recuperaba eligió esa fecha y hora: no se la muda, su recuperación vuelve a estar disponible.
    update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
    where r.usada_en = l.id and l.falta_avisada is null and c.horario_id = h.id and c.inicio > now() and c.cancelada is null;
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
  soltadas := (select count(distinct l.alumna_id) from lugares l join clases c on c.id = l.clase_id
      where l.tipo <> 'fija' and l.falta_avisada is null and c.horario_id = p_horario and c.inicio > now() and c.cancelada is null);
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and c.horario_id = p_horario and c.inicio > now();
  perform congelar(e);
  delete from lugares l using clases c where c.id = l.clase_id and c.horario_id = p_horario and c.inicio > now()
    and l.falta_avisada is null and not exists (select from recuperaciones r where r.lugar_id = l.id);
  -- Las que tienen faltas quedan, para no perder el registro ni de dónde salió la recuperación.
  delete from clases c where c.horario_id = p_horario and c.inicio > now()
    and not exists (select from lugares l where l.clase_id = c.id) and not exists (select from cambios k where k.clase_id = c.id);
  update clases set cancelada = 'Horario dado de baja' where horario_id = p_horario and inicio > now() and cancelada is null;
  return soltadas;
end $$;

-- Lo que reservó se ve siempre, aunque falte más de un mes: si no, no podría avisar que no va.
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
      where l.alumna_id = a.id and c.inicio > now() and (l.tipo <> 'fija' or c.inicio < now() + interval '28 days')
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
          'hechas', (select count(*) from vino where tipo = 'plan' and date_trunc('month', dia::timestamp) = este)
            + (select count(*) from fijas_mes t where exists (select from vino v left join recuperaciones r on r.usada_en = v.id where v.id = t.id or r.lugar_id = t.id)))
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

-- Suma a un cambio ya hecho quiénes quedaron con más clases que las de su plan, o con reservas de un plan que ya no tienen.
-- Solo avisa: conservan todo. p_de es una alumna, un lugar, una clase o un plan. Solo le responde a la dueña.
create function con_pasadas(p_hecho json, p_de uuid, p_dia date default null) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare m date := date_trunc('month', hoy()::timestamp)::date;
begin
  return json_build_object('r', p_hecho, 'pasadas', case when soy_duena() then coalesce((
    select json_agg(x order by x.nombre, x.mes) from (
      select a.nombre, v.mes, v.tiene, q.clases as plan
      from alumnas a left join planes_alumna y on y.alumna_id = a.id left join planes q on q.id = y.plan_id
      cross join lateral (
        select k::date as mes, clases_usadas(a.id, k::date) as tiene
        from generate_series(m::timestamp, m + interval '1 month', interval '1 month') k where q.clases is not null
        union all
        select null, (select count(*)::int from lugares l join clases c on c.id = l.clase_id
          where l.alumna_id = a.id and l.tipo = 'plan' and l.falta_avisada is null and c.cancelada is null and c.inicio > now())
        where q.clases is null) v
      where a.estudio_id = mi_estudio() and a.activa and v.tiene > coalesce(q.clases, 0)
        and (a.id = p_de or y.plan_id = p_de or exists (select from lugares l join clases c on c.id = l.clase_id
          where l.alumna_id = a.id and (l.id = p_de or c.id = p_de or (l.tipo = 'plan' and dia_de(c.inicio) = p_dia))))) x), '[]') else '[]' end);
end $$;

-- Cómo quedó la falta recién cargada, para contárselo a la dueña.
create function falta_cargada(p_recuperacion uuid, p_lugar uuid) returns json
language sql volatile security definer set search_path = public, pg_temp as $$
  select json_build_object('tipo', l.tipo, 'aTiempo', coalesce(l.a_tiempo, p_recuperacion is not null))
  from lugares l where l.id = p_lugar and l.estudio_id = mi_estudio();
$$;

-- Frena un formulario de Ajustes que quedó viejo. p_antes es lo que mostraba la pantalla.
create function sin_cambios(p_que text, p_id uuid, p_antes text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); ahora text;
begin
  select case p_que
    when 'reglas' then (select concat_ws('|', horas_aviso, dias_recuperar, max_por_mes) from estudios where id = e)
    when 'pausa' then coalesce((select cobra_pausa from cobros where estudio_id = e), true)::text
    when 'ven' then coalesce((select concat_ws('|', alumna_ve::text, coalesce(alias, '')) from cobros where estudio_id = e), 'true|')
    when 'plan' then (select concat_ws('|', nombre, coalesce(descripcion, ''), coalesce(veces::text, ''), coalesce(clases::text, ''), precio)
      from planes where id = p_id and estudio_id = e) end into ahora;
  if p_antes is not null and ahora <> p_antes then
    raise exception 'Esto cambió en otra pantalla y no guardamos nada. Ahora ves lo último: revisalo y hacé el cambio de nuevo.' using errcode = 'HC001';
  end if;
  return true;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function con_pasadas(json, uuid, date), falta_cargada(uuid, uuid), sin_cambios(text, uuid, text) to hc_app;
