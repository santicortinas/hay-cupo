-- Arreglos de la quinta auditoría, y lo que necesitan las mejoras de la dueña y de la alumna.
set local lock_timeout = '5s';

-- La dueña cerró sin dar clase para recuperar, por ejemplo por vacaciones del estudio.
alter table clases add column sin_recuperar boolean not null default false;

alter table avisos drop constraint avisos_tipo_check,
  add constraint avisos_tipo_check check (tipo in ('cancelada', 'reabierta', 'asignada', 'sacada', 'falta', 'falta_tarde', 'horario_nuevo', 'horario_sacado', 'horario_baja', 'horario_cambio', 'horario_soltada', 'baja', 'resumen', 'pago', 'vuelve'));

-- Un plan más caro siempre suma la diferencia, y volver antes de una pausa vuelve a cobrar esos días.
create or replace function poner_plan(p_alumna uuid, p_plan uuid, p_monto integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; p planes; antes uuid; q cuotas; completo integer; nuevo integer;
begin
  if not exists (select from alumnas where id = p_alumna and estudio_id = e and activa) then raise exception 'No encontramos a esa alumna.'; end if;
  if p_plan is null then
    delete from planes_alumna where alumna_id = p_alumna;
    return;
  end if;
  select * into p from planes where id = p_plan and estudio_id = e;
  if not found then raise exception 'No encontramos ese plan.'; end if;
  if p.sueltas is not null then raise exception 'Las clases sueltas se venden aparte, desde su ficha.'; end if;
  if not p.activo and not exists (select from planes_alumna where alumna_id = p_alumna and plan_id = p.id) then
    raise exception 'Ese plan ya no se ofrece. Elegí otro.';
  end if;
  select plan_id into antes from planes_alumna where alumna_id = p_alumna;
  insert into planes_alumna (alumna_id, estudio_id, plan_id) values (p_alumna, e, p.id)
  on conflict (alumna_id) do update set plan_id = excluded.plan_id;
  if p_monto is not null then
    if p_monto not between 0 and 10000000 then raise exception 'La cuota puede ser de $0 a $10.000.000.'; end if;
    if exists (select from cuotas where alumna_id = p_alumna and mes = m and not suelta) then
      raise exception 'Ya tiene la cuota de este mes. Para cambiarla, andá a Cuotas.';
    end if;
    insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan, desde, a_mano)
    values (e, p_alumna, m, p_monto, p_monto, greatest(m + 9, hoy()), p.nombre, case when p_monto <> p.precio then hoy() end,
      -- Si ya tenía una pausa este mes, el monto lo eligió la dueña sabiéndolo: no se descuenta de nuevo.
      exists (select from pausas x where x.alumna_id = p_alumna and x.desde < (m + interval '1 month')::date and x.vuelve > hoy()));
  end if;
  if antes is not distinct from p.id then return; end if;
  for q in select * from cuotas where alumna_id = p_alumna and mes >= m and not suelta
    and (plan is distinct from p.nombre or exists (select from planes where id = antes and lower(nombre) = lower(p.nombre))) loop
    completo := p.precio;
    -- Empezó a mitad de mes: la parte que le toca. Un plan por mes va entero, porque puede usar todas las clases.
    if q.desde is not null and p.clases is null then
      completo := greatest(100, round(p.precio::numeric * ((q.mes + interval '1 month')::date - q.desde) / ((q.mes + interval '1 month')::date - q.mes), -2));
    end if;
    if completo <= q.base then
      if q.a_mano and q.monto <= completo then update cuotas set base = completo, plan = p.nombre where id = q.id; end if;
      continue;
    end if;
    nuevo := least(10000000, case when q.a_mano then q.monto + completo - q.base
      else greatest(q.monto, con_pausa(p_alumna, q.mes, completo, case when p.clases is null then q.desde end)) end);
    -- Si estaba paga, la diferencia no nace vencida.
    update cuotas set base = completo, monto = nuevo, plan = p.nombre, desde = case when p.clases is null then q.desde end,
      vence = case when pagado(q.id) >= q.monto then greatest(q.vence, hoy()) else q.vence end where id = q.id;
    if nuevo <> q.monto then
      insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo) values (e, q.id, mi_id(), q.monto, nuevo, 'Cambió de plan');
    end if;
  end loop;
