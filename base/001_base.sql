-- Dos usuarios limitados. En Neon, los que se crean desde la consola saltean RLS: por eso van por SQL.
-- Los crea antes scripts/migrar.mjs, con su contraseña: Neon no acepta usuarios sin una.

-- Ingreso: esquema generado por Better Auth 1.7. hc_app no puede leer nada de acá.
create schema auth;
grant usage on schema auth to hc_auth;

create table auth."user" (
  "id" text primary key,
  "name" text not null,
  "email" text not null unique,
  "emailVerified" boolean not null,
  "image" text,
  "createdAt" timestamptz not null default current_timestamp,
  "updatedAt" timestamptz not null default current_timestamp
);
create table auth."session" (
  "id" text primary key,
  "expiresAt" timestamptz not null,
  "token" text not null unique,
  "createdAt" timestamptz not null default current_timestamp,
  "updatedAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "userId" text not null references auth."user" ("id") on delete cascade
);
create table auth."account" (
  "id" text primary key,
  "accountId" text not null,
  "providerId" text not null,
  "userId" text not null references auth."user" ("id") on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz not null default current_timestamp,
  "updatedAt" timestamptz not null
);
create table auth."verification" (
  "id" text primary key,
  "identifier" text not null,
  "value" text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null default current_timestamp,
  "updatedAt" timestamptz not null default current_timestamp
);
create table auth."rateLimit" (
  "id" text primary key,
  "key" text not null unique,
  "count" integer not null,
  "lastRequest" bigint not null
);
create index on auth."session" ("userId");
create index on auth."account" ("userId");
create index on auth."verification" ("identifier");
grant select, insert, update, delete on all tables in schema auth to hc_auth;

-- Estudio. Las claves (estudio_id, id) impiden enlazar filas de dos estudios distintos.
create table estudios (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  nombre text not null check (length(nombre) between 1 and 80)
);

create table miembros (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null references estudios on delete cascade,
  usuario_id text unique references auth."user" ("id") on delete set null,
  rol text not null check (rol in ('duena', 'profe')),
  nombre text not null check (length(nombre) between 1 and 80),
  unique (estudio_id, id)
);

create table alumnas (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null references estudios on delete cascade,
  nombre text not null check (length(nombre) between 1 and 80),
  unique (estudio_id, id)
);

-- El teléfono va aparte porque RLS filtra filas, no columnas, y la profe no lo ve.
create table contactos (
  alumna_id uuid primary key,
  estudio_id uuid not null,
  telefono text not null check (telefono ~ '^\+[0-9]{8,15}$'),
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade
);

create table horarios (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null references estudios on delete cascade,
  dia smallint not null check (dia between 1 and 7),
  hora time not null,
  profe_id uuid not null,
  cupo smallint not null check (cupo between 1 and 30),
  unique (estudio_id, id),
  foreign key (estudio_id, profe_id) references miembros (estudio_id, id)
);

create table fijas (
  estudio_id uuid not null,
  horario_id uuid not null,
  alumna_id uuid not null,
  cama smallint not null check (cama >= 1),
  primary key (horario_id, alumna_id),
  unique (horario_id, cama),
  foreign key (estudio_id, horario_id) references horarios (estudio_id, id) on delete cascade,
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade
);

create table clases (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null,
  horario_id uuid not null,
  inicio timestamptz not null,
  profe_id uuid not null,
  cupo smallint not null check (cupo between 1 and 30),
  cancelada text,
  unique (estudio_id, id),
  unique (horario_id, inicio),
  foreign key (estudio_id, horario_id) references horarios (estudio_id, id),
  foreign key (estudio_id, profe_id) references miembros (estudio_id, id)
);
create index on clases (estudio_id, inicio);

create table lugares (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null,
  clase_id uuid not null,
  alumna_id uuid not null,
  cama smallint not null check (cama >= 1),
  tipo text not null check (tipo in ('fija', 'recupera')),
  falta_avisada timestamptz,
  unique (estudio_id, id),
  unique (clase_id, alumna_id),
  foreign key (estudio_id, clase_id) references clases (estudio_id, id) on delete cascade,
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade
);
-- Garantía contra la doble reserva: una sola ocupante por cama y clase.
create unique index una_por_cama on lugares (clase_id, cama) where falta_avisada is null;
create index on lugares (alumna_id);

