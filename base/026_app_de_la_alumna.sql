-- La app de la alumna por secciones: agenda completa, detalle de la clase, novedades, opiniones y sus datos.
set local lock_timeout = '5s';

alter table estudios add column que_llevar text check (length(que_llevar) between 1 and 300);

-- Lo que las alumnas ven de cada profe.
create table fichas_profe (
  miembro_id uuid primary key references miembros (id) on delete cascade,
  frase text check (length(frase) between 1 and 160),
  foto bytea check (octet_length(foto) <= 200 * 1024),
  -- Cambia con cada foto: así el celular no se queda con la vieja.
  foto_version bigint
);
create table novedades (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null references estudios (id) on delete cascade,
  texto text not null check (length(texto) between 1 and 300),
  hasta date not null,
  creada timestamptz not null default clock_timestamp()
);
create index on novedades (estudio_id, creada);
-- Privadas: las lee solo la dueña.
create table opiniones (
  lugar_id uuid primary key references lugares (id) on delete cascade,
  estudio_id uuid not null references estudios (id) on delete cascade,
  puntaje smallint not null check (puntaje between 1 and 5),
  texto text check (length(texto) between 1 and 300),
  creada timestamptz not null default now()
);
create index on opiniones (estudio_id, creada);
alter table fichas_profe enable row level security;
alter table novedades enable row level security;
alter table opiniones enable row level security;
create policy ver on novedades for select to hc_app using ((select soy_duena()) and estudio_id = (select mi_estudio()));
create policy ver on opiniones for select to hc_app using ((select soy_duena()) and estudio_id = (select mi_estudio()));
-- La de cada una, y la dueña las de su estudio. La foto va por foto_profe().
create policy ver on fichas_profe for select to hc_app using (miembro_id = (select mi_id())
  or ((select soy_duena()) and miembro_id in (select id from miembros where estudio_id = (select mi_estudio()))));
grant select on novedades, opiniones to hc_app;
grant select (miembro_id, frase, foto_version) on fichas_profe to hc_app;

