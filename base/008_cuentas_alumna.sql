-- Cuentas de las alumnas. El enlace pasa a ser una invitación de un solo uso, que vence a los 30 días:
-- con ella crea su cuenta, o elige otra contraseña si se la olvidó. Después entra con mail y contraseña.
set local lock_timeout = '5s';

create table cuentas_alumna (
  alumna_id uuid primary key,
  estudio_id uuid not null,
  usuario_id text not null unique references auth."user" ("id") on delete cascade,
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade
);
alter table cuentas_alumna enable row level security;
create policy ver on cuentas_alumna for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select on cuentas_alumna to hc_app;

create or replace function borrada_sin_acceso() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  delete from accesos where alumna_id = new.id;
  delete from cuentas_alumna where alumna_id = new.id;
  delete from alertas where alumna_id = new.id;
  return null;
end $$;

create or replace function con_enlace(p_huella bytea) returns alumnas language plpgsql stable set search_path = public, pg_temp as $$
declare a alumnas;
begin
  select x.* into a from accesos s join alumnas x on x.id = s.alumna_id
  where s.huella = p_huella and x.activa and s.creado > now() - interval '30 days';
  if not found then raise exception 'Esta invitación ya se usó o venció. Pedile otra a tu estudio.'; end if;
  return a;
end $$;

-- Para mostrar a quién es la invitación. Con usuario, ya tenía cuenta: es para cambiar la contraseña.
create function invitacion(p_huella bytea) returns json language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a alumnas := con_enlace(p_huella);
begin
  return json_build_object('nombre', a.nombre, 'estudio', (select nombre from estudios where id = a.estudio_id),
    'usuario', (select usuario_id from cuentas_alumna where alumna_id = a.id));
end $$;

-- La gasta. Si todavía no tenía cuenta, la deja unida a ese usuario.
create function aceptar_invitacion(p_huella bytea, p_usuario text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := con_enlace(p_huella);
begin
  delete from accesos where alumna_id = a.id and huella = p_huella;
  if not found then raise exception 'Esta invitación ya se usó o venció. Pedile otra a tu estudio.'; end if;
  if exists (select from cuentas_alumna where alumna_id = a.id and usuario_id = p_usuario) then return; end if;
  if exists (select from miembros where usuario_id = p_usuario) then raise exception 'Ese mail ya tiene una cuenta.'; end if;
  insert into cuentas_alumna (alumna_id, estudio_id, usuario_id) values (a.id, a.estudio_id, p_usuario);
end $$;

create function quitar_acceso(p_alumna uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  delete from accesos where alumna_id = p_alumna and estudio_id = e;
  delete from cuentas_alumna where alumna_id = p_alumna and estudio_id = e;
end $$;

-- Lo mismo que en 007, pero ahora quién es sale de su sesión y no del enlace.
create function soy_alumna() returns alumnas language plpgsql stable set search_path = public, pg_temp as $$
declare a alumnas;
begin
  select x.* into a from cuentas_alumna s join alumnas x on x.id = s.alumna_id
  where s.usuario_id = current_setting('app.usuario', true) and x.activa;
  if not found then raise insufficient_privilege using message = 'Tu cuenta ya no tiene acceso. Hablá con tu estudio.'; end if;
  return a;
end $$;

drop function alumna_panel(bytea);
drop function alumna_falta(bytea, uuid);
drop function alumna_reservar(bytea, uuid);
drop function alumna_alerta(bytea, uuid, boolean);

-- Todo lo de su pantalla. De las clases ajenas dice si hay lugar, nunca quién va.
create function alumna_panel() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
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
create function alumna_falta(p_lugar uuid) returns boolean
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
  return bien;
end $$;


-- Usa la recuperación que se le vence antes de las que sirven para esa clase.
create function alumna_reservar(p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); r recuperaciones; c clases;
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
create function alumna_alerta(p_clase uuid, p_poner boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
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
grant execute on function invitacion(bytea), aceptar_invitacion(bytea, text), quitar_acceso(uuid), alumna_panel(), alumna_falta(uuid),
  alumna_reservar(uuid), alumna_alerta(uuid, boolean) to hc_app;