-- lugar_id vacío: la dueña la dio a mano. usada_en vacío: todavía está disponible.
create table recuperaciones (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null,
  alumna_id uuid not null,
  lugar_id uuid unique,
  usada_en uuid unique,
  vence date not null,
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade,
  foreign key (estudio_id, lugar_id) references lugares (estudio_id, id),
  foreign key (estudio_id, usada_en) references lugares (estudio_id, id)
);
create index on recuperaciones (estudio_id, vence) where usada_en is null;

create table cuotas (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null,
  alumna_id uuid not null,
  mes date not null check (extract(day from mes) = 1),
  monto integer not null check (monto > 0),
  vence date not null,
  unique (estudio_id, id),
  unique (alumna_id, mes),
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade
);
create index on cuotas (estudio_id, mes);

create table pagos (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null,
  cuota_id uuid not null,
  monto integer not null check (monto > 0),
  fecha date not null,
  medio text not null check (medio in ('efectivo', 'transferencia', 'tarjeta')),
  foreign key (estudio_id, cuota_id) references cuotas (estudio_id, id) on delete cascade
);
create index on pagos (cuota_id);

-- Quién consulta: lib/base.ts lo informa en cada transacción. Sin ese dato no se ve ninguna fila.
create function mi_id() returns uuid language sql stable security definer set search_path = '' as
  $$ select id from public.miembros where usuario_id = current_setting('app.usuario', true) $$;
create function mi_estudio() returns uuid language sql stable security definer set search_path = '' as
  $$ select estudio_id from public.miembros where usuario_id = current_setting('app.usuario', true) $$;
create function soy_duena() returns boolean language sql stable security definer set search_path = '' as
  $$ select coalesce((select rol = 'duena' from public.miembros where usuario_id = current_setting('app.usuario', true)), false) $$;

alter table estudios enable row level security;
alter table miembros enable row level security;
alter table alumnas enable row level security;
alter table contactos enable row level security;
alter table horarios enable row level security;
alter table fijas enable row level security;
alter table clases enable row level security;
alter table lugares enable row level security;
alter table recuperaciones enable row level security;
alter table cuotas enable row level security;
alter table pagos enable row level security;

create policy ver on estudios for select to hc_app
  using (id = (select mi_estudio()));
create policy ver on miembros for select to hc_app
  using (estudio_id = (select mi_estudio()) and ((select soy_duena()) or id = (select mi_id())));

-- La profe ve sus clases, y desde ahí sus alumnas: cada "exists" ya pasa por las reglas de esa tabla.
create policy ver on horarios for select to hc_app
  using (estudio_id = (select mi_estudio()) and ((select soy_duena()) or profe_id = (select mi_id())));
create policy ver on clases for select to hc_app
  using (estudio_id = (select mi_estudio()) and ((select soy_duena()) or profe_id = (select mi_id())));
create policy ver on fijas for select to hc_app
  using (estudio_id = (select mi_estudio()) and ((select soy_duena()) or exists (select from horarios h where h.id = horario_id)));
create policy ver on lugares for select to hc_app
  using (estudio_id = (select mi_estudio()) and ((select soy_duena()) or exists (select from clases c where c.id = clase_id)));
create policy ver on alumnas for select to hc_app
  using (estudio_id = (select mi_estudio()) and ((select soy_duena())
    or exists (select from lugares l where l.alumna_id = alumnas.id)
    or exists (select from fijas f where f.alumna_id = alumnas.id)));

-- Solo la dueña.
create policy ver on contactos for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));
create policy ver on recuperaciones for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));
create policy ver on cuotas for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));
create policy ver on pagos for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));

-- Por ahora la app solo lee. Cada etapa suma el permiso de escritura que necesite.
grant select on estudios, miembros, alumnas, contactos, horarios, fijas, clases, lugares,
  recuperaciones, cuotas, pagos to hc_app;
