-- Panel de la alumna: entra con un enlace personal, sin cuenta ni contraseña.
-- No lee ninguna tabla: solo estas funciones, que reciben la huella de su enlace y devuelven lo suyo.
set local lock_timeout = '5s';

-- Se guarda la huella (SHA-256), no el enlace. Uno por alumna: hacer otro anula el anterior.
create table accesos (
  alumna_id uuid primary key,
  estudio_id uuid not null,
  huella bytea not null unique check (length(huella) = 32),
  creado timestamptz not null default now(),
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade
);
alter table accesos enable row level security;
create policy ver on accesos for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select (alumna_id, estudio_id, creado) on accesos to hc_app;

-- "Avisame si se libera un lugar."
create table alertas (
  alumna_id uuid not null,
  clase_id uuid not null,
  estudio_id uuid not null,
  primary key (clase_id, alumna_id),
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade,
  foreign key (estudio_id, clase_id) references clases (estudio_id, id) on delete cascade
);
create index on alertas (alumna_id);
alter table alertas enable row level security;

create function borrada_sin_acceso() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  delete from accesos where alumna_id = new.id;
  delete from alertas where alumna_id = new.id;
  return null;
end $$;
create trigger borrada_sin_acceso after update of activa on alumnas
  for each row when (old.activa and not new.activa) execute function borrada_sin_acceso();

-- Sin miembro_id, el cambio lo hizo la propia alumna.
alter table cambios alter column miembro_id drop not null;
create or replace function anotar(p_clase uuid, p_alumna uuid, p_que text, p_avisada timestamptz default null) returns void
language sql set search_path = public, pg_temp as $$
  insert into cambios (estudio_id, clase_id, alumna_id, miembro_id, que, avisada)
  select estudio_id, id, p_alumna, mi_id(), p_que, p_avisada from clases where id = p_clase;
$$;

create function asegurar(e uuid) returns void language plpgsql set search_path = public, pg_temp as $$
begin
  if exists (select from estudios where id = e and clases_hasta >= hoy() + 56) then return; end if;
  update estudios set clases_hasta = hoy() + 63 where id = e and (clases_hasta is null or clases_hasta < hoy() + 56);
  if found then perform completar(e); end if;
end $$;
create or replace function asegurar_clases() returns void language sql security definer set search_path = public, pg_temp as
  $$ select asegurar(mi_estudio()) $$;

-- El corazón de la reserva, igual para la dueña y para la alumna. Quien la llama ya trabó el estudio.
create function reservar(r recuperaciones, c clases, p_cama integer) returns integer
language plpgsql set search_path = public, pg_temp as $$
declare k integer; nuevo uuid; motivo text := traba(r, c);
begin
  if motivo is not null then raise exception '%', motivo; end if;
  select n into k from generate_series(1, c.cupo) n
  where (p_cama is null or n = p_cama)
    and not exists (select from lugares o where o.clase_id = c.id and o.cama = n and o.falta_avisada is null)
  order by n limit 1;
  if k is null then raise exception 'Esa cama se acaba de ocupar. Elegí otra.'; end if;
  insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, recuperacion_id)
  values (c.estudio_id, c.id, r.alumna_id, k, 'recupera', r.id) returning id into nuevo;
  update recuperaciones set usada_en = nuevo where id = r.id;
  delete from alertas where clase_id = c.id and alumna_id = r.alumna_id;
  return k;
end $$;

create or replace function asignar(p_recuperacion uuid, p_clase uuid, p_cama integer) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); r recuperaciones; c clases; k integer;
begin
  select * into r from recuperaciones where id = p_recuperacion and estudio_id = e;
  if not found then raise exception 'No encontramos esa recuperación.'; end if;
  select * into c from clases where id = p_clase and estudio_id = e;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  k := reservar(r, c, p_cama);
  perform anotar(c.id, r.alumna_id, 'Recuperación asignada');
  return k;
end $$;

-- La dueña da o cambia el enlace. Con la huella vacía, lo anula.
create function dar_acceso(p_alumna uuid, p_huella bytea) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if not exists (select from alumnas where id = p_alumna and estudio_id = e and activa) then raise exception 'No encontramos a esa alumna.'; end if;
  if p_huella is null then
    delete from accesos where alumna_id = p_alumna;
  else
    insert into accesos (alumna_id, estudio_id, huella) values (p_alumna, e, p_huella)
    on conflict (alumna_id) do update set huella = excluded.huella, creado = now();
  end if;
end $$;

-- Lo que puede hacer la alumna.

create function con_enlace(p_huella bytea) returns alumnas language plpgsql stable set search_path = public, pg_temp as $$
declare a alumnas;
begin
  select x.* into a from accesos s join alumnas x on x.id = s.alumna_id where s.huella = p_huella and x.activa;
  if not found then raise insufficient_privilege using message = 'Tu enlace ya no funciona. Pedile uno nuevo a tu estudio.'; end if;
  return a;
