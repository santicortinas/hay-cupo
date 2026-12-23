-- Todos los tipos de plan: por semana, por mes, pase libre y clases sueltas. Y cuáles ven las alumnas.
-- Además: si a una fija le cubrieron su turno mientras estaba en pausa, gana una clase para recuperar.
set local lock_timeout = '5s';

-- sueltas: un paquete que se paga una vez y vence a los «dias». El pase libre es un plan por mes de 999 clases: sin tope.
alter table planes add column sueltas smallint check (sueltas between 1 and 60), add column dias smallint check (dias between 1 and 365),
  add column visible boolean not null default true,
  drop constraint por_semana_o_por_mes, drop constraint planes_clases_check,
  add constraint planes_clases_check check (clases between 1 and 60 or clases = 999),
  add constraint un_solo_tipo check (num_nonnulls(veces, clases, sueltas) = 1 and (sueltas is null) = (dias is null));

-- El paquete se cobra aparte de la cuota del mes.
alter table cuotas add column suelta boolean not null default false, drop constraint cuotas_alumna_id_mes_key;
create unique index una_cuota_por_mes on cuotas (alumna_id, mes) where not suelta;

-- Una clase suelta es una recuperación comprada: se reserva, vence y se pausa igual. sin_tope: no cuenta para el máximo por mes.
alter table recuperaciones add column cuota_id uuid, add column sin_tope boolean not null default false,
  add foreign key (estudio_id, cuota_id) references cuotas (estudio_id, id) on delete cascade;
create index on recuperaciones (cuota_id) where cuota_id is not null;
-- Fija que volvió de la pausa y ese día ya la había cubierto otra.
alter table lugares add column cubierta boolean not null default false;

create or replace function traba(r recuperaciones, c clases) returns text language sql stable set search_path = public, pg_temp as $$
  select case
    when r.usada_en is not null then 'Esa recuperación ya se usó.'
    when c.cancelada is not null then 'Esa clase está cancelada.'
    when c.inicio <= now() then 'Esa clase ya empezó.'
    when dia_de(c.inicio) > vence_real(r.estudio_id, r.vence) then 'La recuperación vence antes de esa clase.'
    when exists (select from pausas p where p.alumna_id = r.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve)
      then 'La alumna está en pausa ese día.'
    when exists (select from lugares l where l.clase_id = c.id and l.alumna_id = r.alumna_id) then 'La alumna ya está anotada en esa clase.'
    when not r.por_cancelacion and not r.sin_tope and (
        select count(*) from recuperaciones o join lugares l on l.id = o.usada_en join clases k on k.id = l.clase_id
        where o.alumna_id = r.alumna_id and not o.por_cancelacion and not o.sin_tope
          and date_trunc('month', dia_de(k.inicio)::timestamp) = date_trunc('month', dia_de(c.inicio)::timestamp)
      ) >= (select max_por_mes from estudios where id = r.estudio_id) then 'La alumna ya llegó al máximo de recuperaciones de ese mes.'
    when (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) >= c.cupo
      then 'No quedan camas libres en esa clase.'
  end;