end $$;

create or replace function cambiar_cuota(p_cuota uuid, p_monto integer, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); q cuotas; m text := btrim(coalesce(p_motivo, ''));
begin
  select * into q from cuotas where id = p_cuota and estudio_id = e;
  if not found then raise exception 'No encontramos esa cuota.'; end if;
  if q.suelta and q.monto = 0 and not exists (select from recuperaciones where cuota_id = q.id) then
    raise exception 'Esa venta está anulada: ya no tiene esas clases. Si las compra, vendéselas de nuevo desde su ficha.' using errcode = 'HC001';
  end if;
  if p_monto is null or p_monto not between 0 and 10000000 then raise exception 'La cuota puede ser de $0 a $10.000.000.'; end if;
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  if p_monto < pagado(q.id) then raise exception 'Ya pagó más que eso. Anulá el pago primero.'; end if;
  if p_monto = q.monto then raise exception 'La cuota ya es de ese monto.'; end if;
  update cuotas set monto = p_monto, a_mano = true where id = q.id;
  update cuotas u set plan = p.nombre, base = least(u.base, greatest(p.precio, p_monto)) from planes_alumna x join planes p on p.id = x.plan_id
  where u.id = q.id and not u.suelta and u.mes >= date_trunc('month', hoy()::timestamp)::date and x.alumna_id = u.alumna_id and u.plan is distinct from p.nombre;
  insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo) values (e, q.id, mi_id(), q.monto, p_monto, m);
end $$;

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
      update cuotas set monto = q.nuevo, vence = case when q.nuevo > q.monto and pagado(q.id) >= q.monto then greatest(vence, hoy()) else vence end where id = q.id;
      insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo)
      values (q.estudio_id, q.id, mi_id(), q.monto, q.nuevo, case when borrada then 'Se borró a la alumna' else 'Cambió su pausa' end);
    end if;
  end loop;
end $$;

create or replace function vence_real(p_estudio uuid, p_vence date) returns date
language sql stable set search_path = public, pg_temp as $$
  select coalesce((select least(
    (select dia_de(c.inicio) from clases c where s.clases_hasta is not null and c.estudio_id = s.id and c.cancelada is null
      and c.inicio >= p_vence::timestamp at time zone 'America/Argentina/Buenos_Aires'
      and c.inicio < (least(s.clases_hasta, p_vence + 31) + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'
      order by c.inicio limit 1),
    (select min(d::date) from generate_series(greatest(p_vence, s.clases_hasta + 1)::timestamp, (p_vence + 31)::timestamp, interval '1 day') d
      where exists (select from horarios h where h.estudio_id = s.id and h.activo and h.dia = extract(isodow from d))))
    from estudios s where s.id = p_estudio), p_vence);
$$;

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

  -- Al mudar un horario de día, la fecha puede pasar a otra semana del mes.
  delete from lugares l using clases c, fijas f
  where c.id = l.clase_id and c.estudio_id = e and c.inicio > now() and c.cancelada is null
    and l.tipo = 'fija' and l.falta_avisada is null and f.horario_id = c.horario_id and f.alumna_id = l.alumna_id
    and not toca(f.semanas, c.inicio) and not exists (select from recuperaciones r where r.lugar_id = l.id);

  -- Se fue quien cubría a una fija: si no usó la clase que le dieron a cambio, recupera su lugar. Sobre la hora no, porque no llegaría a enterarse.
  with vuelven as (
    select l.id, l.estudio_id, l.alumna_id, l.clase_id from lugares l join clases c on l.clase_id = c.id and c.estudio_id = e and c.cancelada is null and l.cubierta
    and c.inicio > now() + make_interval(hours => (select horas_aviso from estudios where id = e))
    and exists (select from fijas f where f.horario_id = c.horario_id and f.alumna_id = l.alumna_id and f.cama = l.cama and l.cama <= c.cupo and toca(f.semanas, c.inicio))
    and not exists (select from lugares o where o.clase_id = c.id and o.cama = l.cama and o.falta_avisada is null)
    and not exists (select from pausas p where p.alumna_id = l.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve)
      and exists (select from recuperaciones r where r.lugar_id = l.id and r.usada_en is null)),
  avisadas as (
    insert into avisos (estudio_id, alumna_id, tipo, clase_id)
    select w.estudio_id, w.alumna_id, 'vuelve', w.clase_id from vuelven w join cuentas_alumna x on x.alumna_id = w.alumna_id)
  delete from recuperaciones r using vuelven w where r.lugar_id = w.id;
  delete from lugares l using clases c where l.clase_id = c.id and c.estudio_id = e and c.cancelada is null and l.cubierta
    and c.inicio > now() + make_interval(hours => (select horas_aviso from estudios where id = e))
    and exists (select from fijas f where f.horario_id = c.horario_id and f.alumna_id = l.alumna_id and f.cama = l.cama and l.cama <= c.cupo and toca(f.semanas, c.inicio))
    and not exists (select from lugares o where o.clase_id = c.id and o.cama = l.cama and o.falta_avisada is null)
    and not exists (select from pausas p where p.alumna_id = l.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve)
    and not exists (select from recuperaciones r where r.lugar_id = l.id);

  -- Si otra ya tomó la cama mientras la fija no venía, se la queda ese día.
  insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo)
  select c.estudio_id, c.id, f.alumna_id, f.cama, 'fija'
  from clases c join fijas f on f.horario_id = c.horario_id
  where c.estudio_id = e and c.inicio > now() and c.cancelada is null and f.cama <= c.cupo and toca(f.semanas, c.inicio)
    and not exists (select from pausas p where p.alumna_id = f.alumna_id
      and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve)
  on conflict do nothing;
