-- La barra del mes cuenta las clases en las que está anotada, no solo a las que ya fue.
set local lock_timeout = '5s';

-- "Vino" es que la clase pasó y nadie cargó su falta: la app no toma lista.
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
      'mes', (select json_build_object('total', count(*), 'anotadas', count(*) filter (where anotada), 'hechas', count(*) filter (where hecha)) from mes),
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