$$;
create or replace function quitar_falta(p_lugar uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_miembro(); l lugares; c clases; r recuperaciones; k integer;
begin
  select * into l from lugares where id = p_lugar and estudio_id = e and falta_avisada is not null;
  select * into c from clases where id = l.clase_id and (soy_duena() or profe_id = mi_id());
  if not found then raise exception 'No encontramos esa falta.'; end if;
  if c.cancelada is not null then raise exception 'Esa clase está cancelada.'; end if;
  if c.inicio < now() - interval '7 days' then raise exception 'Pasó más de una semana: esa clase ya no se puede cambiar.'; end if;
  if exists (select from pausas p where p.alumna_id = l.alumna_id and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve) then
    raise exception '%', case when soy_duena() then 'La alumna está en pausa ese día.' else 'Esta falta la tiene que corregir la dueña.' end;
  end if;
  if l.cama <= c.cupo and not exists (select from lugares o where o.clase_id = c.id and o.cama = l.cama and o.falta_avisada is null) then
    k := l.cama;
  elsif l.tipo = 'fija' then
    raise exception 'Ese día su lugar ya lo cubrió otra alumna, y no se le quita.';
  else
    k := cama_suelta(c);
  end if;
  if k is null then raise exception 'La clase está completa: su cama ya la usa otra alumna.'; end if;
  if l.tipo = 'fija' then
    select * into r from recuperaciones where lugar_id = l.id;
    if r.usada_en is not null then perform falta_usada(); end if;
    delete from recuperaciones where id = r.id;
  else
    select * into r from recuperaciones where id = l.recuperacion_id;
    if r.usada_en <> l.id then perform falta_usada(); end if;
    update recuperaciones set usada_en = l.id where id = r.id;
  end if;
  perform anotar(c.id, l.alumna_id, 'Falta quitada');
  update lugares set falta_avisada = null, a_tiempo = null, cubierta = false, cama = k where id = l.id;
  return k;
end $$;

-- Saca las clases dadas por turnos cubiertos que todavía no usó: se calculan de nuevo o ya no hacen falta.
create function descubrir(p_alumna uuid, p_desde date, p_hasta date) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  delete from recuperaciones r using lugares l, clases c
  where l.id = r.lugar_id and c.id = l.clase_id and l.alumna_id = p_alumna and l.cubierta and r.usada_en is null
    and c.inicio > now() and dia_de(c.inicio) >= p_desde and dia_de(c.inicio) < p_hasta;
  delete from lugares l using clases c
  where c.id = l.clase_id and l.alumna_id = p_alumna and l.cubierta and l.falta_avisada is not null and c.inicio > now()
    and dia_de(c.inicio) >= p_desde and dia_de(c.inicio) < p_hasta and not exists (select from recuperaciones r where r.lugar_id = l.id);
end $$;

create or replace function cambiar_vuelta(p_alumna uuid, p_vuelve date) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); p pausas; v date; dias text;
begin
  select * into p from pausas where alumna_id = p_alumna and estudio_id = e and vuelve > hoy();
  if not found then raise exception 'Esa alumna no está en pausa.'; end if;
  if p_vuelve is null or p_vuelve < hoy() then raise exception 'Puede volver hoy o más adelante.'; end if;
  if p_vuelve > p.desde + 366 then raise exception 'La pausa puede durar un año como máximo.'; end if;
  v := greatest(p_vuelve, p.desde);
  perform descubrir(p_alumna, hoy(), 'infinity');
  update recuperaciones set vence = vence + (v - p.vuelve) where pausa_id = p.id;
  if v = p.desde then
    delete from pausas where id = p.id;
  else
    update pausas set vuelve = v where id = p.id;
    perform vaciar(p_alumna, p.desde, v);
    perform congelar(e);
  end if;
  perform completar(e);
  dias := dias_cubiertos(p_alumna);
  if dias is null then return null; end if;
  -- Por cada día que cubrió otra, una clase para usar en otro lugar.
  with nuevos as (
    insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, falta_avisada, a_tiempo, cubierta)
    select c.estudio_id, c.id, p_alumna, f.cama, 'fija', now(), true, true from fijas f join clases c on c.horario_id = f.horario_id
    where f.alumna_id = p_alumna and c.inicio > now() and c.cancelada is null and toca(f.semanas, c.inicio)
      and not exists (select from lugares l where l.clase_id = c.id and l.alumna_id = p_alumna)
      and not exists (select from pausas x where x.alumna_id = p_alumna and dia_de(c.inicio) >= x.desde and dia_de(c.inicio) < x.vuelve)
    returning id, clase_id)
  insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence, sin_tope)
  select e, p_alumna, n.id, dia_de(c.inicio) + s.dias_recuperar, true from nuevos n join clases c on c.id = n.clase_id join estudios s on s.id = e;
  perform congelar(e);
  return dias;