$$;

create or replace function traba_vuelta(l lugares, c clases) returns text language sql stable set search_path = public, pg_temp as $$
  select case
    when l.falta_avisada is null then 'Ya estás anotada en esa clase.'
    when c.cancelada is not null then 'Esa clase está cancelada.'
    when c.inicio <= now() then 'Esa clase ya empezó.'
    when exists (select from pausas p where p.alumna_id = l.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve) then 'Ese día estás en pausa.'
    -- Con una reserva suelta es como reservar de nuevo: valen las mismas reglas.
    when l.tipo <> 'fija' and exists (select from reservas_frenadas f where f.alumna_id = l.alumna_id) then 'Tu estudio congeló tus reservas. Escribiles para resolverlo.'
    when l.tipo <> 'fija' and sin_pagar(l.alumna_id, (select r.cuota_id from recuperaciones r where r.id = l.recuperacion_id), case when l.tipo = 'plan' then dia_de(c.inicio) end) is not null
      then sin_pagar(l.alumna_id, (select r.cuota_id from recuperaciones r where r.id = l.recuperacion_id), case when l.tipo = 'plan' then dia_de(c.inicio) end)
    when l.tipo = 'fija' and (l.cama > c.cupo or exists (select from lugares o where o.clase_id = c.id and o.cama = l.cama and o.falta_avisada is null))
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

create or replace function alumna_vuelve(p_lugar uuid) returns void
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
  update lugares set falta_avisada = null, a_tiempo = null, cubierta = false, cama = l.cama where id = l.id;
end $$;

