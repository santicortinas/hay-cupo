-- Cada estudio arma sus planes, y la cuota sale del plan de la alumna y no de cuántos lugares fijos tiene.
set local lock_timeout = '5s';

create table planes (
  id uuid primary key default gen_random_uuid(),
  estudio_id uuid not null references estudios (id) on delete cascade,
  nombre text not null check (length(nombre) between 1 and 60),
  descripcion text check (length(descripcion) between 1 and 200),
  veces smallint not null check (veces between 1 and 7),
  precio integer not null check (precio between 1 and 10000000),
  activo boolean not null default true,
  unique (estudio_id, id)
);
create unique index un_plan_por_nombre on planes (estudio_id, lower(nombre)) where activo;

-- Aparte de alumnas, porque esa tabla también la ve la profe.
create table planes_alumna (
  alumna_id uuid primary key,
  estudio_id uuid not null,
  plan_id uuid not null,
  foreign key (estudio_id, alumna_id) references alumnas (estudio_id, id) on delete cascade,
  foreign key (estudio_id, plan_id) references planes (estudio_id, id)
);
create index on planes_alumna (plan_id);

alter table planes enable row level security;
alter table planes_alumna enable row level security;
create policy ver on planes for select to hc_app using ((select soy_duena()) and estudio_id = (select mi_estudio()));
create policy ver on planes_alumna for select to hc_app using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select on planes, planes_alumna to hc_app;

-- Cómo se llamaba el plan cuando se creó la cuota. Las anteriores no lo tienen.
alter table cuotas add column plan text;

-- Los tres precios de cada estudio pasan a ser planes, y cada alumna queda en el que ya pagaba.
-- Las columnas una, dos y tres quedan sin uso: se borran en otra migración, cuando esto esté probado.
insert into planes (estudio_id, nombre, veces, precio)
select c.estudio_id, x.nombre, x.veces, x.precio from cobros c
cross join lateral (values ('1 vez por semana', 1, c.una), ('2 veces por semana', 2, c.dos), ('3 veces por semana o más', 3, c.tres)) x (nombre, veces, precio)
where x.precio is not null;
insert into planes_alumna (alumna_id, estudio_id, plan_id)
select a.id, a.estudio_id, p.id from alumnas a
join (select alumna_id, least(count(*), 3) as veces from fijas group by 1) f on f.alumna_id = a.id
join planes p on p.estudio_id = a.estudio_id and p.veces = f.veces
where a.activa;

