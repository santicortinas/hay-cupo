-- Una recuperación no se pierde ni queda suelta sin que nadie lo sepa.

-- Suma los días de pausa al vencimiento, una sola vez por pausa. Si vencía un día sin clases, vale el día corrido (vence_real):
-- ese puede caer dentro de la pausa aunque el original no.
create or replace function congelar(e uuid) returns void language sql set search_path = public, pg_temp as $$
  update recuperaciones r set pausa_id = p.id,
    vence = case when r.vence < p.desde then vence_real(r.estudio_id, r.vence) else r.vence end + (p.vuelve - p.desde)
  from pausas p
  where p.estudio_id = e and p.vuelve > hoy() and r.alumna_id = p.alumna_id
    and r.usada_en is null and r.vence >= p.desde - 31 and vence_real(r.estudio_id, r.vence) >= p.desde and r.pausa_id is distinct from p.id;
$$;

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
  -- La cama que se liberó puede ser la de una alumna fija que estaba afuera.
  perform completar(e);
  return case when soy_duena() then (select id from recuperaciones where id = r.id and usada_en is null) end;
end $$;

create or replace function alumna_falta(p_lugar uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); s estudios; l lugares; c clases; bien boolean;
begin
  select * into s from estudios where id = a.estudio_id for update;
  select * into l from lugares where id = p_lugar and alumna_id = a.id;
  select * into c from clases where id = l.clase_id;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  if l.falta_avisada is not null then raise exception 'Ya habías avisado que no vas.'; end if;
  if c.cancelada is not null then raise exception 'Esa clase está cancelada.'; end if;
  if c.inicio <= now() then raise exception 'Esa clase ya empezó.'; end if;
  bien := now() <= c.inicio - make_interval(hours => s.horas_aviso);
  if bien and l.tipo = 'fija' then
    insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence)
    values (s.id, a.id, l.id, dia_de(c.inicio) + s.dias_recuperar) on conflict (lugar_id) do nothing;
  elsif bien then
    update recuperaciones set usada_en = null where id = l.recuperacion_id and usada_en = l.id;
  end if;
  perform anotar(c.id, a.id, 'Falta cargada', now());
  update lugares set falta_avisada = now(), a_tiempo = bien where id = l.id;
  perform congelar(s.id);
  perform completar(s.id);
  return bien;
end $$;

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
  perform anotar(l.clase_id, l.alumna_id, 'Recuperación quitada');
  perform congelar(e);
  -- La cama que se liberó puede ser la de una alumna fija que estaba afuera.
  perform completar(e);
  perform completar(e);
end $$;

create or replace function poner_fija(p_horario uuid, p_cama integer, p_alumna uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h horarios;
begin
  select * into h from horarios where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  if p_cama is null or p_cama not between 1 and h.cupo then raise exception 'Esa cama no existe en este horario.'; end if;
  if not exists (select from alumnas where id = p_alumna and estudio_id = e) then raise exception 'Elegí la alumna.'; end if;
  if exists (select from fijas where horario_id = h.id and cama = p_cama) then raise exception 'Esa cama ya tiene alumna fija.'; end if;
  if exists (select from fijas where horario_id = h.id and alumna_id = p_alumna) then
    raise exception 'Esa alumna ya tiene cama en este horario.';
  end if;
  insert into fijas (estudio_id, horario_id, alumna_id, cama) values (e, h.id, p_alumna, p_cama);
  -- Donde ya venía a recuperar, ese lugar pasa a ser el fijo y la recuperación le queda para otra clase.
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and l.alumna_id = p_alumna and c.horario_id = h.id and c.inicio > now() and c.cancelada is null and l.falta_avisada is null;
  update lugares l set tipo = 'fija', recuperacion_id = null from clases c
  where c.id = l.clase_id and l.alumna_id = p_alumna and c.horario_id = h.id and c.inicio > now() and c.cancelada is null
    and l.tipo = 'recupera' and l.falta_avisada is null;
  perform congelar(e);
  perform completar(e);
  return sin_lugar(p_alumna);
end $$;

-- Devuelve cuántas recuperaban en ese horario y tienen que elegir otra clase.
drop function terminar_horario(uuid);
create or replace function terminar_horario(p_horario uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); soltadas integer;
begin
  update horarios set activo = false where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  delete from fijas where horario_id = p_horario;
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and c.horario_id = p_horario and c.inicio > now();
  get diagnostics soltadas = row_count;
  perform congelar(e);
  delete from lugares l using clases c where c.id = l.clase_id and c.horario_id = p_horario and c.inicio > now()
    and l.falta_avisada is null and not exists (select from recuperaciones r where r.lugar_id = l.id);
  -- Las que tienen faltas quedan, para no perder el registro ni de dónde salió la recuperación.
  delete from clases c where c.horario_id = p_horario and c.inicio > now()
    and not exists (select from lugares l where l.clase_id = c.id) and not exists (select from cambios k where k.clase_id = c.id);
  update clases set cancelada = 'Horario dado de baja' where horario_id = p_horario and inicio > now() and cancelada is null;
  return soltadas;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function terminar_horario(uuid) to hc_app;
