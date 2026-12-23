-- La página pública puede mostrar en qué horarios hay lugar, y la alumna ve su mes clase por clase.
set local lock_timeout = '5s';

alter table paginas add column con_lugares boolean not null default false;

create function mostrar_lugares(p_si boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  insert into paginas (estudio_id, con_lugares) values (e, coalesce(p_si, false))
  on conflict (estudio_id) do update set con_lugares = excluded.con_lugares;
end $$;

create or replace function pagina_publica(p_slug text) returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'nombre', e.nombre, 'publicada', p.publicada, 'descripcion', p.descripcion, 'direccion', p.direccion,
    'whatsapp', p.whatsapp, 'color', p.color, 'logo', p.logo_version,
    'prueba', case when p.prueba then json_build_object('detalle', p.prueba_detalle) end,
    'fotos', coalesce((select json_agg(f.id order by f.orden) from fotos f where f.estudio_id = e.id), '[]'),
    'preguntas', coalesce((select json_agg(json_build_object('pregunta', q.pregunta, 'respuesta', q.respuesta) order by q.creada)
      from preguntas q where q.estudio_id = e.id), '[]'),
    'horarios', coalesce((select json_agg(json_build_object('dia', h.dia, 'horas', h.horas) order by h.dia) from (
        select dia, json_agg(to_char(hora, 'HH24:MI') order by hora) as horas
        from horarios where estudio_id = e.id and activo group by dia) h), '[]'),
    -- Solo si el estudio lo prendió, y solo sí o no: nunca cuántos lugares quedan. Siete días justos traen cada horario una vez.
    'lugares', case when p.con_lugares then coalesce((select json_agg(json_build_object('fecha', x.dia, 'hora', x.hora, 'hay', x.hay) order by x.dia, x.hora) from (
        select dia_de(c.inicio) as dia, to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI') as hora,
          bool_or(c.cancelada is null and (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) < c.cupo) as hay
        from clases c where c.estudio_id = e.id and c.inicio > now() and c.inicio <= now() + interval '7 days'
          and c.cancelada is distinct from 'Horario dado de baja' group by 1, 2) x), '[]') end,
    'planes', case when p.con_precios then (select json_agg(json_build_object('nombre', x.nombre, 'descripcion', x.descripcion, 'precio', x.precio, 'sueltas', x.sueltas, 'dias', x.dias) order by x.veces nulls last, x.clases nulls last, x.sueltas, x.precio)
      from planes x where x.estudio_id = e.id and x.activo and x.visible) end)
  from estudios e join paginas p on p.estudio_id = e.id
  where e.slug = p_slug and (p.publicada or (soy_duena() and e.id = mi_estudio()));
$$;

create or replace function alumna_progreso() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); este date := date_trunc('month', hoy()::timestamp)::date; semana date := date_trunc('week', hoy()::timestamp)::date;
begin
  perform asegurar(a.estudio_id);
  return (
    with todas as materialized (
      select l.id, l.tipo, exists (select from recuperaciones z where z.id = l.recuperacion_id and z.cuota_id is not null) as suelta, dia_de(c.inicio) as dia, c.inicio, m.nombre as profe, c.cancelada is not null as cancelada,
        l.falta_avisada is not null as falta, l.a_tiempo, c.inicio + interval '1 hour' <= now() as paso
      from lugares l join clases c on c.id = l.clase_id join miembros m on m.id = c.profe_id
      where l.alumna_id = a.id and not l.cubierta and c.cancelada is distinct from 'Horario dado de baja'),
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
    -- Las mismas de «mes», de a una y con su fecha. Si recuperó una, va el día en que la recupera.
    dias as (
      select coalesce(o.dia, t.dia) as dia, case when o.id is null then 'falta' when o.paso then 'hecha' else 'anotada' end as estado
      from fijas_mes t left join recuperaciones r on r.lugar_id = t.id
        left join lateral (select x.* from todas x where x.id in (t.id, r.usada_en) and not x.falta and not x.cancelada order by x.inicio desc limit 1) o on true
      where not t.cancelada or r.id is not null
      union all
      select t.dia, case when t.falta then 'falta' when t.paso then 'hecha' else 'anotada' end from todas t
      where not t.cancelada and date_trunc('month', t.dia::timestamp) = este
        and case when exists (select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null)
          then t.tipo = 'plan' and t.a_tiempo is distinct from true
          else t.tipo = 'recupera' and not t.falta and not exists (select from recuperaciones r join fijas_mes f on f.id = r.lugar_id where r.usada_en = t.id) end),
    -- Una semana sin clases (feriado, pausa) no corta la racha. La actual suma si ya vino, pero no corta.
    semanas as (
      select date_trunc('week', dia::timestamp)::date as s, bool_or(not falta) as si
      from todas where paso and not cancelada group by 1)
    select json_build_object(
      'nombre', a.nombre, 'estudio', e.nombre, 'hoy', hoy(), 'vePlan', coalesce(k.alumna_ve, true),
      -- Con un plan por mes, cuenta sobre las clases del plan.
      'mes', coalesce((select json_build_object('total', greatest(nullif(q.clases, 999), u), 'anotadas', u,
          'hechas', (select count(*) from vino where tipo = 'plan' and date_trunc('month', dia::timestamp) = este)
            + (select count(*) from fijas_mes t where exists (select from vino v left join recuperaciones r on r.usada_en = v.id where v.id = t.id or r.lugar_id = t.id)))
        from planes_alumna x join planes q on q.id = x.plan_id and q.clases is not null cross join lateral clases_usadas(a.id, hoy()) u
        where x.alumna_id = a.id), (select json_build_object('total', count(*), 'anotadas', count(*) filter (where anotada), 'hechas', count(*) filter (where hecha)) from mes)),
      'dias', coalesce((select json_agg(json_build_object('fecha', dia, 'estado', estado) order by dia) from dias), '[]'),
      'anio', (select count(*) from vino where extract(year from dia) = extract(year from hoy())),
      'total', (select count(*) from vino),
      'racha', (select count(*) from semanas where si and s > coalesce((select max(s) from semanas where not si and s < semana), '-infinity')),
      'hitos', coalesce((select json_agg(json_build_object('n', n, 'fecha', dia) order by n) from vino
        where n in (10, 25, 50, 100) or n % 100 = 0), '[]'),
      'historial', coalesce((select json_agg(json_build_object('id', id, 'fecha', dia, 'hora', to_char(inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', profe, 'recupera', tipo = 'recupera' and not suelta, 'cancelada', cancelada, 'falta', falta) order by inicio desc)
        from todas where paso and dia >= este - interval '11 months'), '[]'))
    from estudios e left join cobros k on k.estudio_id = e.id where e.id = a.estudio_id);
end $$;

revoke execute on all functions in schema public from public;
grant execute on function mostrar_lugares(boolean) to hc_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'hc_demo') then
    grant execute on function mostrar_lugares(boolean) to hc_demo;
  end if;
end $$;
