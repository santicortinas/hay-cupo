-- Lo que se decide con una pantalla que quedó vieja no puede pisar lo que pasó mientras tanto.
-- HC001: no se hizo nada porque algo cambió. La app muestra el mensaje y actualiza la pantalla (lib/ejecutar.ts).

-- Con la pausa, la cuota baja hasta lo que ya pagó: no debe nada más, y devolver plata lo decide la dueña.
create or replace function ajustar_cuotas(a uuid) returns void language plpgsql set search_path = public, pg_temp as $$
declare q record;
begin
  if not exists (select from alumnas where id = a and activa) then return; end if;
  for q in
    select c.*, case when k.cobra_pausa then c.base else con_pausa(a, c.mes, c.base) end as nuevo
    from cuotas c join cobros k on k.estudio_id = c.estudio_id
    where c.alumna_id = a and not c.a_mano and c.mes >= date_trunc('month', hoy()::timestamp)::date
  loop
    q.nuevo := greatest(q.nuevo, pagado(q.id));
    if q.nuevo <> q.monto then
      update cuotas set monto = q.nuevo where id = q.id;
      insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo)
      values (q.estudio_id, q.id, mi_id(), q.monto, q.nuevo, 'Cambió su pausa');
    end if;
  end loop;
end $$;

-- p_debe es lo que la pantalla decía que faltaba pagar: si no coincide, el pago puede estar ya cargado.
drop function cargar_pago(uuid, integer, date, text);
create function cargar_pago(p_cuota uuid, p_monto integer, p_fecha date, p_medio text, p_debe integer default null) returns integer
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
  return resta - p_monto;
end $$;

-- p_corrige en falso es una falta nueva: si ya había una (la alumna avisó, o la cargó otra persona), no se toca.
drop function cargar_falta(uuid, timestamp, boolean);
create function cargar_falta(p_lugar uuid, p_avisada timestamp, p_no_aviso boolean, p_corrige boolean default true) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_miembro(); l lugares; c clases; r recuperaciones; s estudios; t timestamptz; bien boolean;
begin
  select * into l from lugares where id = p_lugar and estudio_id = e;
  select * into c from clases where id = l.clase_id and (soy_duena() or profe_id = mi_id());
  if not found then raise exception 'No encontramos a esa alumna en la clase.'; end if;
  if c.cancelada is not null then raise exception 'Esa clase está cancelada.'; end if;
  if c.inicio < now() - interval '7 days' then raise exception 'Pasó más de una semana: esa clase ya no se puede cambiar.'; end if;
  if l.falta_avisada is not null and not p_corrige then
    raise exception 'Su falta ya estaba cargada y no la cambiamos. Si hay que corregirla, usá «Corregir aviso».' using errcode = 'HC001';
  end if;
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

revoke execute on all functions in schema public from public;
grant execute on function cargar_pago(uuid, integer, date, text, integer), cargar_falta(uuid, timestamp, boolean, boolean) to hc_app;