-- Con p_recuperan en false, las fijas no ganan una clase. Quien venía a recuperar o con su plan no la pierde nunca.
drop function cancelar_clase(uuid, text);
create function cancelar_clase(p_clase uuid, p_motivo text, p_recuperan boolean default true) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases; m text := btrim(coalesce(p_motivo, '')); limite date; n integer;
begin
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  -- Ese texto marca las clases de un horario que ya no existe.
  if lower(m) = 'horario dado de baja' then raise exception 'Escribí otro motivo, por ejemplo «Ese día no hay clase».'; end if;
  select * into c from clases where id = p_clase and estudio_id = e;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  if c.cancelada is not null then raise exception 'Esa clase ya estaba cancelada.' using errcode = 'HC001'; end if;
  if c.inicio <= now() then raise exception 'Esa clase ya empezó.'; end if;
  select dia_de(c.inicio) + dias_recuperar into limite from estudios where id = e;
  update clases set cancelada = m, sin_recuperar = not p_recuperan where id = c.id;
  -- Se compara sin los días de una pausa en curso: congelar, más abajo, los vuelve a sumar una sola vez.
  update recuperaciones r set usada_en = null, pausa_id = null, vence = greatest(limite,
    r.vence - coalesce((select p.vuelve - p.desde from pausas p where p.id = r.pausa_id and p.vuelve > hoy()), 0))
  from lugares l where r.usada_en = l.id and l.clase_id = c.id;
  delete from lugares where clase_id = c.id and tipo = 'recupera' and falta_avisada is null;
  insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence, por_cancelacion)
  select e, l.alumna_id, l.id, limite, true from lugares l
  where p_recuperan and l.clase_id = c.id and not exists (select from recuperaciones r where r.lugar_id = l.id)
    -- Lo reservado con un plan que ya no tiene no puede volver a ese plan.
    and (l.tipo = 'fija' or (l.tipo = 'plan' and l.a_tiempo is distinct from true and not exists (select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = l.alumna_id and q.clases is not null)));
  get diagnostics n = row_count;
  perform congelar(e);
  return n;
end $$;

create function cancelar_dias(p_desde date, p_hasta date, p_motivo text, p_recuperan boolean) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); x uuid; clases_ integer := 0; dadas integer := 0;
begin
  if p_desde is null or p_hasta is null or p_desde < hoy() or p_hasta < p_desde then raise exception 'Revisá las fechas: el primer día tiene que ser hoy o después, y el último no puede ser anterior.'; end if;
  if p_recuperan is null then raise exception 'Elegí si esas clases se recuperan.'; end if;
  perform asegurar(e);
  if p_hasta > (select clases_hasta from estudios where id = e) then raise exception 'Podés cerrar hasta 8 semanas adelante.'; end if;
  for x in select id from clases where estudio_id = e and dia_de(inicio) between p_desde and p_hasta and inicio > now() and cancelada is null order by inicio loop
    dadas := dadas + cancelar_clase(x, p_motivo, p_recuperan);
    clases_ := clases_ + 1;
  end loop;
  if clases_ = 0 then raise exception 'En esos días no quedan clases para cancelar.'; end if;
  return json_build_object('clases', clases_, 'dadas', dadas);
end $$;

-- Lo que pasaría al cerrar esos días, para verlo antes de confirmar.
create function contar_cierre(p_desde date, p_hasta date) returns json
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  return (select json_build_object('clases', count(distinct c.id), 'recuperan', count(l.id))
    from clases c left join lugares l on l.clase_id = c.id and not exists (select from recuperaciones r where r.lugar_id = l.id)
      and (l.tipo = 'fija' or (l.tipo = 'plan' and l.a_tiempo is distinct from true and not exists (select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = l.alumna_id and q.clases is not null)))
    where c.estudio_id = e and dia_de(c.inicio) between p_desde and p_hasta and c.inicio > now() and c.cancelada is null);
end $$;

