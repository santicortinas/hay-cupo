-- Las cuotas del mes que viene se crean solas, una semana antes de que empiece.
set local lock_timeout = '5s';

alter table avisos drop constraint avisos_tipo_check,
  add constraint avisos_tipo_check check (tipo in ('cancelada', 'reabierta', 'asignada', 'sacada', 'falta', 'falta_tarde', 'horario_nuevo', 'horario_sacado', 'horario_baja', 'horario_cambio', 'horario_soltada', 'baja', 'resumen', 'pago', 'vuelve', 'cuotas'));

create function cuotas_que_faltan(e uuid, p_mes date) returns integer language plpgsql set search_path = public, pg_temp as $$
declare n integer;
begin
  insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan)
  select e, a.id, p_mes, p.precio, con_pausa(a.id, p_mes, p.precio),
    -- Quien empieza después del 10 no nace vencida.
    greatest(p_mes + 9, hoy()), p.nombre
  from alumnas a join planes_alumna x on x.alumna_id = a.id join planes p on p.id = x.plan_id
  where a.estudio_id = e and a.activa and not exists (select from cuotas q where q.alumna_id = a.id and q.mes = p_mes and not q.suelta)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function crear_cuotas(p_mes date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date;
begin
  if p_mes is null or p_mes not in (m, (m + interval '1 month')::date) then
    raise exception 'Se pueden crear las cuotas de este mes o del que viene.';
  end if;
  return cuotas_que_faltan(e, p_mes);
end $$;

-- Repetirla no crea ninguna dos veces, y suma a quien haya recibido su plan después.
create function cuotas_adelantadas(p_hoy date) returns integer
language plpgsql set search_path = public, pg_temp as $$
declare m date := (date_trunc('month', p_hoy::timestamp) + interval '1 month')::date; s record; n integer; total integer := 0;
begin
  if p_hoy < m - 7 then return 0; end if;
  for s in select id from estudios loop
    n := cuotas_que_faltan(s.id, m);
    total := total + n;
    if n > 0 then
      insert into avisos (estudio_id, miembro_id, tipo, datos, mandado)
      select s.id, x.id, 'cuotas', json_build_object('mes', m, 'n', n), now() from miembros x where x.estudio_id = s.id and x.rol = 'duena' and x.activo;
    end if;
  end loop;
  return total;
end $$;

-- La llama el reloj de la mañana. No recibe la fecha: la app no puede crear cuotas de cualquier mes.
create function cuotas_del_mes_que_viene() returns integer language sql security definer set search_path = public, pg_temp as
  $$ select cuotas_adelantadas(hoy()) $$;

create or replace function guardar_plan(p_id uuid, p_nombre text, p_descripcion text, p_veces integer, p_precio integer, p_clases integer default null,
  p_sueltas integer default null, p_dias integer default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := trim(p_nombre); d text := nullif(trim(p_descripcion), ''); i uuid; q cuotas; nuevo integer;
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
    -- Las del mes que viene se crean solas antes de que empiece: si todavía no pagó nada, sale con el precio nuevo.
    for q in select c.* from cuotas c join planes_alumna x on x.alumna_id = c.alumna_id and x.plan_id = i
      where c.mes > hoy() and not c.suelta and not c.a_mano and pagado(c.id) = 0 and (c.base <> p_precio or c.plan is distinct from n) loop
      nuevo := con_pausa(q.alumna_id, q.mes, p_precio, q.desde);
      update cuotas set base = p_precio, plan = n, monto = nuevo where id = q.id;
      if nuevo <> q.monto then
        insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo) values (e, q.id, mi_id(), q.monto, nuevo, 'Cambió el precio del plan');
      end if;
    end loop;
  end if;
  return i;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function cuotas_del_mes_que_viene() to hc_app;