end $$;

-- Todo lo de su pantalla. De las clases ajenas dice si hay lugar, nunca quién va.
create function alumna_panel(p_huella bytea) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := con_enlace(p_huella);
begin
  perform asegurar(a.estudio_id);
  return (select json_build_object(
    'nombre', a.nombre, 'estudio', s.nombre, 'horas', s.horas_aviso,
    'whatsapp', (select g.whatsapp from paginas g where g.estudio_id = s.id and g.publicada),
    'pausa', (select json_build_object('desde', p.desde, 'vuelve', p.vuelve) from pausas p where p.alumna_id = a.id and p.vuelve > hoy()),
    'recuperar', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.vence >= hoy() - 31 and v.vence >= hoy()), '[]'),
    'clases', coalesce((select json_agg(json_build_object(
        'lugar', l.id, 'fecha', dia_de(c.inicio), 'hora', to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', m.nombre, 'recupera', l.tipo = 'recupera', 'cancelada', c.cancelada is not null, 'falta', l.falta_avisada is not null,
        'aTiempo', now() <= c.inicio - make_interval(hours => s.horas_aviso)) order by c.inicio)
      from lugares l join clases c on c.id = l.clase_id join miembros m on m.id = c.profe_id
      where l.alumna_id = a.id and c.inicio > now() and c.inicio < now() + interval '28 days'
        and c.cancelada is distinct from 'Horario dado de baja'), '[]'),
    'opciones', coalesce((select json_agg(json_build_object(
        'clase', o.id, 'fecha', dia_de(o.inicio), 'hora', to_char(o.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', o.profe, 'libre', o.libre, 'alerta', exists (select from alertas t where t.clase_id = o.id and t.alumna_id = a.id)) order by o.inicio)
      from (
        select c.id, c.inicio, m.nombre as profe, bool_or(t.motivo is null) as libre
        from recuperaciones r join clases c on c.estudio_id = r.estudio_id and c.inicio > now() and dia_de(c.inicio) <= r.vence + 31
        join miembros m on m.id = c.profe_id
        cross join lateral (select traba(r, c) as motivo) t
        where r.alumna_id = a.id and r.usada_en is null and r.vence >= hoy() - 31
          and (t.motivo is null or t.motivo = 'No quedan camas libres en esa clase.')
        group by c.id, m.nombre) o), '[]'))
  from estudios s where s.id = a.estudio_id);
end $$;

-- Avisa ahora que no va a una clase que todavía no empezó. Mismas reglas que cargar_falta. Devuelve si la puede recuperar.
create function alumna_falta(p_huella bytea, p_lugar uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := con_enlace(p_huella); s estudios; l lugares; c clases; bien boolean;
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
  return bien;
end $$;

-- Usa la recuperación que se le vence antes de las que sirven para esa clase.
create function alumna_reservar(p_huella bytea, p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := con_enlace(p_huella); r recuperaciones; c clases;
begin
  perform from estudios where id = a.estudio_id for update;
  select * into c from clases where id = p_clase and estudio_id = a.estudio_id;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  select x.* into r from recuperaciones x where x.alumna_id = a.id and x.usada_en is null and x.vence >= hoy() - 31
  order by traba(x, c) is not null, x.vence limit 1;
  if not found then raise exception 'No tenés clases para recuperar.'; end if;
  perform reservar(r, c, null);
  perform anotar(c.id, a.id, 'Recuperación reservada');
end $$;

-- Solo en clases completas donde, si se libera un lugar, podría recuperar.
create function alumna_alerta(p_huella bytea, p_clase uuid, p_poner boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := con_enlace(p_huella);
begin
  if not p_poner then
    delete from alertas where alumna_id = a.id and clase_id = p_clase;
    return;
  end if;
  if not exists (select from recuperaciones r join clases c on c.id = p_clase and c.estudio_id = r.estudio_id
      where r.alumna_id = a.id and r.usada_en is null and traba(r, c) = 'No quedan camas libres en esa clase.') then
    raise exception 'Esa clase cambió. Mirá de nuevo los lugares.';
  end if;
  insert into alertas (alumna_id, clase_id, estudio_id) values (a.id, p_clase, a.estudio_id) on conflict do nothing;
end $$;

-- Lo que la app puede ejecutar.
revoke execute on all functions in schema public from public;
grant execute on function dar_acceso(uuid, bytea), alumna_panel(bytea), alumna_falta(bytea, uuid), alumna_reservar(bytea, uuid),
  alumna_alerta(bytea, uuid, boolean) to hc_app;