create or replace function reabrir_clase(p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases; usada record; x record; k integer; otra uuid;
begin
  select k.* into c from clases k join horarios h on h.id = k.horario_id
  where k.id = p_clase and k.estudio_id = e and k.cancelada is not null and h.activo;
  if not found then raise exception 'Esa clase no se puede volver a abrir.'; end if;
  if c.inicio <= now() then raise exception 'Esa clase ya pasó.'; end if;
  select a.nombre, k.inicio into usada from recuperaciones r join lugares l on l.id = r.lugar_id
  join alumnas a on a.id = r.alumna_id join lugares u on u.id = r.usada_en join clases k on k.id = u.clase_id
  where l.clase_id = c.id and r.por_cancelacion order by k.inicio limit 1;
  if found then
    raise exception 'No se puede volver a abrir la clase de las %: % ya % otra para recuperarla, el % a las %.%', to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'), usada.nombre,
      case when usada.inicio > now() then 'reservó' else 'usó' end,
      to_char(usada.inicio at time zone 'America/Argentina/Buenos_Aires', 'DD/MM'), to_char(usada.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
      case when usada.inicio > now() then ' Sacala de esa clase y probá de nuevo.' else '' end;
  end if;
  delete from recuperaciones r using lugares l where l.id = r.lugar_id and l.clase_id = c.id and r.por_cancelacion;
  -- Se arma de nuevo con las fijas de hoy, por si algo cambió mientras estaba cancelada.
  delete from lugares where clase_id = c.id and falta_avisada is null and tipo <> 'plan';
  update clases set cancelada = null, sin_recuperar = false where id = c.id;
  -- Si se vuelve a cancelar, no hay que avisarles a las de esta vez.
  update cambios set que = 'Recuperación quitada' where clase_id = c.id and que = 'Recuperación suelta por cancelar la clase';
  -- Quien había avisado tarde a su recuperación la vuelve a perder: la clase al final se da.
  update recuperaciones r set usada_en = l.id from lugares l
  where l.clase_id = c.id and l.tipo = 'recupera' and l.a_tiempo = false and r.id = l.recuperacion_id and r.usada_en is null;
  perform completar(e);
  -- Si mientras tanto se sacaron camas, quien quedó en una que ya no existe pasa a otra.
  for x in select l.id, l.alumna_id, a.nombre from lugares l join alumnas a on a.id = l.alumna_id
      where l.clase_id = c.id and l.falta_avisada is null and l.cama > c.cupo loop
    k := cama_suelta(c);
    if k is null then raise exception 'No se puede volver a abrir: ahora ese horario tiene menos camas y no queda lugar para %. Sumale una cama y probá de nuevo.', x.nombre; end if;
    update lugares set cama = k where id = x.id;
    perform anotar(c.id, x.alumna_id, 'Pasó a la cama ' || k);
  end loop;
  -- Una fija nueva puede encontrar su cama reservada: la suelta se corre. Si está completa, le queda una clase para acomodarla.
  for x in select f.alumna_id, f.cama from fijas f where f.horario_id = c.horario_id and f.cama <= c.cupo and toca(f.semanas, c.inicio)
      and not exists (select from lugares l where l.clase_id = c.id and l.alumna_id = f.alumna_id)
      and not exists (select from pausas p where p.alumna_id = f.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve) loop
    k := cama_suelta(c, x.cama);
    if k is not null then
      update lugares set cama = k where clase_id = c.id and cama = x.cama and falta_avisada is null returning alumna_id into otra;
      perform anotar(c.id, otra, 'Pasó a la cama ' || k);
      insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) values (e, c.id, x.alumna_id, x.cama, 'fija');
    else
      insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, falta_avisada, a_tiempo, cubierta)
      values (e, c.id, x.alumna_id, x.cama, 'fija', now(), true, true) returning id into otra;
      insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence, sin_tope)
      select e, x.alumna_id, otra, dia_de(c.inicio) + s.dias_recuperar, true from estudios s where s.id = e;
    end if;
  end loop;
  perform congelar(e);
end $$;

-- Reabre una clase o un día entero, y dice qué fijas quedaron afuera.
create function reabrir(p_clase uuid, p_dia date) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if p_clase is not null then perform reabrir_clase(p_clase); else perform reabrir_dia(p_dia); end if;
  return (select coalesce(json_agg(distinct a.nombre), '[]') from lugares l join alumnas a on a.id = l.alumna_id
    where l.estudio_id = e and l.cubierta and l.falta_avisada = now());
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
  -- Sin el horario, tampoco le quedan las clases dadas por los días que cubría otra, si no las usó.
  delete from recuperaciones r using lugares l, clases c
  where l.id = r.lugar_id and c.id = l.clase_id and c.horario_id = p_horario and l.cubierta and r.usada_en is null and c.inicio > now();
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and c.horario_id = p_horario and c.inicio > now();
  perform congelar(e);
  delete from lugares l using clases c where c.id = l.clase_id and c.horario_id = p_horario and c.inicio > now()
    and (l.falta_avisada is null or l.cubierta) and not exists (select from recuperaciones r where r.lugar_id = l.id);
  -- Las que tienen faltas quedan, para no perder el registro ni de dónde salió la recuperación.
  delete from clases c where c.horario_id = p_horario and c.inicio > now()
    and not exists (select from lugares l where l.clase_id = c.id) and not exists (select from cambios k where k.clase_id = c.id);
  update clases set cancelada = 'Horario dado de baja' where horario_id = p_horario and inicio > now() and cancelada is null;
  return soltadas;
