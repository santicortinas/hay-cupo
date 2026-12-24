-- Un precio nuevo rige desde un mes que elige la dueña, nunca en el que está corriendo, y cada alumna se entera.
set local lock_timeout = '5s';

alter table planes add column precio_nuevo integer check (precio_nuevo between 1 and 10000000), add column precio_desde date,
  add constraint precio_con_fecha check ((precio_nuevo is null) = (precio_desde is null));

alter table avisos drop constraint avisos_tipo_check,
  add constraint avisos_tipo_check check (tipo in ('cancelada', 'reabierta', 'asignada', 'sacada', 'falta', 'falta_tarde', 'horario_nuevo', 'horario_sacado', 'horario_baja', 'horario_cambio', 'horario_soltada', 'baja', 'resumen', 'pago', 'vuelve', 'cuotas', 'precio'));

/* Cuánto sale el plan en ese mes. */
create function precio_en(p planes, p_dia date) returns integer language sql immutable set search_path = public, pg_temp as $$
  select case when p.precio_desde <= p_dia then p.precio_nuevo else p.precio end;
$$;

/* Desde qué mes le toca a ella: si ya pagó o le pusieron a mano la cuota de ese mes, desde el siguiente. */
create function precio_rige(p_alumna uuid, p planes) returns date language sql stable set search_path = public, pg_temp as $$
  select case when exists (select from cuotas q where q.alumna_id = p_alumna and q.mes = p.precio_desde and not q.suelta
      and q.base <> p.precio_nuevo and (q.a_mano or pagado(q.id) > 0))
    then (p.precio_desde + interval '1 month')::date else p.precio_desde end;
$$;

create or replace function cuotas_que_faltan(e uuid, p_mes date) returns integer language plpgsql set search_path = public, pg_temp as $$
declare n integer;
begin
  insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan)
  select e, a.id, p_mes, precio_en(p, p_mes), con_pausa(a.id, p_mes, precio_en(p, p_mes)),
    -- Quien empieza después del 10 no nace vencida.
    greatest(p_mes + 9, hoy()), p.nombre
  from alumnas a join planes_alumna x on x.alumna_id = a.id join planes p on p.id = x.plan_id
  where a.estudio_id = e and a.activa and not exists (select from cuotas q where q.alumna_id = a.id and q.mes = p_mes and not q.suelta)
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function poner_plan(p_alumna uuid, p_plan uuid, p_monto integer) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; p planes; antes uuid; q cuotas; completo integer; nuevo integer;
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
  select plan_id into antes from planes_alumna where alumna_id = p_alumna;
  insert into planes_alumna (alumna_id, estudio_id, plan_id) values (p_alumna, e, p.id)
  on conflict (alumna_id) do update set plan_id = excluded.plan_id;
  if p_monto is not null then
    if p_monto not between 0 and 10000000 then raise exception 'La cuota puede ser de $0 a $10.000.000.'; end if;
    if exists (select from cuotas where alumna_id = p_alumna and mes = m and not suelta) then
      raise exception 'Ya tiene la cuota de este mes. Para cambiarla, andá a Cuotas.';
    end if;
    insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan, desde, a_mano)
    values (e, p_alumna, m, p_monto, p_monto, greatest(m + 9, hoy()), p.nombre, case when p_monto <> precio_en(p, m) then hoy() end,
      -- Si ya tenía una pausa este mes, el monto lo eligió la dueña sabiéndolo: no se descuenta de nuevo.
      exists (select from pausas x where x.alumna_id = p_alumna and x.desde < (m + interval '1 month')::date and x.vuelve > hoy()));
  end if;
  if antes is not distinct from p.id then return; end if;
  for q in select * from cuotas where alumna_id = p_alumna and mes >= m and not suelta
    and (plan is distinct from p.nombre or exists (select from planes where id = antes and lower(nombre) = lower(p.nombre))) loop
    completo := precio_en(p, q.mes);
    -- Empezó a mitad de mes: la parte que le toca. Un plan por mes va entero, porque puede usar todas las clases.
    if q.desde is not null and p.clases is null then
      completo := greatest(100, round(precio_en(p, q.mes)::numeric * ((q.mes + interval '1 month')::date - q.desde) / ((q.mes + interval '1 month')::date - q.mes), -2));
    end if;
    if completo <= q.base then
      if q.a_mano and q.monto <= completo then update cuotas set base = completo, plan = p.nombre where id = q.id; end if;
      continue;
    end if;
    nuevo := least(10000000, case when q.a_mano then q.monto + completo - q.base
      else greatest(q.monto, con_pausa(p_alumna, q.mes, completo, case when p.clases is null then q.desde end)) end);
    -- Si estaba paga, la diferencia no nace vencida.
    update cuotas set base = completo, monto = nuevo, plan = p.nombre, desde = case when p.clases is null then q.desde end,
      vence = case when pagado(q.id) >= q.monto then greatest(q.vence, hoy()) else q.vence end where id = q.id;
    if nuevo <> q.monto then
      insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo) values (e, q.id, mi_id(), q.monto, nuevo, 'Cambió de plan');
    end if;
  end loop;
