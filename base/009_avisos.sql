-- Avisos al celular cuando se libera un lugar en una clase con alerta.
set local lock_timeout = '5s';

-- Una por dispositivo. Se va sola si la alumna pierde el acceso.
create table suscripciones (
  endpoint text primary key check (length(endpoint) <= 1000 and endpoint like 'https://%'),
  alumna_id uuid not null references cuentas_alumna on delete cascade,
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  creada timestamptz not null default now()
);
create index on suscripciones (alumna_id);
alter table suscripciones enable row level security;

-- Vacía: todavía no se avisó de este lugar.
alter table alertas add column avisada timestamptz;

create function alumna_avisos(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  -- El mismo celular puede pasar a otra alumna: queda para quien lo activó último.
  insert into suscripciones (endpoint, alumna_id, p256dh, auth) values (p_endpoint, a.id, p_p256dh, p_auth)
  on conflict (endpoint) do update set alumna_id = excluded.alumna_id, p256dh = excluded.p256dh, auth = excluded.auth, creada = now();
  delete from suscripciones where endpoint in (select endpoint from suscripciones where alumna_id = a.id order by creada desc offset 5);
end $$;

create function alumna_sin_avisos(p_endpoint text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  delete from suscripciones where endpoint = p_endpoint and alumna_id = a.id;
end $$;

-- A quién avisarle ahora, en el estudio de quien hizo el cambio. Cada lugar liberado sale una sola vez:
-- si la clase se vuelve a llenar, la alerta queda lista para la próxima.
create function avisos_pendientes() returns table (endpoint text, p256dh text, auth text, fecha date, hora text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := coalesce(mi_estudio(), (select estudio_id from cuentas_alumna where usuario_id = current_setting('app.usuario', true)));
begin
  if not exists (select from alertas where estudio_id = e) then return; end if;
  delete from alertas t using clases c where c.id = t.clase_id and t.estudio_id = e and c.inicio <= now();
  return query
  with puede as (
    select t.alumna_id, t.clase_id, t.avisada, exists (
      select from recuperaciones r where r.alumna_id = t.alumna_id and r.usada_en is null and traba(r, c) is null) as si
    from alertas t join clases c on c.id = t.clase_id where t.estudio_id = e for update of t),
  cambia as (
    update alertas t set avisada = case when p.si then now() end from puede p
    where t.alumna_id = p.alumna_id and t.clase_id = p.clase_id and p.si = (t.avisada is null)
    returning t.alumna_id, t.clase_id, t.avisada)
  select s.endpoint, s.p256dh, s.auth, dia_de(c.inicio), to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI')
  from cambia x join suscripciones s on s.alumna_id = x.alumna_id join clases c on c.id = x.clase_id
  where x.avisada is not null;
end $$;

-- El servicio de avisos dijo que ese dispositivo ya no existe.
create function suscripcion_vencida(p_endpoint text) returns void
language sql security definer set search_path = public, pg_temp as $$ delete from suscripciones where endpoint = p_endpoint $$;

-- Lo que la app puede ejecutar.
revoke execute on all functions in schema public from public;
grant execute on function alumna_avisos(text, text, text), alumna_sin_avisos(text), avisos_pendientes(), suscripcion_vencida(text) to hc_app;