end $$;

create or replace function cambiar_horario(p_horario uuid, p_dia integer, p_hora time, p_profe uuid, p_cupo integer) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h horarios; ocupada integer; soltadas integer := 0; suelta record;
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
    insert into avisos (estudio_id, alumna_id, tipo, horario_id, dia, hora)
    select distinct e, x.alumna_id, 'horario_soltada', h.id, h.dia, h.hora
    from lugares l join clases c on c.id = l.clase_id join cuentas_alumna x on x.alumna_id = l.alumna_id
    where l.tipo <> 'fija' and l.falta_avisada is null and c.horario_id = h.id and c.inicio > now() and c.cancelada is null;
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
  if ocupada > p_cupo and not exists (select from fijas where horario_id = h.id and cama > p_cupo) then
    select a.nombre, l.cama, dia_de(c.inicio) as dia into suelta from lugares l join clases c on c.id = l.clase_id join alumnas a on a.id = l.alumna_id
    where c.horario_id = h.id and c.inicio > now() and c.cancelada is null and l.falta_avisada is null and l.cama > p_cupo order by c.inicio limit 1;
    raise exception 'La cama % la usa % el %. Sacala de esa clase antes de sacar camas.', suelta.cama, suelta.nombre, to_char(suelta.dia, 'DD/MM');
  end if;
  if ocupada > p_cupo then raise exception 'La cama % está ocupada. Liberala antes de sacar camas.', ocupada; end if;
  update horarios set dia = p_dia, hora = p_hora, profe_id = p_profe, cupo = p_cupo where id = h.id;
  update clases set cupo = p_cupo, profe_id = case when profe_id = h.profe_id then p_profe else profe_id end
  where horario_id = h.id and inicio > now();
  perform congelar(e);
  perform completar(e);
  return soltadas;
end $$;

create or replace function dar_fija(p_horario uuid, p_cama integer, p_alumna uuid, p_semanas integer default null) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer := poner_fija(p_horario, p_cama, p_alumna, p_semanas);
begin
  return (select json_build_object('corridas', n,
      'llenas', coalesce(json_agg(dia_de(c.inicio) order by c.inicio) filter (where l.cubierta), '[]'),
      -- Una que ya usó no le queda.
      'quedaron', count(*) filter (where l.cubierta and exists (select from recuperaciones r where r.lugar_id = l.id and r.usada_en is null)),
      'arranca', min(dia_de(c.inicio)) filter (where l.falta_avisada is null))
    from lugares l join clases c on c.id = l.clase_id
    where c.horario_id = p_horario and l.alumna_id = p_alumna and c.inicio > now() and c.cancelada is null);
end $$;

