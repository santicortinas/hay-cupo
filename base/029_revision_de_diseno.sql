-- Lo que encontró la revisión de diseño: recordatorios de pago, «Al final voy» y el máximo por mes a la vista.
set local lock_timeout = '5s';

alter table cuotas add column recordada date;

create function marcar_recordada(p_cuota uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  update cuotas set recordada = hoy() where id = p_cuota and estudio_id = e;
  if not found then raise exception 'No encontramos esa cuota.'; end if;
end $$;

-- Cuántas recuperó o tiene reservadas ese mes. Cuentan las mismas que en traba().
create function recuperadas_mes(a uuid, p_dia date) returns integer language sql stable set search_path = public, pg_temp as $$
  select count(*)::int from recuperaciones o join lugares l on l.id = o.usada_en join clases k on k.id = l.clase_id
  where o.alumna_id = a and not o.por_cancelacion and not o.sin_tope
    and date_trunc('month', dia_de(k.inicio)::timestamp) = date_trunc('month', p_dia::timestamp);
$$;

-- Por qué no puede arrepentirse de una falta. null: puede.
create function traba_vuelta(l lugares, c clases) returns text language sql stable set search_path = public, pg_temp as $$
  select case
    when l.falta_avisada is null then 'Ya estás anotada en esa clase.'
    when c.cancelada is not null then 'Esa clase está cancelada.'
    when c.inicio <= now() then 'Esa clase ya empezó.'
    when exists (select from pausas p where p.alumna_id = l.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve) then 'Ese día estás en pausa.'
    -- Con una reserva suelta es como reservar de nuevo: valen las mismas reglas.
    when l.tipo <> 'fija' and exists (select from reservas_frenadas f where f.alumna_id = l.alumna_id) then 'Tu estudio congeló tus reservas. Escribiles para resolverlo.'
    when l.tipo <> 'fija' and sin_pagar(l.alumna_id, (select r.cuota_id from recuperaciones r where r.id = l.recuperacion_id), case when l.tipo = 'plan' then dia_de(c.inicio) end) is not null
      then sin_pagar(l.alumna_id, (select r.cuota_id from recuperaciones r where r.id = l.recuperacion_id), case when l.tipo = 'plan' then dia_de(c.inicio) end)
    when l.cubierta or (l.tipo = 'fija' and (l.cama > c.cupo or exists (select from lugares o where o.clase_id = c.id and o.cama = l.cama and o.falta_avisada is null)))
      then 'Otra ya tiene tu lugar ese día.'
    when l.tipo <> 'fija' and cama_suelta(c) is null then 'Esa clase ya se completó.'
    when l.tipo = 'fija' and exists (select from recuperaciones r where r.lugar_id = l.id and r.usada_en is not null) then 'Ya usaste la clase que te quedó para recuperar.'
    when l.tipo = 'recupera' and not exists (select from recuperaciones r where r.id = l.recuperacion_id and (r.usada_en is null or r.usada_en = l.id))
      then 'Ya usaste esa clase otro día.'
    when l.tipo = 'recupera' and exists (select from recuperaciones r join estudios s on s.id = r.estudio_id where r.id = l.recuperacion_id and r.usada_en is null
        and not r.por_cancelacion and not r.sin_tope and recuperadas_mes(l.alumna_id, dia_de(c.inicio)) >= s.max_por_mes)
      then 'Ya llegaste al máximo de recuperaciones de ese mes.'
    -- La que avisó tarde ya cuenta como usada.
    when l.tipo = 'plan' and l.a_tiempo and clases_usadas(l.alumna_id, dia_de(c.inicio)) >= coalesce((select q.clases from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = l.alumna_id), 0)
      then 'Ya usaste todas las clases de tu plan de ese mes.'
  end;
$$;

-- «Al final voy»: deshace el aviso mientras su lugar siga libre.
create function alumna_vuelve(p_lugar uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); l lugares; c clases; motivo text;
begin
  perform from estudios where id = a.estudio_id for update;
  select * into l from lugares where id = p_lugar and alumna_id = a.id;
  select * into c from clases where id = l.clase_id;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  motivo := traba_vuelta(l, c);
  if motivo is not null then raise exception '%', motivo using errcode = 'HC001'; end if;
  if l.tipo = 'fija' then
    delete from recuperaciones where lugar_id = l.id;
  else
    l.cama := cama_suelta(c);
    update recuperaciones set usada_en = l.id where id = l.recuperacion_id;
  end if;
  perform anotar(c.id, a.id, 'Falta quitada');
  update lugares set falta_avisada = null, a_tiempo = null, cama = l.cama where id = l.id;
end $$;

-- La de un plan por mes no tiene recuperación: se puede quitar igual.
create or replace function quitar_falta(p_lugar uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_miembro(); l lugares; c clases; r recuperaciones; k integer;
begin
  select * into l from lugares where id = p_lugar and estudio_id = e and falta_avisada is not null;
  select * into c from clases where id = l.clase_id and (soy_duena() or profe_id = mi_id());
  if not found then raise exception 'No encontramos esa falta.' using errcode = 'HC001'; end if;
  if c.cancelada is not null then raise exception 'Esa clase está cancelada.'; end if;
  if c.inicio < now() - interval '7 days' then raise exception 'Pasó más de una semana: esa clase ya no se puede cambiar.'; end if;
  if exists (select from pausas p where p.alumna_id = l.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve) then
    raise exception '%', case when soy_duena() then 'La alumna está en pausa ese día.' else 'Esta falta la tiene que corregir la dueña.' end;
  end if;
  if l.cama <= c.cupo and not exists (select from lugares o where o.clase_id = c.id and o.cama = l.cama and o.falta_avisada is null) then
    k := l.cama;
  elsif l.tipo = 'fija' then
    raise exception 'Ese día su lugar ya lo cubrió otra alumna, y no se le quita.';
  else
    k := cama_suelta(c);
  end if;
  if k is null then raise exception 'La clase está completa: su cama ya la usa otra alumna.'; end if;
  if l.tipo = 'fija' then
    select * into r from recuperaciones where lugar_id = l.id;
    if r.usada_en is not null then perform falta_usada(); end if;
    delete from recuperaciones where id = r.id;
  else
    select * into r from recuperaciones where id = l.recuperacion_id;
    if l.tipo = 'recupera' and r.id is null then raise exception 'La clase con la que venía ya no está: se quitó la falta que se la había dado.'; end if;
    if r.usada_en <> l.id then perform falta_usada(); end if;
    update recuperaciones set usada_en = l.id where id = r.id;
  end if;
  perform anotar(c.id, l.alumna_id, 'Falta quitada');
  update lugares set falta_avisada = null, a_tiempo = null, cubierta = false, cama = k where id = l.id;
  return k;
end $$;

create or replace function alumna_panel() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  perform asegurar(a.estudio_id);
  return (select json_build_object(
    'nombre', a.nombre, 'estudio', s.nombre, 'horas', s.horas_aviso, 'max', s.max_por_mes, 'recuperadas', recuperadas_mes(a.id, hoy()),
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
        'profe', m.nombre, 'recupera', l.tipo = 'recupera', 'suelta', exists (select from recuperaciones z where z.id = l.recuperacion_id and z.cuota_id is not null), 'cubierta', l.cubierta, 'delPlan', l.tipo = 'plan', 'cancelada', c.cancelada is not null, 'falta', l.falta_avisada is not null, 'puedeVolver', l.falta_avisada is not null and traba_vuelta(l, c) is null,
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

revoke execute on all functions in schema public from public;
grant execute on function marcar_recordada(uuid), alumna_vuelve(uuid) to hc_app;
