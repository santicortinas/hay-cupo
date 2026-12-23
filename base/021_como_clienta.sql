-- Lo que encontró la auditoría como clienta. Casi todo ya existía: cambia solo lo necesario.
set local lock_timeout = '5s';

-- La ñ queda: Peña y Pena son dos apellidos.
create function sin_tildes(t text) returns text language sql immutable set search_path = public, pg_temp as $$
  select lower(translate(normalize(t, NFC), 'áéíóúüÁÉÍÓÚÜ', 'aeiouuaeiouu'));
$$;

create or replace function guardar_alumna(p_alumna uuid, p_nombre text, p_telefono text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g'); a uuid := p_alumna;
begin
  if length(n) not between 1 and 80 then raise exception 'Escribí el nombre, con 80 letras como máximo.'; end if;
  if p_telefono is not null and p_telefono !~ '^\+[0-9]{8,15}$' then
    raise exception 'Revisá el teléfono: tiene que incluir la característica.';
  end if;
  if exists (select from alumnas where estudio_id = e and activa and sin_tildes(nombre) = sin_tildes(n) and id is distinct from a)
    -- Si ya convivían dos parecidas, se les puede cambiar el teléfono.
    and not exists (select from alumnas where id = a and estudio_id = e and sin_tildes(nombre) = sin_tildes(n)) then
    raise exception 'Ya hay una alumna con ese nombre. Si es otra persona, agregale el apellido o una inicial.';
  end if;
  if a is null then
    insert into alumnas (estudio_id, nombre) values (e, n) returning id into a;
  else
    update alumnas set nombre = n where id = a and estudio_id = e and activa;
    if not found then raise exception 'No encontramos a esa alumna.'; end if;
  end if;
  if p_telefono is null then
    delete from contactos where alumna_id = a and estudio_id = e;
  else
    insert into contactos (alumna_id, estudio_id, telefono) values (a, e, p_telefono)
    on conflict (alumna_id) do update set telefono = excluded.telefono;
  end if;
  return a;
end $$;

create or replace function agregar_profe(p_usuario text, p_nombre text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g'); m uuid;
begin
  if length(n) not between 1 and 80 then raise exception 'Escribí el nombre, con 80 letras como máximo.'; end if;
  if exists (select from miembros where estudio_id = e and activo and sin_tildes(nombre) = sin_tildes(n)) then
    raise exception 'Ya hay una profe con ese nombre. Agregale el apellido o una inicial.';
  end if;
  insert into miembros (estudio_id, usuario_id, rol, nombre, clave_provisoria) values (e, p_usuario, 'profe', n, true) returning id into m;
  return m;
end $$;

-- Al cancelar, quien venía a recuperar pierde el lugar: queda anotado para poder avisarle.
create or replace function salida_de_recuperacion() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (select from alumnas where id = old.alumna_id) then
    perform anotar(old.clase_id, old.alumna_id, case when old.tipo = 'plan' then 'Reserva quitada'
      when exists (select from clases where id = old.clase_id and cancelada is not null) then 'Recuperación suelta por cancelar la clase' else 'Recuperación quitada' end);
  end if;
  return null;
end $$;

-- Ahora dice por quién no se puede y dónde está.
create or replace function reabrir_clase(p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases; usada record;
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
  update clases set cancelada = null where id = c.id;
  -- Si se vuelve a cancelar, no hay que avisarles a las de esta vez.
  update cambios set que = 'Recuperación quitada' where clase_id = c.id and que = 'Recuperación suelta por cancelar la clase';
  -- Quien había avisado tarde a su recuperación la vuelve a perder: la clase al final se da.
  update recuperaciones r set usada_en = l.id from lugares l
  where l.clase_id = c.id and l.tipo = 'recupera' and l.a_tiempo = false and r.id = l.recuperacion_id and r.usada_en is null;
  perform completar(e);
end $$;

create or replace function agregar_foto(p_imagen bytea) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if p_imagen is null or substr(p_imagen, 1, 3) <> '\xffd8ff'::bytea then raise exception 'La foto tiene que ser una imagen.'; end if;
  if octet_length(p_imagen) > 700 * 1024 then raise exception 'La foto pesa demasiado. Probá con otra.'; end if;
  -- Con mala señal se repite el envío sin saber que el primero llegó.
  if exists (select from fotos where estudio_id = e and imagen = p_imagen) then raise exception 'Esa foto ya está en tu página.' using errcode = 'HC001'; end if;
  if (select count(*) from fotos where estudio_id = e) >= 6 then raise exception 'Podés tener hasta 6 fotos. Quitá una para subir otra.'; end if;
  insert into paginas (estudio_id) values (e) on conflict do nothing;
  insert into fotos (estudio_id, imagen) values (e, p_imagen);
end $$;

create or replace function guardar_pregunta(p_id uuid, p_pregunta text, p_respuesta text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); p text := btrim(p_pregunta); r text := btrim(p_respuesta);
begin
  if p is null or length(p) not between 1 and 120 then raise exception 'Escribí la pregunta, de hasta 120 letras.'; end if;
  if r is null or length(r) not between 1 and 600 then raise exception 'Escribí la respuesta, de hasta 600 letras.'; end if;
  if p_id is null then
    if exists (select from preguntas where estudio_id = e and pregunta = p and respuesta = r) then raise exception 'Esa pregunta ya está en tu página.' using errcode = 'HC001'; end if;
    if (select count(*) from preguntas where estudio_id = e) >= 12 then raise exception 'Podés tener hasta 12 preguntas.'; end if;
    insert into paginas (estudio_id) values (e) on conflict do nothing;
    insert into preguntas (estudio_id, pregunta, respuesta) values (e, p, r);
  else
    update preguntas set pregunta = p, respuesta = r where id = p_id and estudio_id = e;
    if not found then raise exception 'Esa pregunta ya no está.' using errcode = 'HC001'; end if;
  end if;
end $$;

-- También frena la página pública y la clase de prueba.
create or replace function sin_cambios(p_que text, p_id uuid, p_antes text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); ahora text;
begin
  select case p_que
    when 'reglas' then (select concat_ws('|', horas_aviso, dias_recuperar, max_por_mes) from estudios where id = e)
    when 'pausa' then coalesce((select cobra_pausa from cobros where estudio_id = e), true)::text
    when 'ven' then coalesce((select concat_ws('|', alumna_ve::text, coalesce(alias, '')) from cobros where estudio_id = e), 'true|')
    when 'plan' then (select concat_ws('|', nombre, coalesce(descripcion, ''), coalesce(veces::text, ''), coalesce(clases::text, ''), precio)
      from planes where id = p_id and estudio_id = e)
    when 'pagina' then coalesce((select concat_ws('|', publicada::text, coalesce(descripcion, ''), coalesce(direccion, ''), coalesce(whatsapp, ''), color, con_precios::text)
      from paginas where estudio_id = e), 'false||||#2b4c8c|false')
    when 'prueba' then coalesce((select concat_ws('|', prueba::text, coalesce(prueba_detalle, '')) from paginas where estudio_id = e), 'false|') end into ahora;
  if p_antes is not null and ahora <> p_antes then
    raise exception 'Esto cambió en otra pantalla y no guardamos nada. Ahora ves lo último: revisalo y hacé el cambio de nuevo.' using errcode = 'HC001';
  end if;
  return true;
end $$;

revoke execute on all functions in schema public from public;
