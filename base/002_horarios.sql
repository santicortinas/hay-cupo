-- Etapa 3: horarios, alumnas, pausas, cancelar una clase y cambiar la profe de una fecha.
-- La app sigue sin poder escribir en las tablas: solo ejecuta estas funciones, que controlan quién es y qué puede.
set local lock_timeout = '5s';

alter table estudios
  add column clases_hasta date,
  add column dias_recuperar smallint not null default 30 check (dias_recuperar between 1 and 365);

alter table horarios add column activo boolean not null default true;
create unique index un_horario_por_hora on horarios (estudio_id, dia, hora) where activo;

-- vuelve: primer día en que la alumna ya está de nuevo.
create table pausas (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null,
  alumna_id uuid not null,
  desde date not null,
  vuelve date not null,
  check (vuelve > desde and vuelve <= desde + 366),
  unique (estudio_id, id),
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade
);
create index on pausas (alumna_id, vuelve);
alter table pausas enable row level security;
create policy ver on pausas for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select on pausas to hc_app;

-- La pausa que le corrió el vencimiento, para poder devolver los días si la alumna vuelve antes.
alter table recuperaciones add column pausa_id uuid,
  add foreign key (estudio_id, pausa_id) references pausas (estudio_id, id) on delete set null (pausa_id);

create function hoy() returns date language sql stable set search_path = '' as
  $$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;
create function dia_de(p timestamptz) returns date language sql stable set search_path = '' as
  $$ select (p at time zone 'America/Argentina/Buenos_Aires')::date $$;

-- Piezas internas: la app no las puede ejecutar.

-- Traba la fila del estudio, así dos cambios del mismo estudio nunca se pisan.
create function exigir_duena() returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid;
begin
  if not soy_duena() then raise insufficient_privilege using message = 'Solo la dueña puede hacer esto.'; end if;
  select id into e from estudios where id = mi_estudio() for update;
  return e;
end $$;

-- Crea las clases que falten hasta clases_hasta y pone en su cama a cada fija que no esté en pausa.
create function completar(e uuid) returns void language sql set search_path = public, pg_temp as $$
  insert into clases (estudio_id, horario_id, inicio, profe_id, cupo)
  select h.estudio_id, h.id, x.inicio, h.profe_id, h.cupo
  from estudios s
  join horarios h on h.estudio_id = s.id and h.activo
  cross join lateral generate_series(hoy()::timestamp, s.clases_hasta::timestamp, interval '1 day') d
  cross join lateral (select (d + h.hora) at time zone 'America/Argentina/Buenos_Aires' as inicio) x
  where s.id = e and extract(isodow from d) = h.dia and x.inicio > now()
  on conflict do nothing;

  insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo)
  select c.estudio_id, c.id, f.alumna_id, f.cama, 'fija'
  from clases c join fijas f on f.horario_id = c.horario_id
  where c.estudio_id = e and c.inicio > now() and c.cancelada is null and f.cama <= c.cupo
    and not exists (select from pausas p where p.alumna_id = f.alumna_id
      and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve)
  on conflict do nothing;
$$;

-- Suma los días de pausa al vencimiento de lo que todavía no se usó, una sola vez por pausa.
create function congelar(e uuid) returns void language sql set search_path = public, pg_temp as $$
  update recuperaciones r set vence = r.vence + (p.vuelve - p.desde), pausa_id = p.id
  from pausas p
  where p.estudio_id = e and p.vuelve > hoy() and r.alumna_id = p.alumna_id
    and r.usada_en is null and r.vence >= p.desde and r.pausa_id is distinct from p.id;
$$;

