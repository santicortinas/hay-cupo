-- La campanita: avisos para la dueña, las profes y las alumnas, dentro de la app y en el celular.
set local lock_timeout = '5s';

-- Un dispositivo es de una alumna o de alguien del panel.
alter table suscripciones alter column alumna_id drop not null,
  add column miembro_id uuid references miembros (id) on delete cascade,
  add constraint de_una_persona check (num_nonnulls(alumna_id, miembro_id) = 1);
create index on suscripciones (miembro_id);

-- Uno por clase o por horario. Los de un mismo cambio comparten "creado" y se muestran juntos.
create table avisos (
  id bigint generated always as identity primary key,
  estudio_id uuid not null references estudios on delete cascade,
  alumna_id uuid references cuentas_alumna on delete cascade,
  miembro_id uuid references miembros (id) on delete cascade,
  tipo text not null check (tipo in ('cancelada', 'reabierta', 'asignada', 'sacada', 'falta', 'falta_tarde', 'horario_nuevo', 'horario_sacado', 'horario_baja', 'horario_cambio')),
  clase_id uuid references clases (id) on delete cascade,
  horario_id uuid references horarios (id) on delete cascade,
  -- Cómo era el horario en ese momento.
  dia integer,
  hora time,
  -- La alumna que falta.
  sobre uuid references alumnas (id) on delete cascade,
  creado timestamptz not null default now(),
  visto timestamptz,
  mandado timestamptz,
  check (num_nonnulls(alumna_id, miembro_id) = 1)
);
create index on avisos (alumna_id);
create index on avisos (miembro_id);
create index on avisos (clase_id);
create index on avisos (horario_id);
create index on avisos (sobre);
create index on avisos (estudio_id) where mandado is null;
alter table avisos enable row level security;

-- Nadie recibe aviso de lo que hizo ella misma.
create function clase_avisa() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if mi_id() is null then return null; end if; -- La carga de datos inventados no avisa.
  if new.cancelada is not null and old.cancelada is null then
    -- Las de un horario dado de baja salen juntas, en horario_avisa.
    if new.cancelada = 'Horario dado de baja' then return null; end if;
    insert into avisos (estudio_id, miembro_id, tipo, clase_id)
    select new.estudio_id, new.profe_id, 'cancelada', new.id where new.profe_id is distinct from mi_id();
    insert into avisos (estudio_id, alumna_id, tipo, clase_id)
    select new.estudio_id, l.alumna_id, 'cancelada', new.id from lugares l join cuentas_alumna x on x.alumna_id = l.alumna_id
    where l.clase_id = new.id and l.falta_avisada is null;
  elsif new.cancelada is null and old.cancelada is not null then
    insert into avisos (estudio_id, alumna_id, miembro_id, tipo, clase_id)
    select distinct new.estudio_id, v.alumna_id, v.miembro_id, 'reabierta', new.id from avisos v where v.clase_id = new.id and v.tipo = 'cancelada';
  elsif new.cancelada is null and new.profe_id <> old.profe_id
    -- Si cambió el horario entero, ya se avisó una sola vez.
    and not exists (select from avisos v where v.horario_id = new.horario_id and v.creado = now()) then
    insert into avisos (estudio_id, miembro_id, tipo, clase_id)
    select new.estudio_id, x.m, x.t, new.id from (values (new.profe_id, 'asignada'), (old.profe_id, 'sacada')) x (m, t) where x.m is distinct from mi_id();
  end if;
  return null;
end $$;
create trigger clase_avisa after update of cancelada, profe_id on clases for each row
  when (new.inicio > now() and (new.cancelada is distinct from old.cancelada or new.profe_id <> old.profe_id)) execute function clase_avisa();

