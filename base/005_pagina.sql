-- Etapa 6: la página pública de cada estudio.
set local lock_timeout = '5s';

create table paginas (
  estudio_id uuid primary key references estudios (id) on delete cascade,
  publicada boolean not null default false,
  descripcion text check (length(descripcion) <= 400),
  direccion text check (length(direccion) <= 120),
  whatsapp text check (whatsapp ~ '^\+[0-9]{8,15}$'),
  color text not null default '#2b4c8c' check (color ~ '^#[0-9a-f]{6}$'),
  con_precios boolean not null default false,
  logo bytea check (octet_length(logo) <= 200 * 1024),
  logo_tipo text check (logo_tipo in ('image/png', 'image/jpeg', 'image/webp')),
  -- Cambia con cada logo: así el navegador puede guardar cada uno sin quedarse con el viejo.
  logo_version bigint,
  check ((logo is null) = (logo_tipo is null) and (logo is null) = (logo_version is null)),
  check (not publicada or whatsapp is not null)
);
alter table paginas enable row level security;
create policy ver on paginas for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select on paginas to hc_app;

-- Lo único que se puede leer sin ingresar. Sale campo por campo: nada de alumnas, profes ni camas.
-- La dueña ve la suya antes de publicarla.
create function pagina_publica(p_slug text) returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'nombre', e.nombre, 'publicada', p.publicada, 'descripcion', p.descripcion, 'direccion', p.direccion,
    'whatsapp', p.whatsapp, 'color', p.color, 'logo', p.logo_version,
    'horarios', coalesce((select json_agg(json_build_object('dia', h.dia, 'horas', h.horas) order by h.dia) from (
        select dia, json_agg(to_char(hora, 'HH24:MI') order by hora) as horas
        from horarios where estudio_id = e.id and activo group by dia) h), '[]'),
    'precios', case when p.con_precios then (select json_build_array(c.una, c.dos, c.tres) from cobros c where c.estudio_id = e.id) end)
  from estudios e join paginas p on p.estudio_id = e.id
  where e.slug = p_slug and (p.publicada or (soy_duena() and e.id = mi_estudio()));
$$;

-- Con una versión que no es la actual no devuelve nada: así no se lee el logo entero por cada pedido inventado.
create function logo_publico(p_slug text, p_version bigint) returns table (logo bytea, tipo text, publicada boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.logo, p.logo_tipo, p.publicada from estudios e join paginas p on p.estudio_id = e.id
  where e.slug = p_slug and p.logo_version = p_version and (p.publicada or (soy_duena() and e.id = mi_estudio()));
$$;

create function guardar_pagina(p_publicada boolean, p_descripcion text, p_direccion text, p_whatsapp text, p_color text, p_con_precios boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if length(p_descripcion) > 400 then raise exception 'La descripción puede tener 400 letras como máximo.'; end if;
  if length(p_direccion) > 120 then raise exception 'La dirección puede tener 120 letras como máximo.'; end if;
  if p_whatsapp !~ '^\+[0-9]{8,15}$' then raise exception 'Revisá el WhatsApp: tiene que incluir la característica.'; end if;
  if p_color is null or p_color !~ '^#[0-9a-f]{6}$' then raise exception 'Elegí un color.'; end if;
  if p_publicada and p_whatsapp is null then raise exception 'Para publicarla, cargá el WhatsApp del estudio.'; end if;
  insert into paginas (estudio_id, publicada, descripcion, direccion, whatsapp, color, con_precios)
  values (e, coalesce(p_publicada, false), p_descripcion, p_direccion, p_whatsapp, p_color, coalesce(p_con_precios, false))
  on conflict (estudio_id) do update set publicada = excluded.publicada, descripcion = excluded.descripcion,
    direccion = excluded.direccion, whatsapp = excluded.whatsapp, color = excluded.color, con_precios = excluded.con_precios;
end $$;

-- El tipo se decide por el contenido y no por lo que diga el archivo. SVG no: puede llevar código adentro.
-- Vacío: quita el logo.
create function guardar_logo(p_logo bytea) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); t text;
begin
  if octet_length(p_logo) > 200 * 1024 then raise exception 'El logo pesa más de 200 KB. Elegí uno más liviano.'; end if;
  t := case
    when substr(p_logo, 1, 8) = '\x89504e470d0a1a0a'::bytea then 'image/png'
    when substr(p_logo, 1, 3) = '\xffd8ff'::bytea then 'image/jpeg'
    when substr(p_logo, 1, 4) = 'RIFF'::bytea and substr(p_logo, 9, 4) = 'WEBP'::bytea then 'image/webp'
  end;
  if p_logo is not null and t is null then raise exception 'El logo tiene que ser una imagen PNG, JPG o WebP.'; end if;
  insert into paginas (estudio_id, logo, logo_tipo, logo_version)
  values (e, p_logo, t, case when t is not null then (extract(epoch from clock_timestamp()) * 1000)::bigint end)
  on conflict (estudio_id) do update set logo = excluded.logo, logo_tipo = excluded.logo_tipo, logo_version = excluded.logo_version;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function pagina_publica(text), logo_publico(text, bigint),
  guardar_pagina(boolean, text, text, text, text, boolean), guardar_logo(bytea) to hc_app;