-- Saca a la alumna de sus clases entre dos fechas. Lo que iba a recuperar vuelve a estar disponible.
-- Las faltas ya avisadas quedan como están.
create function vaciar(p_alumna uuid, p_desde date, p_vuelve date) returns void
language sql set search_path = public, pg_temp as $$
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and l.alumna_id = p_alumna and c.inicio > now()
    and dia_de(c.inicio) >= p_desde and dia_de(c.inicio) < p_vuelve;
  delete from lugares l using clases c
  where c.id = l.clase_id and l.alumna_id = p_alumna and c.inicio > now() and c.cancelada is null
    and dia_de(c.inicio) >= p_desde and dia_de(c.inicio) < p_vuelve and l.falta_avisada is null
    and not exists (select from recuperaciones r where r.lugar_id = l.id);
$$;

-- En cuántas clases su cama ya la tomó otra alumna que recupera.
create function sin_lugar(p_alumna uuid) returns integer language sql stable set search_path = public, pg_temp as $$
  select count(*)::int from fijas f join clases c on c.horario_id = f.horario_id
  where f.alumna_id = p_alumna and c.inicio > now() and c.cancelada is null
    and not exists (select from lugares l where l.clase_id = c.id and l.alumna_id = p_alumna)
    and not exists (select from pausas p where p.alumna_id = p_alumna
      and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve);
$$;

-- Lo que la app puede ejecutar. Los errores con código P0001 se le muestran tal cual a la persona.

-- La llama cualquiera del estudio al mirar la semana: mantiene cargadas las próximas ocho semanas.
create function asegurar_clases() returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := mi_estudio();
begin
  if exists (select from estudios where id = e and clases_hasta >= hoy() + 56) then return; end if;
  update estudios set clases_hasta = hoy() + 63 where id = e and (clases_hasta is null or clases_hasta < hoy() + 56);
  if found then perform completar(e); end if;
end $$;

