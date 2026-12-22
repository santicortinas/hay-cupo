-- El registro dice siempre que una alumna dejó de recuperar en una clase, sea por una pausa, una cancelación o a mano.
create function salida_de_recuperacion() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (select from alumnas where id = old.alumna_id) then perform anotar(old.clase_id, old.alumna_id, 'Recuperación quitada'); end if;
  return null;
end $$;
create trigger salida_de_recuperacion after delete on lugares for each row
  when (old.tipo = 'recupera' and old.falta_avisada is null) execute function salida_de_recuperacion();

create or replace function quitar_recuperacion(p_lugar uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); l lugares;
begin
  select x.* into l from lugares x join clases c on c.id = x.clase_id
  where x.id = p_lugar and x.estudio_id = e and x.tipo = 'recupera' and x.falta_avisada is null
    and c.inicio > now() and c.cancelada is null;
  if not found then raise exception 'Esa clase ya empezó o la alumna ya no está anotada.'; end if;
  update recuperaciones set usada_en = null where usada_en = l.id;
  delete from lugares where id = l.id;
  perform congelar(e);
  -- La cama que se liberó puede ser la de una alumna fija que estaba afuera.
  perform completar(e);
end $$;

create or replace function cargar_falta(p_lugar uuid, p_avisada timestamp, p_no_aviso boolean, p_corrige boolean default true) returns uuid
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
  -- Si la hora del aviso no cambió, vale lo que se decidió al cargarla, aunque la regla del estudio ahora sea otra.
  bien := case when l.a_tiempo is not null and date_trunc('minute', t) = date_trunc('minute', l.falta_avisada) then l.a_tiempo
    else t <= c.inicio - make_interval(hours => s.horas_aviso) end and not coalesce(p_no_aviso, false);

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
  -- La cama que se liberó puede ser la de una alumna fija que estaba afuera.
  perform completar(e);
  return case when soy_duena() then (select id from recuperaciones where id = r.id and usada_en is null) end;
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
  -- Quien había avisado tarde a su recuperación la vuelve a perder: la clase al final se da.
  update recuperaciones r set usada_en = l.id from lugares l
  where l.clase_id = c.id and l.tipo = 'recupera' and l.a_tiempo = false and r.id = l.recuperacion_id and r.usada_en is null;
  perform completar(e);
end $$;

revoke execute on all functions in schema public from public;

-- Si esa recuperación se puede usar en esa clase. Con los permisos de la app, traba revisa cada tabla de nuevo por cada clase:
-- buscar lugar tardaba 3 segundos. Acá se mira una vez quién es, y responde solo a la dueña de ese estudio.
create function puede_recuperar(p_recuperacion uuid, p_clase uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select traba(r, c) is null from recuperaciones r join clases c on c.estudio_id = r.estudio_id
    where r.id = p_recuperacion and c.id = p_clase and r.estudio_id = mi_estudio() and soy_duena()), false);
$$;
revoke execute on function puede_recuperar(uuid, uuid) from public;
grant execute on function puede_recuperar(uuid, uuid) to hc_app;