create function guardar_que_llevar(p_texto text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if length(p_texto) > 300 then raise exception 'Escribilo más corto: hasta 300 letras.'; end if;
  update estudios set que_llevar = nullif(btrim(p_texto), '') where id = e;
end $$;

create function agregar_novedad(p_texto text, p_hasta date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); t text := btrim(coalesce(p_texto, ''));
begin
  if length(t) not between 1 and 300 then raise exception 'Escribí la novedad, con 300 letras como máximo.'; end if;
  if p_hasta is null or p_hasta < hoy() or p_hasta > hoy() + 90 then raise exception 'Elegí hasta qué día se muestra: de hoy a 90 días.'; end if;
  delete from novedades where estudio_id = e and hasta < hoy();
  -- Con mala señal se repite el envío sin saber que el primero llegó.
  if exists (select from novedades where estudio_id = e and texto = t) then raise exception 'Esa novedad ya está publicada.' using errcode = 'HC001'; end if;
  if (select count(*) from novedades where estudio_id = e) >= 3 then raise exception 'Podés tener hasta 3 novedades. Quitá una para agregar otra.'; end if;
  insert into novedades (estudio_id, texto, hasta) values (e, t, p_hasta);
end $$;

create function quitar_novedad(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  delete from novedades where id = p_id and estudio_id = e;
  if not found then raise exception 'Esa novedad ya no está.' using errcode = 'HC001'; end if;
end $$;

-- La propia, o la dueña la de cualquiera de su estudio. Sin foto nueva queda la que había.
create function guardar_ficha_profe(p_miembro uuid, p_frase text, p_foto bytea, p_quitar boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_miembro(); f text := nullif(btrim(p_frase), '');
begin
  if not exists (select from miembros where id = p_miembro and estudio_id = e and activo and (id = mi_id() or soy_duena())) then
    raise exception 'No encontramos a esa profe.';
  end if;
  if length(f) > 160 then raise exception 'Escribí una frase más corta: hasta 160 letras.'; end if;
  if p_foto is not null and substr(p_foto, 1, 3) <> '\xffd8ff'::bytea then raise exception 'La foto tiene que ser una imagen.'; end if;
  if octet_length(p_foto) > 200 * 1024 then raise exception 'La foto pesa demasiado. Probá con otra.'; end if;
  insert into fichas_profe (miembro_id) values (p_miembro) on conflict do nothing;
  update fichas_profe set frase = f,
    foto = case when p_quitar then null else coalesce(p_foto, foto) end,
    foto_version = case when p_quitar then null when p_foto is not null then (extract(epoch from clock_timestamp()) * 1000)::bigint else foto_version end
  where miembro_id = p_miembro;
end $$;

create function foto_profe(p_miembro uuid) returns bytea language sql stable security definer set search_path = public, pg_temp as $$
  select f.foto from fichas_profe f join miembros m on m.id = f.miembro_id where m.id = p_miembro and m.estudio_id = estudio_propio();
$$;

-- Todas las clases del estudio, aunque ella no pueda reservar. Nunca dice quién va.
create function alumna_agenda() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  perform asegurar(a.estudio_id);
  return coalesce((select json_agg(json_build_object(
      'clase', c.id, 'fecha', dia_de(c.inicio), 'hora', to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
      'profe', c.profe_id, 'lugar', (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) < c.cupo,
      'va', exists (select from lugares l where l.clase_id = c.id and l.alumna_id = a.id and l.falta_avisada is null)) order by c.inicio, c.id)
    from clases c where c.estudio_id = a.estudio_id and c.inicio > now() and c.cancelada is null), '[]');
end $$;

create function alumna_estudio() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  return (select json_build_object(
    'telefono', (select t.telefono from contactos t where t.alumna_id = a.id),
    'queLlevar', e.que_llevar,
    -- Para invitar a una amiga: solo si la página está publicada y ofrece la clase de prueba.
    'invitar', (select e.slug from paginas p where p.estudio_id = e.id and p.publicada and p.prueba),
    'novedades', coalesce((select json_agg(n.texto order by n.creada desc) from novedades n where n.estudio_id = e.id and n.hasta >= hoy()), '[]'),
    'profes', (select json_agg(json_build_object('id', m.id, 'nombre', m.nombre, 'frase', f.frase, 'foto', f.foto_version) order by m.nombre)
      from miembros m left join fichas_profe f on f.miembro_id = m.id
      where m.estudio_id = e.id and (m.activo or exists (select from clases c where c.profe_id = m.id and c.inicio > now()))),
    -- La última clase a la que fue, si terminó hace menos de una semana y todavía no opinó.
    'opinar', (select case when o.lugar_id is null then json_build_object('lugar', u.id, 'fecha', dia_de(u.inicio), 'hora', to_char(u.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'), 'profe', u.nombre) end
      from (select l.id, c.inicio, m.nombre from lugares l join clases c on c.id = l.clase_id join miembros m on m.id = c.profe_id
        where l.alumna_id = a.id and l.falta_avisada is null and c.cancelada is null
          and c.inicio between now() - interval '7 days' and now() - interval '1 hour' order by c.inicio desc limit 1) u
      left join opiniones o on o.lugar_id = u.id))
  from estudios e where e.id = a.estudio_id);
end $$;

create function alumna_opinar(p_lugar uuid, p_puntaje integer, p_texto text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  if p_puntaje is null or p_puntaje not between 1 and 5 then raise exception 'Elegí cómo estuvo la clase.'; end if;
  if length(p_texto) > 300 then raise exception 'Escribilo más corto: hasta 300 letras.'; end if;
  perform from lugares l join clases c on c.id = l.clase_id where l.id = p_lugar and l.alumna_id = a.id and l.falta_avisada is null
    and c.cancelada is null and c.inicio between now() - interval '8 days' and now() - interval '1 hour';
  if not found then raise exception 'No encontramos esa clase.'; end if;
  insert into opiniones (lugar_id, estudio_id, puntaje, texto) values (p_lugar, a.estudio_id, p_puntaje, nullif(btrim(p_texto), '')) on conflict do nothing;
end $$;

create function alumna_telefono(p_telefono text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  if p_telefono is null or p_telefono !~ '^\+[0-9]{8,15}$' then raise exception 'Revisá el teléfono: tiene que incluir la característica.'; end if;
  insert into contactos (alumna_id, estudio_id, telefono) values (a.id, a.estudio_id, p_telefono)
  on conflict (alumna_id) do update set telefono = excluded.telefono;
end $$;

-- Lo que opinó se va con ella.
create or replace function borrada_sin_acceso() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  delete from accesos where alumna_id = new.id;
  delete from cuentas_alumna where alumna_id = new.id;
  delete from bajas where alumna_id = new.id;
  delete from alertas where alumna_id = new.id;
  delete from opiniones o using lugares l where l.id = o.lugar_id and l.alumna_id = new.id;
  return null;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function guardar_que_llevar(text), agregar_novedad(text, date), quitar_novedad(uuid), guardar_ficha_profe(uuid, text, bytea, boolean),
  foto_profe(uuid), alumna_agenda(), alumna_estudio(), alumna_opinar(uuid, integer, text), alumna_telefono(text) to hc_app;
-- La demo que ya existe. En una nueva lo da demo/permisos.sql.
do $$ begin
  if exists (select from pg_roles where rolname = 'hc_demo') then
    grant execute on function guardar_que_llevar(text), agregar_novedad(text, date), guardar_ficha_profe(uuid, text, bytea, boolean) to hc_demo;
  end if;
end $$;