create or replace function sin_cambios(p_que text, p_id uuid, p_antes text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e uuid := case when p_que = 'frase' then exigir_miembro() else exigir_duena() end; ahora text;
begin
  select case p_que
    when 'reglas' then (select concat_ws('|', horas_aviso, dias_recuperar, max_por_mes) from estudios where id = e)
    when 'pausa' then coalesce((select cobra_pausa from cobros where estudio_id = e), true)::text
    when 'ven' then coalesce((select concat_ws('|', alumna_ve::text, coalesce(alias, '')) from cobros where estudio_id = e), 'true|')
    when 'plan' then (select concat_ws('|', nombre, coalesce(descripcion, ''), coalesce(veces::text, ''), coalesce(clases::text, ''), precio, coalesce(sueltas::text, ''), coalesce(dias::text, ''))
      from planes where id = p_id and estudio_id = e)
    when 'pagina' then coalesce((select concat_ws('|', publicada::text, coalesce(descripcion, ''), coalesce(direccion, ''), coalesce(whatsapp, ''), color, con_precios::text)
      from paginas where estudio_id = e), 'false||||#2b4c8c|false')
    when 'prueba' then coalesce((select concat_ws('|', prueba::text, coalesce(prueba_detalle, '')) from paginas where estudio_id = e), 'false|')
    when 'alumna' then (select concat_ws('|', a.nombre, coalesce(t.telefono, '')) from alumnas a left join contactos t on t.alumna_id = a.id where a.id = p_id and a.estudio_id = e)
    when 'baja' then coalesce((select dia_de(pedida)::text from bajas where alumna_id = p_id and estudio_id = e), '')
    when 'plan_alumna' then coalesce((select plan_id::text from planes_alumna where alumna_id = p_id and estudio_id = e), '')
    when 'vuelta' then coalesce((select p.vuelve::text from pausas p join alumnas a on a.id = p.alumna_id where a.id = p_id and a.estudio_id = e and p.vuelve > hoy()), '')
    when 'sueltas' then (select count(*)::text from recuperaciones r where r.alumna_id = p_id and r.estudio_id = e and r.usada_en is null and r.cuota_id is not null
      and r.vence >= hoy() - 31 and vence_real(r.estudio_id, r.vence) >= hoy())
    when 'cuota' then (select monto::text from cuotas where id = p_id and estudio_id = e)
    when 'precio' then (select precio::text from planes where id = p_id and estudio_id = e)
    when 'horario' then (select concat_ws('|', dia, to_char(hora, 'HH24:MI'), profe_id, cupo) from horarios where id = p_id and estudio_id = e)
    when 'profe' then (select profe_id::text from clases where id = p_id and estudio_id = e)
    when 'frase' then coalesce((select x.frase from fichas_profe x join miembros m on m.id = x.miembro_id where m.id = p_id and m.estudio_id = e), '')
    when 'llevar' then coalesce((select que_llevar from estudios where id = e), '')
    when 'pregunta' then (select concat_ws('|', pregunta, respuesta) from preguntas where id = p_id and estudio_id = e) end into ahora;
  if p_antes is not null and ahora <> p_antes then
    if p_que = 'sueltas' then
      raise exception 'Cambiaron sus clases sueltas y no cargamos esta venta. Fijate si ya está antes de venderla de nuevo.' using errcode = 'HC001';
    end if;
    raise exception 'Esto cambió en otra pantalla y no guardamos nada. Ahora ves lo último: revisalo y hacé el cambio de nuevo.' using errcode = 'HC001';
  end if;
  return true;
end $$;

create or replace function cargar_pago(p_cuota uuid, p_monto integer, p_fecha date, p_medio text, p_debe integer default null) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); q cuotas; resta integer;
begin
  select * into q from cuotas where id = p_cuota and estudio_id = e;
  if not found then raise exception 'No encontramos esa cuota.'; end if;
  resta := q.monto - pagado(q.id);
  if resta <= 0 then raise exception 'Esta cuota ya está paga.' using errcode = 'HC001'; end if;
  if p_debe <> resta then
    raise exception 'Esta cuota cambió y no cargamos el pago: ahora le quedan $% por pagar. Fijate en sus pagos antes de cargarlo de nuevo.',
      replace(to_char(resta, 'FM99,999,999'), ',', '.') using errcode = 'HC001';
  end if;
  if p_monto is null or p_monto < 1 then raise exception 'Escribí cuánto pagó.'; end if;
  if p_monto > resta then raise exception 'Es más de lo que debe: le quedan $% por pagar.', replace(to_char(resta, 'FM99,999,999'), ',', '.'); end if;
  if p_fecha is null or p_fecha > hoy() or p_fecha < hoy() - 366 then
    raise exception 'Revisá la fecha: tiene que ser de hoy o anterior, hasta un año atrás.';
  end if;
  if p_medio is null or p_medio not in ('efectivo', 'transferencia', 'tarjeta') then raise exception 'Elegí cómo pagó.'; end if;
  insert into pagos (estudio_id, cuota_id, monto, fecha, medio, cargado_por) values (e, q.id, p_monto, p_fecha, p_medio, mi_id());
  -- Se entera de que ya está, y de que puede reservar. Sin montos.
  if p_monto = resta and coalesce((select alumna_ve from cobros where estudio_id = e), true) then
    insert into avisos (estudio_id, alumna_id, tipo, datos)
    select e, q.alumna_id, 'pago', json_build_object('mes', q.mes, 'suelta', q.suelta, 'cuota', q.id) from cuentas_alumna x where x.alumna_id = q.alumna_id;
  end if;
  return resta - p_monto;
