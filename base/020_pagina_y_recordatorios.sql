-- Página pública: clase de prueba, fotos del estudio y preguntas frecuentes. Y el recordatorio del día antes.
set local lock_timeout = '5s';

-- La clase de prueba se pide por WhatsApp: la página no guarda datos de quien la visita.
alter table paginas add column prueba boolean not null default false,
  add column prueba_detalle text check (length(prueba_detalle) <= 160);

create table fotos (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null references estudios (id) on delete cascade,
  imagen bytea not null check (octet_length(imagen) <= 700 * 1024),
  -- La primera es la portada.
  orden timestamptz not null default clock_timestamp()
);
create index on fotos (estudio_id, orden);
create table preguntas (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null references estudios (id) on delete cascade,
  pregunta text not null check (length(pregunta) between 1 and 120),
  respuesta text not null check (length(respuesta) between 1 and 600),
  creada timestamptz not null default clock_timestamp()
);
create index on preguntas (estudio_id, creada);
alter table fotos enable row level security;
alter table preguntas enable row level security;
create policy ver on fotos for select to hc_app using ((select soy_duena()) and estudio_id = (select mi_estudio()));
create policy ver on preguntas for select to hc_app using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select (id, estudio_id, orden) on fotos to hc_app;
grant select on preguntas to hc_app;