end $$;
create or replace function pausar_alumna(p_alumna uuid, p_desde date, p_vuelve date) returns void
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
  perform descubrir(p_alumna, p_desde, p_vuelve);
  perform vaciar(p_alumna, p_desde, p_vuelve);
  perform congelar(e);
end $$;
create or replace function poner_plan(p_alumna uuid, p_plan uuid, p_monto integer) returns void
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
  if p.sueltas is not null then raise exception 'Las clases sueltas se venden aparte, desde su ficha.'; end if;
  if not p.activo and not exists (select from planes_alumna where alumna_id = p_alumna and plan_id = p.id) then
    raise exception 'Ese plan ya no se ofrece. Elegí otro.';
  end if;
  insert into planes_alumna (alumna_id, estudio_id, plan_id) values (p_alumna, e, p.id)
  on conflict (alumna_id) do update set plan_id = excluded.plan_id;
  if p_monto is not null then
    if p_monto not between 0 and 10000000 then raise exception 'La cuota puede ser de $0 a $10.000.000.'; end if;
    if exists (select from cuotas where alumna_id = p_alumna and mes = m and not suelta) then
      raise exception 'Ya tiene la cuota de este mes. Para cambiarla, andá a Cuotas.';
    end if;
    insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan, desde, a_mano)
    values (e, p_alumna, m, p_monto, p_monto, greatest(m + 9, hoy()), p.nombre, case when p_monto <> p.precio then hoy() end,
      -- Si ya tenía una pausa este mes, el monto lo eligió la dueña sabiéndolo: no se descuenta de nuevo.
      exists (select from pausas x where x.alumna_id = p_alumna and x.desde < (m + interval '1 month')::date and x.vuelve > hoy()));
  end if;
end $$;
create or replace function crear_cuotas(p_mes date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; n integer;
begin
  if p_mes is null or p_mes not in (m, (m + interval '1 month')::date) then
    raise exception 'Se pueden crear las cuotas de este mes o del que viene.';
  end if;
  insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan)
  select e, a.id, p_mes, p.precio,
    con_pausa(a.id, p_mes, p.precio),
    -- Quien empieza después del 10 no nace vencida.
    greatest(p_mes + 9, hoy()), p.nombre
  from alumnas a join planes_alumna x on x.alumna_id = a.id join planes p on p.id = x.plan_id
  where a.estudio_id = e and a.activa and not exists (select from cuotas q where q.alumna_id = a.id and q.mes = p_mes and not q.suelta);
  get diagnostics n = row_count;
  return n;
end $$;

create function vender_sueltas(p_alumna uuid, p_plan uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); p planes; q uuid;
begin
  if not exists (select from alumnas where id = p_alumna and estudio_id = e and activa) then raise exception 'No encontramos a esa alumna.'; end if;
  select * into p from planes where id = p_plan and estudio_id = e and sueltas is not null and activo;
  if not found then raise exception 'Ese paquete ya no se ofrece. Elegí otro.' using errcode = 'HC001'; end if;
  -- a_mano: se paga entero aunque después haga una pausa.
  insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan, a_mano, suelta)
  values (e, p_alumna, date_trunc('month', hoy()::timestamp)::date, p.precio, p.precio, hoy(), p.nombre, true, true) returning id into q;
  insert into recuperaciones (estudio_id, alumna_id, cuota_id, vence, sin_tope)
  select e, p_alumna, q, hoy() + p.dias, true from generate_series(1, p.sueltas);
  perform congelar(e);
  return q;
end $$;