drop function guardar_cobros(integer, integer, integer, boolean);
create function cobrar_pausa(p_si boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if p_si is null then raise exception 'Elegí si se paga durante la pausa.'; end if;
  insert into cobros (estudio_id, cobra_pausa) values (e, p_si) on conflict (estudio_id) do update set cobra_pausa = excluded.cobra_pausa;
end $$;

-- Sin p_id crea uno. El precio nuevo vale para las cuotas que se creen desde ahora.
create function guardar_plan(p_id uuid, p_nombre text, p_descripcion text, p_veces integer, p_precio integer) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := trim(p_nombre); d text := nullif(trim(p_descripcion), ''); i uuid;
begin
  if n is null or length(n) not between 1 and 60 then raise exception 'Escribí el nombre del plan, de hasta 60 letras.'; end if;
  if length(d) > 200 then raise exception 'La descripción puede tener 200 letras como máximo.'; end if;
  if p_veces is null or p_veces not between 1 and 7 then raise exception 'Las veces por semana van de 1 a 7.'; end if;
  if p_precio is null or p_precio not between 1 and 10000000 then raise exception 'El precio puede ser de $1 a $10.000.000.'; end if;
  if exists (select from planes where estudio_id = e and activo and lower(nombre) = lower(n) and id is distinct from p_id) then
    raise exception 'Ya tenés un plan con ese nombre.';
  end if;
  if p_id is null then
    insert into planes (estudio_id, nombre, descripcion, veces, precio) values (e, n, d, p_veces, p_precio) returning id into i;
  else
    update planes set nombre = n, descripcion = d, veces = p_veces, precio = p_precio where id = p_id and estudio_id = e returning id into i;
    if i is null then raise exception 'No encontramos ese plan.'; end if;
  end if;
  return i;
end $$;

-- Desactivado no se ofrece más. Quienes lo tienen siguen igual.
create function activar_plan(p_id uuid, p_activo boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); p planes;
begin
  select * into p from planes where id = p_id and estudio_id = e;
  if not found then raise exception 'No encontramos ese plan.'; end if;
  if p_activo and exists (select from planes where estudio_id = e and activo and lower(nombre) = lower(p.nombre) and id <> p.id) then
    raise exception 'Ya tenés un plan activo con ese nombre. Cambiale el nombre a uno de los dos.';
  end if;
  update planes set activo = coalesce(p_activo, false) where id = p.id;
end $$;

-- Sin plan, se lo quita. Con monto, además crea la cuota de este mes por esa plata, si todavía no la tiene.
create function poner_plan(p_alumna uuid, p_plan uuid, p_monto integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; p planes;
begin
  if not exists (select from alumnas where id = p_alumna and estudio_id = e and activa) then raise exception 'No encontramos a esa alumna.'; end if;
  if p_plan is null then
    delete from planes_alumna where alumna_id = p_alumna;
    return;
  end if;
  select * into p from planes where id = p_plan and estudio_id = e;
  if not found then raise exception 'No encontramos ese plan.'; end if;
  if not p.activo and not exists (select from planes_alumna where alumna_id = p_alumna and plan_id = p.id) then
    raise exception 'Ese plan ya no se ofrece. Elegí otro.';
  end if;
  insert into planes_alumna (alumna_id, estudio_id, plan_id) values (p_alumna, e, p.id)
  on conflict (alumna_id) do update set plan_id = excluded.plan_id;
  if p_monto is not null then
    if p_monto not between 0 and 10000000 then raise exception 'La cuota puede ser de $0 a $10.000.000.'; end if;
    if exists (select from cuotas where alumna_id = p_alumna and mes = m) then
      raise exception 'Ya tiene la cuota de este mes. Para cambiarla, andá a Cuotas.';
    end if;
    insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan, a_mano)
    values (e, p_alumna, m, p_monto, p_monto, greatest(m + 9, hoy()), p.nombre, true);
  end if;
end $$;

-- Crea las que falten de este mes o del que viene. Se puede repetir: no duplica ni cambia las que ya están.
create or replace function crear_cuotas(p_mes date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; n integer;
begin
  if p_mes is null or p_mes not in (m, (m + interval '1 month')::date) then
    raise exception 'Se pueden crear las cuotas de este mes o del que viene.';
  end if;
  insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan)
  select e, a.id, p_mes, p.precio,
    case when coalesce((select cobra_pausa from cobros where estudio_id = e), true) then p.precio else con_pausa(a.id, p_mes, p.precio) end,
    -- Quien empieza después del 10 no nace vencida.
    greatest(p_mes + 9, hoy()), p.nombre
  from alumnas a join planes_alumna x on x.alumna_id = a.id join planes p on p.id = x.plan_id
  where a.estudio_id = e and a.activa and not exists (select from cuotas q where q.alumna_id = a.id and q.mes = p_mes);
  get diagnostics n = row_count;
  return n;
end $$;

-- null: el estudio eligió no mostrarlo. El suyo sale aunque ya no se ofrezca.
create or replace function alumna_plan() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); k cobros;
begin
  select * into k from cobros where estudio_id = a.estudio_id;
  if not coalesce(k.alumna_ve, true) then return null; end if;
  return json_build_object(
    'planes', coalesce((select json_agg(json_build_object('nombre', p.nombre, 'descripcion', p.descripcion, 'precio', p.precio, 'suyo', x.plan_id is not null)
        order by p.veces, p.precio)
      from planes p left join planes_alumna x on x.plan_id = p.id and x.alumna_id = a.id
      where p.estudio_id = a.estudio_id and (p.activo or x.plan_id is not null)), '[]'),
    'alias', k.alias,
    'cuotas', coalesce((select json_agg(json_build_object('mes', q.mes, 'plan', q.plan, 'monto', q.monto, 'pagado', pagado(q.id), 'vence', q.vence,
        'vencida', q.vence < hoy() and pagado(q.id) < q.monto,
        'pagos', coalesce((select json_agg(json_build_object('monto', p.monto, 'fecha', p.fecha, 'medio', p.medio) order by p.fecha)
          from pagos p where p.cuota_id = q.id and p.anulado is null), '[]')) order by q.mes desc)
      from cuotas q where q.alumna_id = a.id and (q.mes > hoy() - 366 or pagado(q.id) < q.monto)), '[]'));
end $$;

create or replace function pagina_publica(p_slug text) returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'nombre', e.nombre, 'publicada', p.publicada, 'descripcion', p.descripcion, 'direccion', p.direccion,
    'whatsapp', p.whatsapp, 'color', p.color, 'logo', p.logo_version,
    'horarios', coalesce((select json_agg(json_build_object('dia', h.dia, 'horas', h.horas) order by h.dia) from (
        select dia, json_agg(to_char(hora, 'HH24:MI') order by hora) as horas
        from horarios where estudio_id = e.id and activo group by dia) h), '[]'),
    'planes', case when p.con_precios then (select json_agg(json_build_object('nombre', x.nombre, 'descripcion', x.descripcion, 'precio', x.precio) order by x.veces, x.precio)
      from planes x where x.estudio_id = e.id and x.activo) end)
  from estudios e join paginas p on p.estudio_id = e.id
  where e.slug = p_slug and (p.publicada or (soy_duena() and e.id = mi_estudio()));
$$;

-- La alumna también ve cómo contactar a su estudio, aunque la página no esté publicada.
create or replace function mi_marca() returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object('color', p.color, 'logo', '/' || e.slug || '/logo?v=' || p.logo_version, 'direccion', p.direccion, 'whatsapp', p.whatsapp)
  from paginas p join estudios e on e.id = p.estudio_id where e.id = estudio_propio();
$$;

-- Lo que la app puede ejecutar.
revoke execute on all functions in schema public from public;
grant execute on function cobrar_pausa(boolean), guardar_plan(uuid, text, text, integer, integer), activar_plan(uuid, boolean),
  poner_plan(uuid, uuid, integer) to hc_app;
-- La demo que ya existe. En una nueva lo da demo/permisos.sql.
do $$ begin
  if exists (select from pg_roles where rolname = 'hc_demo') then
    grant execute on function cobrar_pausa(boolean), guardar_plan(uuid, text, text, integer, integer), poner_plan(uuid, uuid, integer) to hc_demo;
  end if;
end $$;
