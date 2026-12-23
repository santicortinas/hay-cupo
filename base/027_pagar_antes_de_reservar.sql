-- La alumna reserva solo lo que ya pagó. Cada estudio lo puede apagar. La dueña siempre puede anotar a quien quiera.
set local lock_timeout = '5s';

alter table cobros add column exige_pago boolean not null default true;

create function exigir_pago(p_si boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if p_si is null then raise exception 'Elegí si hay que pagar antes de reservar.'; end if;
  insert into cobros (estudio_id, exige_pago) values (e, p_si) on conflict (estudio_id) do update set exige_pago = excluded.exige_pago;
end $$;

create function exige_pago(p_estudio uuid) returns boolean language sql stable set search_path = public, pg_temp as $$
  select coalesce((select exige_pago from cobros where estudio_id = p_estudio), true);
$$;

create function suelta_paga(p_cuota uuid) returns boolean language sql stable set search_path = public, pg_temp as $$
  select pagado(id) >= monto from cuotas where id = p_cuota;
$$;

-- Sin la cuota creada, ese mes todavía no está pago.
create function mes_pago(p_alumna uuid, p_dia date) returns boolean language sql stable set search_path = public, pg_temp as $$
  select exists (select from cuotas where alumna_id = p_alumna and not suelta
    and mes = date_trunc('month', p_dia::timestamp)::date and pagado(id) >= monto);
$$;

-- Por qué no puede reservar todavía. Una cuota vencida frena todo. Si no, cada paquete y cada mes del plan se habilita al pagarse.
-- p_cuota: las clases sueltas con las que reservaría. p_dia: el día de la clase, si la reserva con su plan.
create function sin_pagar(p_alumna uuid, p_cuota uuid, p_dia date) returns text language sql stable set search_path = public, pg_temp as $$
  select case
    when not exige_pago(a.estudio_id) then null
    when exists (select from cuotas q where q.alumna_id = a.id and not q.suelta and q.vence < hoy() and pagado(q.id) < q.monto)
      then 'Tenés una cuota vencida. Vas a poder reservar cuando tu estudio cargue el pago.'
    when p_cuota is not null and not suelta_paga(p_cuota)
      then 'Esas clases sueltas todavía no están pagas. Vas a poder usarlas cuando tu estudio cargue el pago.'
    when p_dia is not null and not mes_pago(a.id, p_dia)
      then 'Tu plan de ese mes todavía no está pago. Vas a poder reservar cuando tu estudio cargue el pago.'
  end from alumnas a where a.id = p_alumna;
$$;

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
    'impago', case when exige_pago(a.estudio_id) then json_build_object(
      'vencida', sin_pagar(a.id, null, null) is not null,
      'este', x.por_mes and not mes_pago(a.id, hoy()),
      'proximo', x.por_mes and not mes_pago(a.id, (hoy() + interval '1 month')::date),
      'sueltas', (select count(*) from recuperaciones r join cuotas q on q.id = r.cuota_id
        where r.alumna_id = a.id and r.usada_en is null and r.vence >= hoy() and pagado(q.id) < q.monto)) end,
    'baja', (select dia_de(b.pedida) from bajas b where b.alumna_id = a.id),
    'pausa', (select json_build_object('desde', p.desde, 'vuelve', p.vuelve) from pausas p where p.alumna_id = a.id and p.vuelve > hoy()),
    'recuperar', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is null and r.vence >= hoy() - 31 and v.vence >= hoy()), '[]'),
    'sueltas', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is not null and r.vence >= hoy() - 31 and v.vence >= hoy()
        and (not exige_pago(a.estudio_id) or suelta_paga(r.cuota_id))), '[]'),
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
        where r.alumna_id = a.id and r.usada_en is null and r.vence >= hoy() - 31 and sin_pagar(a.id, r.cuota_id, null) is null
        union all
        select c.id, c.inicio, m.nombre, traba_plan(a.id, c)
        from clases c join miembros m on m.id = c.profe_id
        where c.estudio_id = a.estudio_id and c.inicio > now()
          and dia_de(c.inicio) < date_trunc('month', hoy()::timestamp) + interval '2 months' and sin_pagar(a.id, null, dia_de(c.inicio)) is null
          and exists (select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null)) u
        where (u.motivo is null or u.motivo = 'No quedan camas libres en esa clase.')
          and not exists (select from reservas_frenadas f where f.alumna_id = a.id)
        group by u.id, u.inicio, u.profe) o), '[]'))
  from estudios s cross join lateral (select exists (select from planes_alumna z join planes q on q.id = z.plan_id where z.alumna_id = a.id and q.clases is not null) as por_mes) x
  where s.id = a.estudio_id);