-- Vendida por error. Queda en $0 en el registro, sin clases.
create function anular_sueltas(p_cuota uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); q cuotas;
begin
  select * into q from cuotas where id = p_cuota and estudio_id = e and suelta;
  if not found or not exists (select from recuperaciones where cuota_id = p_cuota) then
    raise exception 'Esa venta ya está anulada.' using errcode = 'HC001';
  end if;
  if pagado(q.id) > 0 then raise exception 'Tiene un pago cargado. Anulá primero el pago.'; end if;
  if exists (select from recuperaciones where cuota_id = q.id and usada_en is not null) then
    raise exception 'Ya usó o reservó alguna de esas clases. Sacala primero de la clase, o cambiá el monto.';
  end if;
  delete from recuperaciones where cuota_id = q.id;
  if q.monto > 0 then
    update cuotas set monto = 0 where id = q.id;
    insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo) values (e, q.id, mi_id(), q.monto, 0, 'Se anuló la venta');
  end if;
end $$;

create function mostrar_plan(p_id uuid, p_visible boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  update planes set visible = coalesce(p_visible, false) where id = p_id and estudio_id = e;
  if not found then raise exception 'No encontramos ese plan.'; end if;
end $$;

drop function guardar_plan(uuid, text, text, integer, integer, integer);
create or replace function guardar_plan(p_id uuid, p_nombre text, p_descripcion text, p_veces integer, p_precio integer, p_clases integer default null,
  p_sueltas integer default null, p_dias integer default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := trim(p_nombre); d text := nullif(trim(p_descripcion), ''); i uuid;
begin
  if n is null or length(n) not between 1 and 60 then raise exception 'Escribí el nombre del plan, de hasta 60 letras.'; end if;
  if length(d) > 200 then raise exception 'La descripción puede tener 200 letras como máximo.'; end if;
  if num_nonnulls(p_veces, p_clases, p_sueltas) <> 1 then raise exception 'Escribí cuántas clases tiene.'; end if;
  if p_clases not between 1 and 60 and p_clases <> 999 then raise exception 'Las clases por mes van de 1 a 60.'; end if;
  if p_veces not between 1 and 7 then raise exception 'Las veces por semana van de 1 a 7.'; end if;
  if p_sueltas not between 1 and 60 then raise exception 'Las clases sueltas van de 1 a 60.'; end if;
  if p_sueltas is not null and (p_dias is null or p_dias not between 1 and 365) then raise exception 'Los días para usarlas van de 1 a 365.'; end if;
  if p_id is not null and exists (select from planes where id = p_id and estudio_id = e and (sueltas is null) <> (p_sueltas is null)) then
    raise exception 'Un paquete de clases sueltas no se puede cambiar por otro tipo de plan. Creá uno nuevo.';
  end if;
  if p_precio is null or p_precio not between 1 and 10000000 then raise exception 'El precio puede ser de $1 a $10.000.000.'; end if;
  if exists (select from planes where estudio_id = e and activo and lower(nombre) = lower(n) and id is distinct from p_id) then
    raise exception 'Ya tenés un plan con ese nombre.';
  end if;
  if p_id is null then
    insert into planes (estudio_id, nombre, descripcion, veces, clases, precio, sueltas, dias) values (e, n, d, p_veces, p_clases, p_precio, p_sueltas, case when p_sueltas is not null then p_dias end) returning id into i;
  else
    update planes set nombre = n, descripcion = d, veces = p_veces, clases = p_clases, precio = p_precio,
      sueltas = p_sueltas, dias = case when p_sueltas is not null then p_dias end where id = p_id and estudio_id = e returning id into i;
    if i is null then raise exception 'No encontramos ese plan.'; end if;
  end if;
  return i;
end $$;
create or replace function sin_cambios(p_que text, p_id uuid, p_antes text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); ahora text;
begin
  select case p_que
    when 'reglas' then (select concat_ws('|', horas_aviso, dias_recuperar, max_por_mes) from estudios where id = e)
    when 'pausa' then coalesce((select cobra_pausa from cobros where estudio_id = e), true)::text
    when 'ven' then coalesce((select concat_ws('|', alumna_ve::text, coalesce(alias, '')) from cobros where estudio_id = e), 'true|')
    when 'plan' then (select concat_ws('|', nombre, coalesce(descripcion, ''), coalesce(veces::text, ''), coalesce(clases::text, ''), precio, coalesce(sueltas::text, ''), coalesce(dias::text, ''))
      from planes where id = p_id and estudio_id = e)
    when 'pagina' then coalesce((select concat_ws('|', publicada::text, coalesce(descripcion, ''), coalesce(direccion, ''), coalesce(whatsapp, ''), color, con_precios::text)
      from paginas where estudio_id = e), 'false||||#2b4c8c|false')
    when 'prueba' then coalesce((select concat_ws('|', prueba::text, coalesce(prueba_detalle, '')) from paginas where estudio_id = e), 'false|') end into ahora;
  if p_antes is not null and ahora <> p_antes then
    raise exception 'Esto cambió en otra pantalla y no guardamos nada. Ahora ves lo último: revisalo y hacé el cambio de nuevo.' using errcode = 'HC001';
  end if;
  return true;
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
  perform anotar(c.id, r.alumna_id, case when r.cuota_id is null then 'Recuperación asignada' else 'Clase suelta asignada' end);
  return k;
end $$;
create or replace function alumna_reservar(p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); r recuperaciones; c clases;
begin
  perform from estudios where id = a.estudio_id for update;
  if exists (select from reservas_frenadas where alumna_id = a.id) then
    raise exception 'Tu estudio congeló tus reservas. Escribiles para resolverlo.';
  end if;
  select * into c from clases where id = p_clase and estudio_id = a.estudio_id;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  select x.* into r from recuperaciones x where x.alumna_id = a.id and x.usada_en is null and x.vence >= hoy() - 31
  order by traba(x, c) is not null, x.cuota_id is not null, x.vence limit 1;
  -- Primero lo que tiene para recuperar, después su plan del mes y al final las sueltas, que pagó aparte.
  if (r.id is null or traba(r, c) is not null or (r.cuota_id is not null and traba_plan(a.id, c) is null)) and exists (
      select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null) then
    perform reservar_plan(a.id, c, null);
    return;
  end if;
  if r.id is null then raise exception 'No tenés clases para recuperar.'; end if;
  perform reservar(r, c, null);
  perform anotar(c.id, a.id, case when r.cuota_id is null then 'Recuperación reservada' else 'Clase suelta reservada' end);
end $$;
create or replace function alumna_panel() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  perform asegurar(a.estudio_id);
  return (select json_build_object(
    'nombre', a.nombre, 'estudio', s.nombre, 'horas', s.horas_aviso,
    'whatsapp', (select g.whatsapp from paginas g where g.estudio_id = s.id and g.publicada),
    'frenada', exists (select from reservas_frenadas f where f.alumna_id = a.id),
    'plan', (select json_build_object('clases', q.clases, 'usadas', clases_usadas(a.id, hoy()),
        'proximo', clases_usadas(a.id, (date_trunc('month', hoy()::timestamp) + interval '1 month')::date))
      from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null),
    'pausa', (select json_build_object('desde', p.desde, 'vuelve', p.vuelve) from pausas p where p.alumna_id = a.id and p.vuelve > hoy()),
    'recuperar', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is null and r.vence >= hoy() - 31 and v.vence >= hoy()), '[]'),
    'sueltas', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is not null and r.vence >= hoy() - 31 and v.vence >= hoy()), '[]'),
    'clases', coalesce((select json_agg(json_build_object(
        'lugar', l.id, 'fecha', dia_de(c.inicio), 'hora', to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', m.nombre, 'recupera', l.tipo = 'recupera', 'suelta', exists (select from recuperaciones z where z.id = l.recuperacion_id and z.cuota_id is not null), 'cubierta', l.cubierta, 'delPlan', l.tipo = 'plan', 'cancelada', c.cancelada is not null, 'falta', l.falta_avisada is not null,
        'aTiempo', now() <= c.inicio - make_interval(hours => s.horas_aviso)) order by c.inicio)
      from lugares l join clases c on c.id = l.clase_id join miembros m on m.id = c.profe_id
      where l.alumna_id = a.id and c.inicio > now() and (l.tipo <> 'fija' or c.inicio < now() + interval '28 days')
        and c.cancelada is distinct from 'Horario dado de baja'), '[]'),
    'opciones', coalesce((select json_agg(json_build_object(
        'clase', o.id, 'fecha', dia_de(o.inicio), 'hora', to_char(o.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', o.profe, 'libre', o.libre, 'alerta', exists (select from alertas t where t.clase_id = o.id and t.alumna_id = a.id)) order by o.inicio)
      from (
        select u.id, u.inicio, u.profe, bool_or(u.motivo is null) as libre from (
        select c.id, c.inicio, m.nombre as profe, t.motivo
        from recuperaciones r join clases c on c.estudio_id = r.estudio_id and c.inicio > now() and dia_de(c.inicio) <= r.vence + 31
        join miembros m on m.id = c.profe_id
        cross join lateral (select traba(r, c) as motivo) t
        where r.alumna_id = a.id and r.usada_en is null and r.vence >= hoy() - 31
        union all
        select c.id, c.inicio, m.nombre, traba_plan(a.id, c)
        from clases c join miembros m on m.id = c.profe_id
        where c.estudio_id = a.estudio_id and c.inicio > now()
          and exists (select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null)) u
        where (u.motivo is null or u.motivo = 'No quedan camas libres en esa clase.')
          and not exists (select from reservas_frenadas f where f.alumna_id = a.id)
        group by u.id, u.inicio, u.profe) o), '[]'))
  from estudios s where s.id = a.estudio_id);
end $$;
create or replace function alumna_progreso() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); este date := date_trunc('month', hoy()::timestamp)::date; semana date := date_trunc('week', hoy()::timestamp)::date;
begin
  perform asegurar(a.estudio_id);
  return (
    with todas as materialized (
      select l.id, l.tipo, exists (select from recuperaciones z where z.id = l.recuperacion_id and z.cuota_id is not null) as suelta, dia_de(c.inicio) as dia, c.inicio, m.nombre as profe, c.cancelada is not null as cancelada,
        l.falta_avisada is not null as falta, c.inicio + interval '1 hour' <= now() as paso
      from lugares l join clases c on c.id = l.clase_id join miembros m on m.id = c.profe_id
      where l.alumna_id = a.id and not l.cubierta and c.cancelada is distinct from 'Horario dado de baja'),
    vino as (select *, row_number() over (order by inicio) as n from todas where paso and not falta and not cancelada),
    -- Su horario fijo de este mes, más lo que recupera de otros meses. Avisar que no va la descuenta, y recuperarla la devuelve.
    fijas_mes as (select * from todas where tipo = 'fija' and date_trunc('month', dia::timestamp) = este),
    mes as (
      select exists (select from todas x where x.id in (t.id, r.usada_en) and not x.falta and not x.cancelada) as anotada,
        exists (select from vino v where v.id in (t.id, r.usada_en)) as hecha
      from fijas_mes t left join recuperaciones r on r.lugar_id = t.id where not t.cancelada or r.id is not null
      union all
      select true, t.paso from todas t
      where t.tipo = 'recupera' and not t.falta and not t.cancelada and date_trunc('month', t.dia::timestamp) = este
        and not exists (select from recuperaciones r join fijas_mes f on f.id = r.lugar_id where r.usada_en = t.id)),
    -- Una semana sin clases (feriado, pausa) no corta la racha. La actual suma si ya vino, pero no corta.
    semanas as (
      select date_trunc('week', dia::timestamp)::date as s, bool_or(not falta) as si
      from todas where paso and not cancelada group by 1)
    select json_build_object(
      'nombre', a.nombre, 'estudio', e.nombre, 'hoy', hoy(), 'vePlan', coalesce(k.alumna_ve, true),
      -- Con un plan por mes, cuenta sobre las clases del plan.
      'mes', coalesce((select json_build_object('total', greatest(nullif(q.clases, 999), u), 'anotadas', u,
          'hechas', (select count(*) from vino where tipo = 'plan' and date_trunc('month', dia::timestamp) = este)
            + (select count(*) from fijas_mes t where exists (select from vino v left join recuperaciones r on r.usada_en = v.id where v.id = t.id or r.lugar_id = t.id)))
        from planes_alumna x join planes q on q.id = x.plan_id and q.clases is not null cross join lateral clases_usadas(a.id, hoy()) u
        where x.alumna_id = a.id), (select json_build_object('total', count(*), 'anotadas', count(*) filter (where anotada), 'hechas', count(*) filter (where hecha)) from mes)),
      'anio', (select count(*) from vino where extract(year from dia) = extract(year from hoy())),
      'total', (select count(*) from vino),
      'racha', (select count(*) from semanas where si and s > coalesce((select max(s) from semanas where not si and s < semana), '-infinity')),
      'hitos', coalesce((select json_agg(json_build_object('n', n, 'fecha', dia) order by n) from vino
        where n in (10, 25, 50, 100) or n % 100 = 0), '[]'),
      'historial', coalesce((select json_agg(json_build_object('id', id, 'fecha', dia, 'hora', to_char(inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', profe, 'recupera', tipo = 'recupera' and not suelta, 'cancelada', cancelada, 'falta', falta) order by inicio desc)
        from todas where paso and dia >= este - interval '11 months'), '[]'))
    from estudios e left join cobros k on k.estudio_id = e.id where e.id = a.estudio_id);
end $$;
create or replace function alumna_plan() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); k cobros;
begin
  select * into k from cobros where estudio_id = a.estudio_id;
  if not coalesce(k.alumna_ve, true) then return null; end if;
  return json_build_object(
    'planes', coalesce((select json_agg(json_build_object('nombre', p.nombre, 'descripcion', p.descripcion, 'precio', p.precio, 'sueltas', p.sueltas, 'dias', p.dias, 'suyo', x.plan_id is not null)
        order by p.veces nulls last, p.clases nulls last, p.sueltas, p.precio)
      from planes p left join planes_alumna x on x.plan_id = p.id and x.alumna_id = a.id
      where p.estudio_id = a.estudio_id and ((p.activo and p.visible) or x.plan_id is not null)), '[]'),
    'alias', k.alias,
    'cuotas', coalesce((select json_agg(json_build_object('mes', q.mes, 'suelta', q.suelta, 'plan', q.plan, 'monto', q.monto, 'pagado', pagado(q.id), 'vence', q.vence,
        'vencida', q.vence < hoy() and pagado(q.id) < q.monto,
        'pagos', coalesce((select json_agg(json_build_object('monto', p.monto, 'fecha', p.fecha, 'medio', p.medio) order by p.fecha)
          from pagos p where p.cuota_id = q.id and p.anulado is null), '[]')) order by q.mes desc)
      from cuotas q where q.alumna_id = a.id and (q.mes > hoy() - 366 or pagado(q.id) < q.monto)), '[]'));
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
    'planes', case when p.con_precios then (select json_agg(json_build_object('nombre', x.nombre, 'descripcion', x.descripcion, 'precio', x.precio, 'sueltas', x.sueltas, 'dias', x.dias) order by x.veces nulls last, x.clases nulls last, x.sueltas, x.precio)
      from planes x where x.estudio_id = e.id and x.activo and x.visible) end)
  from estudios e join paginas p on p.estudio_id = e.id
  where e.slug = p_slug and (p.publicada or (soy_duena() and e.id = mi_estudio()));
$$;

revoke execute on all functions in schema public from public;
grant execute on function guardar_plan(uuid, text, text, integer, integer, integer, integer, integer),
  vender_sueltas(uuid, uuid), anular_sueltas(uuid), mostrar_plan(uuid, boolean) to hc_app;
-- La demo que ya existe. En una nueva lo da demo/permisos.sql.
do $$ begin
  if exists (select from pg_roles where rolname = 'hc_demo') then
    grant execute on function guardar_plan(uuid, text, text, integer, integer, integer, integer, integer) to hc_demo;
  end if;
end $$;
