-- Lo que la alumna ve de sí misma: clases del mes, progreso y plan.
set local lock_timeout = '5s';

-- alumna_ve: si la alumna ve su cuota, sus pagos y los precios. alias: para que sepa a dónde transferir.
alter table cobros
  add column alumna_ve boolean not null default true,
  add column alias text check (alias ~ '^[A-Za-z0-9.-]{6,22}$');

create function guardar_plan_alumna(p_ve boolean, p_alias text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); x text := nullif(btrim(coalesce(p_alias, '')), '');
begin
  if p_ve is null then raise exception 'Elegí si las alumnas ven su cuota y los precios.'; end if;
  if x !~ '^[A-Za-z0-9.-]{6,22}$' then raise exception 'Revisá el alias o CBU: son de 6 a 22 letras, números, puntos o guiones.'; end if;
  insert into cobros (estudio_id, alumna_ve, alias) values (e, p_ve, x)
  on conflict (estudio_id) do update set alumna_ve = excluded.alumna_ve, alias = excluded.alias;
end $$;

-- Con nombres de columna: guardar_cobros insertaba por posición y no puede pisar lo de arriba.
create or replace function guardar_cobros(p_una integer, p_dos integer, p_tres integer, p_cobra_pausa boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if exists (select from unnest(array[p_una, p_dos, p_tres]) x where x not between 1 and 10000000) then
    raise exception 'Cada precio puede ser de $1 a $10.000.000.';
  end if;
  if p_cobra_pausa is null then raise exception 'Elegí si se paga durante la pausa.'; end if;
  insert into cobros (estudio_id, una, dos, tres, cobra_pausa) values (e, p_una, p_dos, p_tres, p_cobra_pausa)
  on conflict (estudio_id) do update set una = excluded.una, dos = excluded.dos, tres = excluded.tres, cobra_pausa = excluded.cobra_pausa;
end $$;

-- "Vino" es que la clase pasó y nadie cargó su falta: la app no toma lista.
create function alumna_progreso() returns json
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
    -- Las de su horario fijo de este mes. Una falta o una cancelada se completa cuando la recupera.
    mes as (
      select t.id, exists (select from vino v where v.id = t.id or v.id = r.usada_en) as hecha
      from todas t left join recuperaciones r on r.lugar_id = t.id
      where t.tipo = 'fija' and date_trunc('month', t.dia::timestamp) = este and (not t.cancelada or r.id is not null)),
    -- Una semana sin clases (feriado, pausa) no corta la racha. La actual suma si ya vino, pero no corta.
    semanas as (
      select date_trunc('week', dia::timestamp)::date as s, bool_or(not falta) as si
      from todas where paso and not cancelada group by 1)
    select json_build_object(
      'nombre', a.nombre, 'estudio', e.nombre, 'hoy', hoy(), 'vePlan', coalesce(k.alumna_ve, true),
      'mes', (select json_build_object('total', count(*), 'hechas', count(*) filter (where hecha)) from mes),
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

-- null: el estudio eligió no mostrarlo.
create function alumna_plan() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); k cobros;
begin
  select * into k from cobros where estudio_id = a.estudio_id;
  if not coalesce(k.alumna_ve, true) then return null; end if;
  return json_build_object(
    'veces', (select count(*) from fijas where alumna_id = a.id),
    'precios', json_build_array(k.una, k.dos, k.tres), 'alias', k.alias,
    'whatsapp', (select g.whatsapp from paginas g where g.estudio_id = a.estudio_id and g.publicada),
    'cuotas', coalesce((select json_agg(json_build_object('mes', q.mes, 'monto', q.monto, 'pagado', pagado(q.id), 'vence', q.vence,
        'vencida', q.vence < hoy() and pagado(q.id) < q.monto,
        'pagos', coalesce((select json_agg(json_build_object('monto', p.monto, 'fecha', p.fecha, 'medio', p.medio) order by p.fecha)
          from pagos p where p.cuota_id = q.id and p.anulado is null), '[]')) order by q.mes desc)
      from cuotas q where q.alumna_id = a.id and (q.mes > hoy() - 366 or pagado(q.id) < q.monto)), '[]'));
end $$;

-- Lo que la app puede ejecutar.
revoke execute on all functions in schema public from public;
grant execute on function guardar_plan_alumna(boolean, text), alumna_progreso(), alumna_plan() to hc_app;
-- La demo que ya existe. En una nueva lo da demo/permisos.sql.
do $$ begin
  if exists (select from pg_roles where rolname = 'hc_demo') then grant execute on function guardar_plan_alumna(boolean, text) to hc_demo; end if;
end $$;