end $$;

create or replace function alumna_reservar(p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); r recuperaciones; c clases; debe text; motivo text;
begin
  perform from estudios where id = a.estudio_id for update;
  if exists (select from reservas_frenadas where alumna_id = a.id) then
    raise exception 'Tu estudio congeló tus reservas. Escribiles para resolverlo.';
  end if;
  select * into c from clases where id = p_clase and estudio_id = a.estudio_id;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  select x.* into r from recuperaciones x where x.alumna_id = a.id and x.usada_en is null and x.vence >= hoy() - 31
  order by coalesce(sin_pagar(a.id, x.cuota_id, null), traba(x, c)) is not null, x.cuota_id is not null, x.vence limit 1;
  motivo := case when r.id is not null then coalesce(sin_pagar(a.id, r.cuota_id, null), traba(r, c)) end;
  debe := sin_pagar(a.id, null, dia_de(c.inicio));
  -- Primero lo que tiene para recuperar, después su plan del mes y al final las sueltas, que pagó aparte.
  if (r.id is null or motivo is not null or (r.cuota_id is not null and debe is null and traba_plan(a.id, c) is null)) and exists (
      select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null) then
    if debe is not null then raise exception '%', debe; end if;
    perform reservar_plan(a.id, c, null);
    return;
  end if;
  if r.id is null then raise exception 'No tenés clases para recuperar.'; end if;
  if motivo is not null then raise exception '%', motivo; end if;
  perform reservar(r, c, null);
  perform anotar(c.id, a.id, case when r.cuota_id is null then 'Recuperación reservada' else 'Clase suelta reservada' end);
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
      where r.alumna_id = a.id and r.usada_en is null and sin_pagar(a.id, r.cuota_id, null) is null and traba(r, c) = 'No quedan camas libres en esa clase.')
    and not exists (select from clases c where c.id = p_clase and c.estudio_id = a.estudio_id and sin_pagar(a.id, null, dia_de(c.inicio)) is null and traba_plan(a.id, c) = 'No quedan camas libres en esa clase.') then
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
    select t.alumna_id, t.clase_id, t.avisada, not exists (select from reservas_frenadas f where f.alumna_id = t.alumna_id) and ((traba_plan(t.alumna_id, c) is null and sin_pagar(t.alumna_id, null, dia_de(c.inicio)) is null)
      or exists (select from recuperaciones r where r.alumna_id = t.alumna_id and r.usada_en is null and traba(r, c) is null and sin_pagar(r.alumna_id, r.cuota_id, null) is null)) as si
    from alertas t join clases c on c.id = t.clase_id where t.estudio_id = e for update of t),
  cambia as (
    update alertas t set avisada = case when p.si then now() end from puede p
    where t.alumna_id = p.alumna_id and t.clase_id = p.clase_id and p.si = (t.avisada is null)
    returning t.alumna_id, t.clase_id, t.avisada)
  select s.endpoint, s.p256dh, s.auth, dia_de(c.inicio), to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI')
  from cambia x join suscripciones s on s.alumna_id = x.alumna_id join clases c on c.id = x.clase_id
  where x.avisada is not null;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function exigir_pago(boolean) to hc_app;