end $$;

create or replace function plan_puesto(p_alumna uuid, p_plan uuid, p_monto integer) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; antes jsonb;
begin
  select coalesce(jsonb_object_agg(id, monto), '{}') into antes from cuotas where alumna_id = p_alumna and estudio_id = e and mes >= m and not suelta;
  perform poner_plan(p_alumna, p_plan, p_monto);
  return json_build_object('exige', exige_pago(e), 'cuotas', coalesce((
    select json_agg(json_build_object('mes', q.mes, 'monto', q.monto, 'debe', q.monto - pagado(q.id), 'antes', (antes ->> q.id::text)::int,
      'precio', (select precio_en(p, q.mes) from planes p where p.id = p_plan)) order by q.mes)
    from cuotas q where q.alumna_id = p_alumna and q.estudio_id = e and q.mes >= m and not q.suelta and antes ? q.id::text), '[]'));
end $$;

create or replace function cambiar_cuota(p_cuota uuid, p_monto integer, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); q cuotas; m text := btrim(coalesce(p_motivo, ''));
begin
  select * into q from cuotas where id = p_cuota and estudio_id = e;
  if not found then raise exception 'No encontramos esa cuota.'; end if;
  if q.suelta and q.monto = 0 and not exists (select from recuperaciones where cuota_id = q.id) then
    raise exception 'Esa venta está anulada: ya no tiene esas clases. Si las compra, vendéselas de nuevo desde su ficha.' using errcode = 'HC001';
  end if;
  if p_monto is null or p_monto not between 0 and 10000000 then raise exception 'La cuota puede ser de $0 a $10.000.000.'; end if;
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  if p_monto < pagado(q.id) then raise exception 'Ya pagó más que eso. Anulá el pago primero.'; end if;
  if p_monto = q.monto then raise exception 'La cuota ya es de ese monto.'; end if;
  update cuotas set monto = p_monto, a_mano = true where id = q.id;
  update cuotas u set plan = p.nombre, base = least(u.base, greatest(precio_en(p, u.mes), p_monto)) from planes_alumna x join planes p on p.id = x.plan_id
  where u.id = q.id and not u.suelta and u.mes >= date_trunc('month', hoy()::timestamp)::date and x.alumna_id = u.alumna_id and u.plan is distinct from p.nombre;
  insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo) values (e, q.id, mi_id(), q.monto, p_monto, m);
end $$;