end $$;

create or replace function anular_pago(p_pago uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m text := btrim(coalesce(p_motivo, '')); q uuid;
begin
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  update pagos set anulado = now(), anulado_por = mi_id(), motivo = m where id = p_pago and estudio_id = e and anulado is null
  returning cuota_id into q;
  if not found then raise exception 'No encontramos ese pago, o ya estaba anulado.' using errcode = 'HC001'; end if;
  delete from avisos where estudio_id = e and tipo = 'pago' and datos->>'cuota' = q::text;
  -- Si una pausa no la había tocado porque estaba paga, ahora sí.
  perform ajustar_cuotas(alumna_id) from cuotas where id = q;
end $$;

create or replace function avisos_armados(p_ids bigint[]) returns table (alumna_id uuid, miembro_id uuid, tipo text, creado timestamptz, visto boolean, cosas json)
language sql stable set search_path = public, pg_temp as $$
  select v.alumna_id, v.miembro_id, v.tipo, v.creado, bool_and(v.visto is not null),
    json_agg(json_build_object('fecha', dia_de(c.inicio), 'hora', coalesce(to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'), to_char(v.hora, 'HH24:MI')),
      'dia', v.dia, 'nuevoDia', h.dia, 'nuevaHora', to_char(h.hora, 'HH24:MI'), 'alumna', a.nombre,
      'pierde', exists (select from lugares l where l.clase_id = c.id and l.alumna_id = v.alumna_id and c.sin_recuperar and (l.tipo = 'fija' or (l.tipo = 'plan' and not exists (select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = l.alumna_id and q.clases is not null)))), 'datos', v.datos) order by c.inicio, v.id)
  from avisos v left join clases c on c.id = v.clase_id left join horarios h on h.id = v.horario_id left join alumnas a on a.id = v.sobre
  where v.id = any (p_ids) group by v.alumna_id, v.miembro_id, v.tipo, v.creado;
$$;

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
    'debeVencida', coalesce((select k.alumna_ve from cobros k where k.estudio_id = s.id), true)
      and exists (select from cuotas q where q.alumna_id = a.id and q.vence < hoy() and pagado(q.id) < q.monto),
    'fijos', coalesce((select json_agg(json_build_object('dia', h.dia, 'hora', to_char(h.hora, 'HH24:MI'), 'profe', m.nombre, 'semanas', f.semanas) order by h.dia, h.hora)
      from fijas f join horarios h on h.id = f.horario_id join miembros m on m.id = h.profe_id where f.alumna_id = a.id), '[]'),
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
        'profe', m.nombre, 'recupera', l.tipo = 'recupera', 'suelta', exists (select from recuperaciones z where z.id = l.recuperacion_id and z.cuota_id is not null), 'cubierta', l.cubierta, 'delPlan', l.tipo = 'plan', 'cancelada', c.cancelada is not null, 'falta', l.falta_avisada is not null, 'puedeVolver', l.falta_avisada is not null and v.traba is null, 'motivo', case when l.falta_avisada is not null and c.cancelada is null then v.traba end,
        'pierde', c.sin_recuperar and (l.tipo = 'fija' or (l.tipo = 'plan' and not exists (select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = l.alumna_id and q.clases is not null))),
        'sinPerder', l.a_tiempo, 'aTiempo', now() <= c.inicio - make_interval(hours => s.horas_aviso)) order by c.inicio)
      from lugares l join clases c on c.id = l.clase_id join miembros m on m.id = c.profe_id
        cross join lateral (select traba_vuelta(l, c) as traba) v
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
      select coalesce(o.dia, t.dia) as dia, case when o.id is null then case when t.cancelada then 'cancelada' else 'falta' end when o.paso then 'hecha' else 'anotada' end as estado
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
grant execute on function cancelar_clase(uuid, text, boolean), cancelar_dias(date, date, text, boolean), contar_cierre(date, date), reabrir(uuid, date) to hc_app;