create function horario_avisa() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if mi_id() is null then return null; end if; -- La carga de datos inventados no avisa.
  if tg_op = 'INSERT' then
    insert into avisos (estudio_id, miembro_id, tipo, horario_id, dia, hora)
    select new.estudio_id, new.profe_id, 'horario_nuevo', new.id, new.dia, new.hora where new.profe_id is distinct from mi_id();
  elsif old.activo and not new.activo then
    insert into avisos (estudio_id, miembro_id, tipo, horario_id, dia, hora)
    select new.estudio_id, new.profe_id, 'horario_baja', new.id, new.dia, new.hora where new.profe_id is distinct from mi_id();
    insert into avisos (estudio_id, alumna_id, tipo, horario_id, dia, hora)
    select new.estudio_id, x.alumna_id, 'horario_baja', new.id, new.dia, new.hora from cuentas_alumna x
    where exists (select from fijas f where f.horario_id = new.id and f.alumna_id = x.alumna_id)
      or exists (select from lugares l join clases c on c.id = l.clase_id
        where c.horario_id = new.id and c.inicio > now() and c.cancelada is null and l.alumna_id = x.alumna_id and l.falta_avisada is null);
  elsif new.activo and new.profe_id <> old.profe_id then
    insert into avisos (estudio_id, miembro_id, tipo, horario_id, dia, hora)
    select new.estudio_id, x.m, x.t, new.id, x.d, x.h
    from (values (new.profe_id, 'horario_nuevo', new.dia, new.hora), (old.profe_id, 'horario_sacado', old.dia, old.hora)) x (m, t, d, h) where x.m is distinct from mi_id();
  elsif new.activo and (new.dia <> old.dia or new.hora <> old.hora) then
    insert into avisos (estudio_id, miembro_id, tipo, horario_id, dia, hora)
    select new.estudio_id, new.profe_id, 'horario_cambio', new.id, old.dia, old.hora where new.profe_id is distinct from mi_id();
  end if;
  return null;
end $$;
create trigger horario_avisa after insert or update of activo, profe_id, dia, hora on horarios for each row execute function horario_avisa();

-- A la profe, las faltas de sus clases de hoy. A la dueña, las que llegan pasado el límite.
create function falta_avisa() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare c clases;
begin
  if new.falta_avisada is null then
    delete from avisos where clase_id = new.clase_id and sobre = new.alumna_id;
    return null;
  end if;
  select * into c from clases where id = new.clase_id and inicio > now() and cancelada is null;
  if not found then return null; end if;
  insert into avisos (estudio_id, miembro_id, tipo, clase_id, sobre)
  select c.estudio_id, c.profe_id, 'falta', c.id, new.alumna_id where dia_de(c.inicio) = hoy() and c.profe_id is distinct from mi_id();
  if new.a_tiempo is false then
    insert into avisos (estudio_id, miembro_id, tipo, clase_id, sobre)
    select c.estudio_id, m.id, 'falta_tarde', c.id, new.alumna_id from miembros m
    where m.estudio_id = c.estudio_id and m.rol = 'duena' and m.activo and m.id is distinct from mi_id()
      and not (m.id = c.profe_id and dia_de(c.inicio) = hoy());
  end if;
  return null;
end $$;
create trigger falta_avisa after update of falta_avisada on lugares for each row
  when ((new.falta_avisada is null) <> (old.falta_avisada is null)) execute function falta_avisa();