create or replace function sin_cambios(p_que text, p_id uuid, p_antes text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e uuid := case when p_que = 'frase' then exigir_miembro() else exigir_duena() end; ahora text;
begin
  select case p_que
    when 'reglas' then (select concat_ws('|', horas_aviso, dias_recuperar, max_por_mes) from estudios where id = e)
    when 'pausa' then coalesce((select cobra_pausa from cobros where estudio_id = e), true)::text
    when 'ven' then coalesce((select concat_ws('|', alumna_ve::text, coalesce(alias, '')) from cobros where estudio_id = e), 'true|')
    when 'plan' then (select concat_ws('|', nombre, coalesce(descripcion, ''), coalesce(veces::text, ''), coalesce(clases::text, ''), precio_en(planes, hoy()), coalesce(sueltas::text, ''), coalesce(dias::text, ''),
        case when precio_desde > hoy() then precio_nuevo || ' ' || precio_desde else '' end)
      from planes where id = p_id and estudio_id = e)
    when 'pagina' then coalesce((select concat_ws('|', publicada::text, coalesce(descripcion, ''), coalesce(direccion, ''), coalesce(whatsapp, ''), color, con_precios::text)
      from paginas where estudio_id = e), 'false||||#2b4c8c|false')
    when 'prueba' then coalesce((select concat_ws('|', prueba::text, coalesce(prueba_detalle, '')) from paginas where estudio_id = e), 'false|')
    when 'alumna' then (select concat_ws('|', a.nombre, coalesce(t.telefono, '')) from alumnas a left join contactos t on t.alumna_id = a.id where a.id = p_id and a.estudio_id = e)
    when 'baja' then coalesce((select dia_de(pedida)::text from bajas where alumna_id = p_id and estudio_id = e), '')
    when 'plan_alumna' then coalesce((select plan_id::text from planes_alumna where alumna_id = p_id and estudio_id = e), '')
    when 'vuelta' then coalesce((select p.vuelve::text from pausas p join alumnas a on a.id = p.alumna_id where a.id = p_id and a.estudio_id = e and p.vuelve > hoy()), '')
    when 'sueltas' then (select count(*)::text from recuperaciones r where r.alumna_id = p_id and r.estudio_id = e and r.usada_en is null and r.cuota_id is not null
      and r.vence >= hoy() - 31 and vence_real(r.estudio_id, r.vence) >= hoy())
    when 'cuota' then (select monto::text from cuotas where id = p_id and estudio_id = e)
    when 'precio' then (select precio::text from planes where id = p_id and estudio_id = e)
    when 'horario' then (select concat_ws('|', dia, to_char(hora, 'HH24:MI'), profe_id, cupo) from horarios where id = p_id and estudio_id = e)
    when 'profe' then (select profe_id::text from clases where id = p_id and estudio_id = e)
    when 'frase' then coalesce((select x.frase from fichas_profe x join miembros m on m.id = x.miembro_id where m.id = p_id and m.estudio_id = e), '')
    when 'llevar' then coalesce((select que_llevar from estudios where id = e), '')
    when 'pregunta' then (select concat_ws('|', pregunta, respuesta) from preguntas where id = p_id and estudio_id = e) end into ahora;
  if p_antes is not null and ahora <> p_antes then
    if p_que = 'sueltas' then
      raise exception 'Cambiaron sus clases sueltas y no cargamos esta venta. Fijate si ya está antes de venderla de nuevo.' using errcode = 'HC001';
    end if;
    raise exception 'Esto cambió en otra pantalla y no guardamos nada. Ahora ves lo último: revisalo y hacé el cambio de nuevo.' using errcode = 'HC001';
  end if;
  return true;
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
    -- Solo si el estudio lo prendió, y solo sí o no: nunca cuántos lugares quedan. Siete días justos traen cada horario una vez.
    'lugares', case when p.con_lugares then coalesce((select json_agg(json_build_object('fecha', x.dia, 'hora', x.hora, 'hay', x.hay) order by x.dia, x.hora) from (
        select dia_de(c.inicio) as dia, to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI') as hora,
          bool_or(c.cancelada is null and (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) < c.cupo) as hay
        from clases c where c.estudio_id = e.id and c.inicio > now() and c.inicio <= now() + interval '7 days'
          and c.cancelada is distinct from 'Horario dado de baja' group by 1, 2) x), '[]') end,
    'planes', case when p.con_precios then (select json_agg(json_build_object('nombre', x.nombre, 'descripcion', x.descripcion, 'precio', precio_en(x, hoy()), 'nuevo', case when x.precio_desde > hoy() then json_build_object('precio', x.precio_nuevo, 'desde', x.precio_desde) end, 'sueltas', x.sueltas, 'dias', x.dias) order by x.veces nulls last, x.clases nulls last, x.sueltas, x.precio)
      from planes x where x.estudio_id = e.id and x.activo and x.visible) end)
  from estudios e join paginas p on p.estudio_id = e.id
  where e.slug = p_slug and (p.publicada or (soy_duena() and e.id = mi_estudio()));
$$;

create or replace function alumna_plan() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); k cobros;
begin
  select * into k from cobros where estudio_id = a.estudio_id;
  if not coalesce(k.alumna_ve, true) then return null; end if;
  return json_build_object(
    'planes', coalesce((select json_agg(json_build_object('nombre', p.nombre, 'descripcion', p.descripcion, 'precio', case when x.plan_id is not null and r.rige > hoy() then p.precio else precio_en(p, hoy()) end,
        'nuevo', case when r.rige > hoy() then json_build_object('precio', p.precio_nuevo, 'desde', r.rige) end, 'sueltas', p.sueltas, 'dias', p.dias, 'suyo', x.plan_id is not null)
        order by p.veces nulls last, p.clases nulls last, p.sueltas, p.precio)
      from planes p left join planes_alumna x on x.plan_id = p.id and x.alumna_id = a.id
        cross join lateral (select case when x.plan_id is not null then precio_rige(a.id, p) else p.precio_desde end as rige) r
      where p.estudio_id = a.estudio_id and ((p.activo and p.visible) or x.plan_id is not null)), '[]'),
    'alias', k.alias,
    'cuotas', coalesce((select json_agg(json_build_object('mes', q.mes, 'suelta', q.suelta, 'plan', q.plan, 'monto', q.monto, 'pagado', pagado(q.id), 'vence', q.vence, 'desde', q.desde,
        -- Por qué no es el precio del plan.
        'porque', case when q.suelta or q.monto = 0 then null when q.a_mano then 'mano' when q.monto < q.base then 'pausa' when q.desde is not null then 'parte'
          when q.mes >= date_trunc('month', hoy()::timestamp) and q.base <> (select case when r.rige > q.mes then z.precio else precio_en(z, q.mes) end
            from planes_alumna y join planes z on z.id = y.plan_id cross join lateral (select precio_rige(a.id, z) as rige) r where y.alumna_id = a.id) then 'antes' end,
        'anulada', q.suelta and q.monto = 0 and not exists (select from recuperaciones r where r.cuota_id = q.id),
        'vencida', q.vence < hoy() and pagado(q.id) < q.monto,
        'pagos', coalesce((select json_agg(json_build_object('monto', p.monto, 'fecha', p.fecha, 'medio', p.medio) order by p.fecha)
          from pagos p where p.cuota_id = q.id and p.anulado is null), '[]')) order by q.mes desc)
      from cuotas q where q.alumna_id = a.id and (q.mes > hoy() - 366 or pagado(q.id) < q.monto)), '[]'));