create function guardar_prueba(p_ofrece boolean, p_detalle text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if length(p_detalle) > 160 then raise exception 'El detalle puede tener 160 letras como máximo.'; end if;
  insert into paginas (estudio_id, prueba, prueba_detalle) values (e, coalesce(p_ofrece, false), p_detalle)
  on conflict (estudio_id) do update set prueba = excluded.prueba, prueba_detalle = excluded.prueba_detalle;
end $$;

-- El navegador ya la mandó achicada, en JPG y sin el lugar donde se sacó.
create function agregar_foto(p_imagen bytea) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if p_imagen is null or substr(p_imagen, 1, 3) <> '\xffd8ff'::bytea then raise exception 'La foto tiene que ser una imagen.'; end if;
  if octet_length(p_imagen) > 700 * 1024 then raise exception 'La foto pesa demasiado. Probá con otra.'; end if;
  if (select count(*) from fotos where estudio_id = e) >= 6 then raise exception 'Podés tener hasta 6 fotos. Quitá una para subir otra.'; end if;
  insert into paginas (estudio_id) values (e) on conflict do nothing;
  insert into fotos (estudio_id, imagen) values (e, p_imagen);
end $$;
create function quitar_foto(p_foto uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  delete from fotos where id = p_foto and estudio_id = e;
  if not found then raise exception 'Esa foto ya no está.' using errcode = 'HC001'; end if;
end $$;
create function foto_de_portada(p_foto uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  update fotos set orden = (select min(orden) from fotos where estudio_id = e) - interval '1 second' where id = p_foto and estudio_id = e;
  if not found then raise exception 'Esa foto ya no está.' using errcode = 'HC001'; end if;
end $$;

create function guardar_pregunta(p_id uuid, p_pregunta text, p_respuesta text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); p text := btrim(p_pregunta); r text := btrim(p_respuesta);
begin
  if p is null or length(p) not between 1 and 120 then raise exception 'Escribí la pregunta, de hasta 120 letras.'; end if;
  if r is null or length(r) not between 1 and 600 then raise exception 'Escribí la respuesta, de hasta 600 letras.'; end if;
  if p_id is null then
    if (select count(*) from preguntas where estudio_id = e) >= 12 then raise exception 'Podés tener hasta 12 preguntas.'; end if;
    insert into paginas (estudio_id) values (e) on conflict do nothing;
    insert into preguntas (estudio_id, pregunta, respuesta) values (e, p, r);
  else
    update preguntas set pregunta = p, respuesta = r where id = p_id and estudio_id = e;
    if not found then raise exception 'Esa pregunta ya no está.' using errcode = 'HC001'; end if;
  end if;
end $$;
create function quitar_pregunta(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  delete from preguntas where id = p_id and estudio_id = e;
  if not found then raise exception 'Esa pregunta ya no está.' using errcode = 'HC001'; end if;
end $$;

create or replace function pagina_publica(p_slug text) returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'nombre', e.nombre, 'publicada', p.publicada, 'descripcion', p.descripcion, 'direccion', p.direccion,
    'whatsapp', p.whatsapp, 'color', p.color, 'logo', p.logo_version,
    'prueba', case when p.prueba then json_build_object('detalle', p.prueba_detalle) end,
    'fotos', coalesce((select json_agg(f.id order by f.orden) from fotos f where f.estudio_id = e.id), '[]'),
    'preguntas', coalesce((select json_agg(json_build_object('pregunta', q.pregunta, 'respuesta', q.respuesta) order by q.creada)
      from preguntas q where q.estudio_id = e.id), '[]'),
    'horarios', coalesce((select json_agg(json_build_object('dia', h.dia, 'horas', h.horas) order by h.dia) from (
        select dia, json_agg(to_char(hora, 'HH24:MI') order by hora) as horas
        from horarios where estudio_id = e.id and activo group by dia) h), '[]'),
    'planes', case when p.con_precios then (select json_agg(json_build_object('nombre', x.nombre, 'descripcion', x.descripcion, 'precio', x.precio) order by x.veces nulls last, x.clases, x.precio)
      from planes x where x.estudio_id = e.id and x.activo) end)
  from estudios e join paginas p on p.estudio_id = e.id
  where e.slug = p_slug and (p.publicada or (soy_duena() and e.id = mi_estudio()));
$$;
create function foto_publica(p_slug text, p_foto uuid) returns table (imagen bytea, publicada boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.imagen, p.publicada from fotos f join estudios e on e.id = f.estudio_id join paginas p on p.estudio_id = e.id
  where f.id = p_foto and e.slug = p_slug and (p.publicada or (soy_duena() and e.id = mi_estudio()));
$$;

-- Vacía: todavía no se le recordó esta clase.
alter table lugares add column recordada timestamptz;

-- Las clases de mañana de quienes activaron los avisos, de todos los estudios. La corre el reloj, una vez por día:
-- si se repite, no manda dos veces lo mismo.
create function recordatorios_pendientes() returns table (endpoint text, p256dh text, auth text, hora text, profe text, limite text, limite_hoy boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform asegurar(e.id) from estudios e where exists (select from suscripciones s join alumnas a on a.id = s.alumna_id where a.estudio_id = e.id);
  return query
  with tocan as (
    update lugares l set recordada = now() from clases c, alumnas a
    where c.id = l.clase_id and a.id = l.alumna_id and a.activa and c.cancelada is null and l.falta_avisada is null and l.recordada is null
      and c.inicio >= (hoy() + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'
      and c.inicio < (hoy() + 2)::timestamp at time zone 'America/Argentina/Buenos_Aires'
      and exists (select from suscripciones s where s.alumna_id = l.alumna_id)
    returning l.alumna_id, l.clase_id)
  select s.endpoint, s.p256dh, s.auth, to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'), m.nombre,
    case when x.hasta > now() then to_char(x.hasta at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI') end, dia_de(x.hasta) = hoy()
  from tocan t join suscripciones s on s.alumna_id = t.alumna_id join clases c on c.id = t.clase_id
  join miembros m on m.id = c.profe_id join estudios e on e.id = c.estudio_id
  cross join lateral (select c.inicio - make_interval(hours => e.horas_aviso) as hasta) x
  order by c.inicio;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function guardar_prueba(boolean, text), agregar_foto(bytea), quitar_foto(uuid), foto_de_portada(uuid),
  guardar_pregunta(uuid, text, text), quitar_pregunta(uuid), foto_publica(text, uuid), recordatorios_pendientes() to hc_app;
-- La demo que ya existe. En una nueva lo da demo/permisos.sql.
do $$ begin
  if exists (select from pg_roles where rolname = 'hc_demo') then
    grant execute on function guardar_prueba(boolean, text), guardar_pregunta(uuid, text, text) to hc_demo;
  end if;
end $$;