create function avisos_armados(p_ids bigint[]) returns table (alumna_id uuid, miembro_id uuid, tipo text, creado timestamptz, visto boolean, cosas json)
language sql stable set search_path = public, pg_temp as $$
  select v.alumna_id, v.miembro_id, v.tipo, v.creado, bool_and(v.visto is not null),
    json_agg(json_build_object('fecha', dia_de(c.inicio), 'hora', coalesce(to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'), to_char(v.hora, 'HH24:MI')),
      'dia', v.dia, 'nuevoDia', h.dia, 'nuevaHora', to_char(h.hora, 'HH24:MI'), 'alumna', a.nombre) order by c.inicio, v.id)
  from avisos v left join clases c on c.id = v.clase_id left join horarios h on h.id = v.horario_id left join alumnas a on a.id = v.sobre
  where v.id = any (p_ids) group by v.alumna_id, v.miembro_id, v.tipo, v.creado;
$$;

-- Los de quien pregunta, de los últimos 30 días.
create function avisos_propios() returns setof avisos language plpgsql stable set search_path = public, pg_temp as $$
declare m uuid := mi_id(); a uuid;
begin
  if m is null then a := (soy_alumna()).id; end if;
  return query select v.* from avisos v where (v.miembro_id = m or v.alumna_id = a) and v.creado > now() - interval '30 days';
end $$;

create function mis_avisos() returns json language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(json_agg(json_build_object('tipo', t.tipo, 'creado', t.creado, 'visto', t.visto, 'cosas', t.cosas) order by t.creado desc, t.tipo), '[]')
  from (select * from avisos_armados(array(select id from avisos_propios())) order by creado desc, tipo limit 50) t;
$$;

create function avisos_sin_ver() returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select count(distinct (creado, tipo))::integer from avisos_propios() where visto is null;
$$;

-- Hasta el último que tenía en pantalla: uno que llegó recién sigue sin ver.
create function avisos_vistos(p_hasta timestamptz) returns void language sql security definer set search_path = public, pg_temp as $$
  update avisos set visto = now() where visto is null and id in (select id from avisos_propios() where creado <= p_hasta);
$$;

-- Los que faltan mandar al celular, en el estudio de quien hizo el cambio. Cada uno sale una vez.
create function avisos_sin_mandar() returns table (endpoint text, p256dh text, auth text, alumna boolean, tipo text, cosas json)
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := estudio_propio(); ids bigint[];
begin
  delete from avisos v where v.estudio_id = e and v.creado < now() - interval '60 days';
  with salen as (update avisos v set mandado = now() where v.estudio_id = e and v.mandado is null returning v.id, v.creado)
  -- Los viejos no: si las claves se cargan tarde, no tienen que llegar todos juntos.
  select array_agg(s.id) into ids from salen s where s.creado > now() - interval '1 hour';
  return query
  select s.endpoint, s.p256dh, s.auth, t.alumna_id is not null, t.tipo, t.cosas from avisos_armados(ids) t
  join suscripciones s on s.alumna_id = t.alumna_id or s.miembro_id = t.miembro_id;
end $$;

create or replace function alumna_avisos(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  -- El mismo celular puede pasar a otra persona: queda para quien lo activó último.
  insert into suscripciones (endpoint, alumna_id, p256dh, auth) values (p_endpoint, a.id, p_p256dh, p_auth)
  on conflict (endpoint) do update set alumna_id = excluded.alumna_id, miembro_id = null, p256dh = excluded.p256dh, auth = excluded.auth, creada = now();
  delete from suscripciones where endpoint in (select endpoint from suscripciones where alumna_id = a.id order by creada desc offset 5);
end $$;

create function panel_avisos(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m uuid := mi_id();
begin
  if m is null then raise insufficient_privilege using message = 'Tu cuenta ya no tiene acceso. Hablá con tu estudio.'; end if;
  insert into suscripciones (endpoint, miembro_id, p256dh, auth) values (p_endpoint, m, p_p256dh, p_auth)
  on conflict (endpoint) do update set miembro_id = excluded.miembro_id, alumna_id = null, p256dh = excluded.p256dh, auth = excluded.auth, creada = now();
  delete from suscripciones where endpoint in (select endpoint from suscripciones where miembro_id = m order by creada desc offset 5);
end $$;

create function panel_sin_avisos(p_endpoint text) returns void language sql security definer set search_path = public, pg_temp as $$
  delete from suscripciones where endpoint = p_endpoint and miembro_id = mi_id();
$$;

-- La profe que deja el estudio no recibe más nada.
create function profe_sin_avisos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from suscripciones where miembro_id = new.id;
  return null;
end $$;
create trigger profe_sin_avisos after update of activo on miembros for each row when (old.activo and not new.activo) execute function profe_sin_avisos();

revoke execute on all functions in schema public from public;
grant execute on function mis_avisos(), avisos_sin_ver(), avisos_vistos(timestamptz), avisos_sin_mandar(),
  panel_avisos(text, text, text), panel_sin_avisos(text) to hc_app;
