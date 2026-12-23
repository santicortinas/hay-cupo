-- El resumen de cada mañana para la dueña, y el pedido de baja de la alumna.
set local lock_timeout = '5s';

alter table avisos add column datos json, drop constraint avisos_tipo_check,
  add constraint avisos_tipo_check check (tipo in ('cancelada', 'reabierta', 'asignada', 'sacada', 'falta', 'falta_tarde', 'horario_nuevo', 'horario_sacado', 'horario_baja', 'horario_cambio', 'baja', 'resumen'));

-- Las que piden dejar el estudio. No cambia nada hasta que la dueña confirma. Sin motivo: podría ser de salud.
create table bajas (
  alumna_id uuid primary key,
  estudio_id uuid not null,
  pedida timestamptz not null default now(),
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade
);
alter table bajas enable row level security;
create policy ver on bajas for select to hc_app using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select on bajas to hc_app;

create function alumna_baja(p_pedir boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  if p_pedir then
    insert into bajas (alumna_id, estudio_id) values (a.id, a.estudio_id) on conflict do nothing;
    if not found then return; end if;
    insert into avisos (estudio_id, miembro_id, tipo, sobre)
    select a.estudio_id, m.id, 'baja', a.id from miembros m where m.estudio_id = a.estudio_id and m.rol = 'duena' and m.activo;
  else
    delete from bajas where alumna_id = a.id;
    delete from avisos where tipo = 'baja' and sobre = a.id;
  end if;
end $$;

-- Hablaron y se queda. Para confirmar la baja está borrar_alumna.
create function descartar_baja(p_alumna uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  delete from bajas where alumna_id = p_alumna and estudio_id = e;
  if not found then raise exception 'Ese pedido ya no está.' using errcode = 'HC001'; end if;
end $$;

create or replace function borrada_sin_acceso() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  delete from accesos where alumna_id = new.id;
  delete from cuentas_alumna where alumna_id = new.id;
  delete from bajas where alumna_id = new.id;
  delete from alertas where alumna_id = new.id;
  return null;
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
    'baja', (select dia_de(b.pedida) from bajas b where b.alumna_id = a.id),
    'pausa', (select json_build_object('desde', p.desde, 'vuelve', p.vuelve) from pausas p where p.alumna_id = a.id and p.vuelve > hoy()),
    'recuperar', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is null and r.vence >= hoy() - 31 and v.vence >= hoy()), '[]'),
    'sueltas', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is not null and r.vence >= hoy() - 31 and v.vence >= hoy()), '[]'),
    'clases', coalesce((select json_agg(json_build_object(
        'lugar', l.id, 'fecha', dia_de(c.inicio), 'hora', to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', m.nombre, 'recupera', l.tipo = 'recupera', 'suelta', exists (select from recuperaciones z where z.id = l.recuperacion_id and z.cuota_id is not null), 'cubierta', l.cubierta, 'delPlan', l.tipo = 'plan', 'cancelada', c.cancelada is not null, 'falta', l.falta_avisada is not null,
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
create or replace function avisos_armados(p_ids bigint[]) returns table (alumna_id uuid, miembro_id uuid, tipo text, creado timestamptz, visto boolean, cosas json)
language sql stable set search_path = public, pg_temp as $$
  select v.alumna_id, v.miembro_id, v.tipo, v.creado, bool_and(v.visto is not null),
    json_agg(json_build_object('fecha', dia_de(c.inicio), 'hora', coalesce(to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'), to_char(v.hora, 'HH24:MI')),
      'dia', v.dia, 'nuevoDia', h.dia, 'nuevaHora', to_char(h.hora, 'HH24:MI'), 'alumna', a.nombre, 'datos', v.datos) order by c.inicio, v.id)
  from avisos v left join clases c on c.id = v.clase_id left join horarios h on h.id = v.horario_id left join alumnas a on a.id = v.sobre
  where v.id = any (p_ids) group by v.alumna_id, v.miembro_id, v.tipo, v.creado;
$$;
-- El resumen del día de cada dueña, de todos los estudios. Lo corre el reloj: queda en la campanita y devuelve
-- los que van al celular. El de hoy reemplaza al de ayer, y si se repite no sale dos veces.
create function resumenes_pendientes() returns table (endpoint text, p256dh text, auth text, datos json)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtext('resumenes_pendientes'));
  return query
  with tocan as materialized (
    select m.id, m.estudio_id, n.* from miembros m
    cross join lateral (select
      (select count(distinct q.alumna_id)::int from cuotas q where q.estudio_id = m.estudio_id and q.vence < hoy() and pagado(q.id) < q.monto) as vencidas,
      (select count(*)::int from recuperaciones r cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
        where r.estudio_id = m.estudio_id and r.usada_en is null and r.cuota_id is null and r.vence >= hoy() - 31 and v.vence between hoy() and hoy() + 7) as recuperan,
      (select coalesce(sum(greatest(c.cupo - (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null), 0)), 0)::int from clases c
        where c.estudio_id = m.estudio_id and c.cancelada is null
          and c.inicio >= (hoy() + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'
          and c.inicio < (hoy() + 2)::timestamp at time zone 'America/Argentina/Buenos_Aires') as libres,
      -- Un estudio que no usa planes no tiene nada que completar.
      (select count(*)::int from alumnas a where a.estudio_id = m.estudio_id and a.activa and exists (select from fijas f where f.alumna_id = a.id)
        and not exists (select from planes_alumna x where x.alumna_id = a.id)
        and exists (select from planes p where p.estudio_id = m.estudio_id and p.sueltas is null)) as "sinPlan",
      (select count(*)::int from bajas b where b.estudio_id = m.estudio_id) as bajas) n
    where m.rol = 'duena' and m.activo
      and not exists (select from avisos v where v.miembro_id = m.id and v.tipo = 'resumen' and dia_de(v.creado) = hoy())),
  viejos as (delete from avisos v where v.tipo = 'resumen' and v.miembro_id in (select t.id from tocan t)),
  nuevos as (
    insert into avisos (estudio_id, miembro_id, tipo, datos, mandado)
    select t.estudio_id, t.id, 'resumen', json_build_object('vencidas', t.vencidas, 'recuperan', t.recuperan, 'libres', t.libres, 'sinPlan', t."sinPlan", 'bajas', t.bajas), now()
    from tocan t where t.vencidas + t.recuperan + t.libres + t."sinPlan" + t.bajas > 0
    returning avisos.miembro_id, avisos.datos)
  select s.endpoint, s.p256dh, s.auth, n.datos from nuevos n join suscripciones s on s.miembro_id = n.miembro_id;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function alumna_baja(boolean), descartar_baja(uuid), resumenes_pendientes() to hc_app;