create function guardar_alumna(p_alumna uuid, p_nombre text, p_telefono text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g'); a uuid := p_alumna;
begin
  if length(n) not between 1 and 80 then raise exception 'Escribí el nombre, con 80 letras como máximo.'; end if;
  if p_telefono is not null and p_telefono !~ '^\+[0-9]{8,15}$' then
    raise exception 'Revisá el teléfono: tiene que incluir la característica.';
  end if;
  if exists (select from alumnas where estudio_id = e and lower(nombre) = lower(n) and id is distinct from a) then
    raise exception 'Ya hay una alumna con ese nombre. Agregale el apellido o una inicial.';
  end if;
  if a is null then
    insert into alumnas (estudio_id, nombre) values (e, n) returning id into a;
  else
    update alumnas set nombre = n where id = a and estudio_id = e;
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

create function crear_horario(p_dia integer, p_hora time, p_profe uuid, p_cupo integer) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h uuid;
begin
  if p_dia is null or p_dia not between 1 and 7 or p_hora is null then raise exception 'Elegí el día y la hora.'; end if;
  if p_cupo is null or p_cupo not between 1 and 30 then raise exception 'Las camas tienen que ser entre 1 y 30.'; end if;
  if not exists (select from miembros where id = p_profe and estudio_id = e) then raise exception 'Elegí la profe.'; end if;
  if exists (select from horarios where estudio_id = e and dia = p_dia and hora = p_hora and activo) then
    raise exception 'Ya hay una clase ese día a esa hora.';
  end if;
  insert into horarios (estudio_id, dia, hora, profe_id, cupo) values (e, p_dia, p_hora, p_profe, p_cupo) returning id into h;
  perform completar(e);
  return h;
end $$;

-- Cambia la profe y las camas de acá en adelante. Respeta las fechas en que ya había una reemplazante.
create function cambiar_horario(p_horario uuid, p_profe uuid, p_cupo integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h horarios; ocupada integer;
begin
  select * into h from horarios where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  if p_cupo is null or p_cupo not between 1 and 30 then raise exception 'Las camas tienen que ser entre 1 y 30.'; end if;
  if not exists (select from miembros where id = p_profe and estudio_id = e) then raise exception 'Elegí la profe.'; end if;
  select max(cama) into ocupada from (
    select cama from fijas where horario_id = h.id
    union all
    select l.cama from lugares l join clases c on c.id = l.clase_id
    where c.horario_id = h.id and c.inicio > now() and c.cancelada is null and l.falta_avisada is null) x;
  if ocupada > p_cupo then raise exception 'La cama % está ocupada. Liberala antes de sacar camas.', ocupada; end if;
  update horarios set profe_id = p_profe, cupo = p_cupo where id = h.id;
  update clases set cupo = p_cupo, profe_id = case when profe_id = h.profe_id then p_profe else profe_id end
  where horario_id = h.id and inicio > now();
end $$;

create function terminar_horario(p_horario uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  update horarios set activo = false where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  delete from fijas where horario_id = p_horario;
  update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
  where r.usada_en = l.id and c.horario_id = p_horario and c.inicio > now();
  perform congelar(e);
  delete from clases c where c.horario_id = p_horario and c.inicio > now()
    and not exists (select from recuperaciones r join lugares l on l.id = r.lugar_id where l.clase_id = c.id);
  -- Estas tienen faltas que dieron una recuperación: quedan, para no perder de dónde salió.
  delete from lugares l using clases c where c.id = l.clase_id and c.horario_id = p_horario and c.inicio > now()
    and not exists (select from recuperaciones r where r.lugar_id = l.id);
  update clases set cancelada = 'Horario dado de baja'
  where horario_id = p_horario and inicio > now() and cancelada is null;
end $$;

create function poner_fija(p_horario uuid, p_cama integer, p_alumna uuid) returns integer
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
  perform completar(e);
  return sin_lugar(p_alumna);
end $$;

create function sacar_fija(p_horario uuid, p_alumna uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  delete from fijas where horario_id = p_horario and alumna_id = p_alumna and estudio_id = e;
  if not found then raise exception 'Esa alumna ya no tiene cama en este horario.'; end if;
  delete from lugares l using clases c
  where c.id = l.clase_id and c.horario_id = p_horario and l.alumna_id = p_alumna and l.tipo = 'fija'
    and c.inicio > now() and l.falta_avisada is null
    and not exists (select from recuperaciones r where r.lugar_id = l.id);
end $$;

-- Si cancela el estudio, cada fija gana una recuperación y quien recuperaba no pierde la suya.
create function cancelar_clase(p_clase uuid, p_motivo text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases; m text := btrim(coalesce(p_motivo, '')); limite date; n integer;
begin
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  select * into c from clases where id = p_clase and estudio_id = e;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  if c.cancelada is not null then raise exception 'Esa clase ya estaba cancelada.'; end if;
  if c.inicio <= now() then raise exception 'Esa clase ya empezó.'; end if;
  select dia_de(c.inicio) + dias_recuperar into limite from estudios where id = e;
  update clases set cancelada = m where id = c.id;
  -- Se compara sin los días de una pausa en curso: congelar, más abajo, los vuelve a sumar una sola vez.
  update recuperaciones r set usada_en = null, pausa_id = null, vence = greatest(limite,
    r.vence - coalesce((select p.vuelve - p.desde from pausas p where p.id = r.pausa_id and p.vuelve > hoy()), 0))
  from lugares l where r.usada_en = l.id and l.clase_id = c.id;
  delete from lugares where clase_id = c.id and tipo = 'recupera' and falta_avisada is null;
  insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence)
  select e, alumna_id, id, limite from lugares where clase_id = c.id and falta_avisada is null;
  get diagnostics n = row_count;
  perform congelar(e);
  return n;
end $$;

create function reabrir_clase(p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases;
begin
  select k.* into c from clases k join horarios h on h.id = k.horario_id
  where k.id = p_clase and k.estudio_id = e and k.cancelada is not null and h.activo;
  if not found then raise exception 'Esa clase no se puede volver a abrir.'; end if;
  if c.inicio <= now() then raise exception 'Esa clase ya pasó.'; end if;
  if exists (select from recuperaciones r join lugares l on l.id = r.lugar_id
             where l.clase_id = c.id and l.falta_avisada is null and r.usada_en is not null) then
    raise exception 'No se puede volver a abrir: una alumna ya usó la recuperación de esta clase.';
  end if;
  delete from recuperaciones r using lugares l where l.id = r.lugar_id and l.clase_id = c.id and l.falta_avisada is null;
  -- Se arma de nuevo con las fijas de hoy, por si algo cambió mientras estaba cancelada.
  delete from lugares where clase_id = c.id and falta_avisada is null;
  update clases set cancelada = null where id = c.id;
  perform completar(e);
end $$;

create function cambiar_profe(p_clase uuid, p_profe uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if not exists (select from miembros where id = p_profe and estudio_id = e) then raise exception 'Elegí la profe.'; end if;
  update clases set profe_id = p_profe where id = p_clase and estudio_id = e and cancelada is null and inicio > now();
  if not found then raise exception 'Esa clase ya empezó o está cancelada.'; end if;
end $$;

create function pausar_alumna(p_alumna uuid, p_desde date, p_vuelve date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if not exists (select from alumnas where id = p_alumna and estudio_id = e) then raise exception 'No encontramos a esa alumna.'; end if;
  if p_desde is null or p_vuelve is null then raise exception 'Elegí desde cuándo para y qué día vuelve.'; end if;
  if p_desde < hoy() then raise exception 'La pausa puede empezar hoy o más adelante.'; end if;
  if p_vuelve <= p_desde then raise exception 'El día que vuelve tiene que ser posterior al día en que para.'; end if;
  if p_vuelve > p_desde + 366 then raise exception 'La pausa puede durar un año como máximo.'; end if;
  if exists (select from pausas where alumna_id = p_alumna and vuelve > hoy()) then raise exception 'Esa alumna ya tiene una pausa.'; end if;
  insert into pausas (estudio_id, alumna_id, desde, vuelve) values (e, p_alumna, p_desde, p_vuelve);
  perform vaciar(p_alumna, p_desde, p_vuelve);
  perform congelar(e);
end $$;

-- Mueve la vuelta de la pausa actual. Si queda antes de empezar, la pausa se borra.
create function cambiar_vuelta(p_alumna uuid, p_vuelve date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); p pausas; v date;
begin
  select * into p from pausas where alumna_id = p_alumna and estudio_id = e and vuelve > hoy();
  if not found then raise exception 'Esa alumna no está en pausa.'; end if;
  if p_vuelve is null or p_vuelve < hoy() then raise exception 'Puede volver hoy o más adelante.'; end if;
  if p_vuelve > p.desde + 366 then raise exception 'La pausa puede durar un año como máximo.'; end if;
  v := greatest(p_vuelve, p.desde);
  update recuperaciones set vence = vence + (v - p.vuelve) where pausa_id = p.id;
  if v = p.desde then
    delete from pausas where id = p.id;
  else
    update pausas set vuelve = v where id = p.id;
    perform vaciar(p_alumna, p.desde, v);
    perform congelar(e);
  end if;
  perform completar(e);
  return sin_lugar(p_alumna);
end $$;

-- PostgreSQL deja ejecutar toda función nueva a cualquiera: se cierra todo y se abre una por una.
revoke execute on all functions in schema public from public;
grant execute on function mi_id(), mi_estudio(), soy_duena(), hoy(), dia_de(timestamptz), asegurar_clases(),
  guardar_alumna(uuid, text, text), crear_horario(integer, time, uuid, integer), cambiar_horario(uuid, uuid, integer),
  terminar_horario(uuid), poner_fija(uuid, integer, uuid), sacar_fija(uuid, uuid), cancelar_clase(uuid, text),
  reabrir_clase(uuid), cambiar_profe(uuid, uuid), pausar_alumna(uuid, date, date), cambiar_vuelta(uuid, date) to hc_app;