end $$;

drop function guardar_plan(uuid, text, text, integer, integer, integer, integer, integer);
create function guardar_plan(p_id uuid, p_nombre text, p_descripcion text, p_veces integer, p_precio integer, p_clases integer default null,
  p_sueltas integer default null, p_dias integer default null, p_desde date default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); n text := trim(p_nombre); d text := nullif(trim(p_descripcion), ''); i uuid; q cuotas; nuevo integer;
  v planes; nue planes; ahora integer; desde date; con boolean; pendiente boolean; ve boolean; m1 date := (date_trunc('month', hoy()::timestamp) + interval '1 month')::date;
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
    select * into v from planes where id = p_id and estudio_id = e for update;
    if not found then raise exception 'No encontramos ese plan.'; end if;
    i := v.id;
    ahora := precio_en(v, hoy());
    -- Sin alumnas, o si son clases sueltas, no hay a quién avisarle: rige ya.
    con := v.sueltas is null and exists (select from planes_alumna x join alumnas a on a.id = x.alumna_id where x.plan_id = i and a.activa);
    if con and p_precio <> ahora then
      desde := coalesce(p_desde, case when v.precio_desde > hoy() then v.precio_desde end, m1);
      if desde not in (m1, (m1 + interval '1 month')::date) then
        raise exception 'El precio nuevo puede regir desde el mes que viene o desde el siguiente. Elegí uno.';
      end if;
    end if;
    update planes set nombre = n, descripcion = d, veces = p_veces, clases = p_clases, sueltas = p_sueltas, dias = case when p_sueltas is not null then p_dias end,
      precio = case when con then ahora else p_precio end, precio_nuevo = case when desde is not null then p_precio end, precio_desde = desde
      where id = i returning * into nue;
    -- Las del mes que viene ya pueden estar creadas: si no tienen un pago ni un monto puesto a mano, siguen al precio.
    for q in select c.* from cuotas c join planes_alumna x on x.alumna_id = c.alumna_id and x.plan_id = i
      where c.mes > hoy() and not c.suelta and not c.a_mano and pagado(c.id) = 0 and (c.base <> precio_en(nue, c.mes) or c.plan is distinct from n) loop
      nuevo := con_pausa(q.alumna_id, q.mes, precio_en(nue, q.mes), q.desde);
      update cuotas set base = precio_en(nue, q.mes), plan = n, monto = nuevo where id = q.id;
      if nuevo <> q.monto then
        insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo) values (e, q.id, mi_id(), q.monto, nuevo, 'Cambió el precio del plan');
      end if;
    end loop;
    pendiente := v.precio_desde > hoy();
    if con and (desde is not null or pendiente) and (nue.precio_nuevo, nue.precio_desde) is distinct from (case when pendiente then v.precio_nuevo end, case when pendiente then v.precio_desde end) then
      -- Queda un solo anuncio por plan: el último.
      delete from avisos where estudio_id = e and tipo = 'precio' and datos->>'id' = i::text and (datos->>'rige')::date > hoy();
      ve := coalesce((select alumna_ve from cobros where estudio_id = e), true);
      insert into avisos (estudio_id, alumna_id, tipo, datos)
      select e, a.id, 'precio', json_build_object('id', i, 'plan', n, 'rige', coalesce(desde, v.precio_desde), 'desde', case when desde is not null then precio_rige(a.id, nue) end,
        'antes', case when ve then ahora end, 'ahora', case when ve then p_precio end)
      from planes_alumna x join alumnas a on a.id = x.alumna_id join cuentas_alumna k on k.alumna_id = a.id where x.plan_id = i and a.activa;
    end if;
  end if;
  return i;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function guardar_plan(uuid, text, text, integer, integer, integer, integer, integer, date), precio_en(planes, date), precio_rige(uuid, planes) to hc_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'hc_demo') then
    grant execute on function guardar_plan(uuid, text, text, integer, integer, integer, integer, integer, date) to hc_demo;
  end if;
end $$;
