-- Arreglos de la auditoría intensiva: pantallas viejas, turnos, avisos y cambio de plan.
set local lock_timeout = '5s';

alter table avisos drop constraint avisos_tipo_check,
  add constraint avisos_tipo_check check (tipo in ('cancelada', 'reabierta', 'asignada', 'sacada', 'falta', 'falta_tarde', 'horario_nuevo', 'horario_sacado', 'horario_baja', 'horario_cambio', 'horario_soltada', 'baja', 'resumen'));
-- Los de bajas ya resueltas.
delete from avisos v where v.tipo = 'baja' and not exists (select from bajas b where b.alumna_id = v.sobre);

-- Al cambiar la contraseña, por el camino que sea, dejan de servir los enlaces que se habían pedido.
create function auth.clave_cambiada() returns trigger language plpgsql set search_path = auth, pg_temp as $$
begin
  delete from auth."verification" where "identifier" like 'reset-password:%' and "value" = new."userId";
  return null;
end $$;
create trigger clave_cambiada after update of "password" on auth."account" for each row
  when (new."password" is distinct from old."password") execute function auth.clave_cambiada();

-- La frase la guarda también la profe.
create or replace function sin_cambios(p_que text, p_id uuid, p_antes text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare e uuid := case when p_que = 'frase' then exigir_miembro() else exigir_duena() end; ahora text;
begin
  select case p_que
    when 'reglas' then (select concat_ws('|', horas_aviso, dias_recuperar, max_por_mes) from estudios where id = e)
    when 'pausa' then coalesce((select cobra_pausa from cobros where estudio_id = e), true)::text
    when 'ven' then coalesce((select concat_ws('|', alumna_ve::text, coalesce(alias, '')) from cobros where estudio_id = e), 'true|')
    when 'plan' then (select concat_ws('|', nombre, coalesce(descripcion, ''), coalesce(veces::text, ''), coalesce(clases::text, ''), precio, coalesce(sueltas::text, ''), coalesce(dias::text, ''))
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
    when 'horario' then (select concat_ws('|', dia, to_char(hora, 'HH24:MI'), profe_id, cupo) from horarios where id = p_id and estudio_id = e)
    when 'profe' then (select profe_id::text from clases where id = p_id and estudio_id = e)
    when 'frase' then coalesce((select x.frase from fichas_profe x join miembros m on m.id = x.miembro_id where m.id = p_id and m.estudio_id = e), '')
    when 'llevar' then coalesce((select que_llevar from estudios where id = e), '')
    when 'pregunta' then (select concat_ws('|', pregunta, respuesta) from preguntas where id = p_id and estudio_id = e) end into ahora;
  if p_antes is not null and ahora <> p_antes then
    raise exception 'Esto cambió en otra pantalla y no guardamos nada. Ahora ves lo último: revisalo y hacé el cambio de nuevo.' using errcode = 'HC001';
  end if;
  return true;
end $$;

create or replace function poner_fija(p_horario uuid, p_cama integer, p_alumna uuid, p_semanas integer default null) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h horarios; c clases; suyo lugares; otra lugares; k integer; corridas integer := 0; llenas text[] := '{}';
begin
  select * into h from horarios where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  if p_cama is null or p_cama not between 1 and h.cupo then raise exception 'Esa cama no existe en este horario.'; end if;
  if p_semanas not in (1, 2) then raise exception 'Elegí qué semanas viene.'; end if;
  if not exists (select from alumnas where id = p_alumna and estudio_id = e) then raise exception 'Elegí la alumna.'; end if;
  if exists (select from fijas where horario_id = h.id and cama = p_cama and (semanas is null or p_semanas is null or semanas = p_semanas)) then
    raise exception 'Esa cama ya tiene alumna fija.';
  end if;
  if exists (select from fijas where horario_id = h.id and alumna_id = p_alumna) then
    raise exception 'Esa alumna ya tiene cama en este horario.';
  end if;
  -- También las canceladas: si se vuelven a abrir, lo reservado con un plan sigue ahí.
  for c in select * from clases x where x.horario_id = h.id and x.inicio > now() and toca(p_semanas, x.inicio)
      and not exists (select from pausas p where p.alumna_id = p_alumna and dia_de(x.inicio) >= p.desde and dia_de(x.inicio) < p.vuelve)
    order by x.inicio loop
    select * into suyo from lugares where clase_id = c.id and alumna_id = p_alumna and falta_avisada is null;
    if suyo.id is not null then
      -- Donde ya venía suelta, ese lugar pasa a ser el fijo y la recuperación le queda para otra clase.
      update recuperaciones set usada_en = null where usada_en = suyo.id;
      update lugares set tipo = 'fija', recuperacion_id = null, cama = 1000 where id = suyo.id;
    end if;
    select * into otra from lugares where clase_id = c.id and cama = p_cama and falta_avisada is null;
    -- Al reabrir, las fijas se arman de nuevo: solo importa lo reservado con un plan.
    if c.cancelada is not null and otra.tipo <> 'plan' then continue; end if;
    if otra.id is not null then
      k := cama_suelta(c, p_cama);
      if k is null then
        llenas := llenas || to_char(dia_de(c.inicio), 'DD/MM');
        continue;
      end if;
      update lugares set cama = k where id = otra.id;
      perform anotar(c.id, otra.alumna_id, 'Pasó a la cama ' || k);
      corridas := corridas + 1;
    end if;
    update lugares set cama = p_cama where id = suyo.id;
  end loop;
  if llenas <> '{}' then
    raise exception 'No se puede: esa cama ya está reservada y no queda otra libre (%). Elegí otra cama.', array_to_string(llenas[1:5], ', ');
  end if;
  insert into fijas (estudio_id, horario_id, alumna_id, cama, semanas) values (e, h.id, p_alumna, p_cama, p_semanas);
  perform congelar(e);
  perform completar(e);
  return corridas;
end $$;

create or replace function reabrir_clase(p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases; usada record; x record; k integer;
begin
  select k.* into c from clases k join horarios h on h.id = k.horario_id
  where k.id = p_clase and k.estudio_id = e and k.cancelada is not null and h.activo;
  if not found then raise exception 'Esa clase no se puede volver a abrir.'; end if;
  if c.inicio <= now() then raise exception 'Esa clase ya pasó.'; end if;
  select a.nombre, k.inicio into usada from recuperaciones r join lugares l on l.id = r.lugar_id
  join alumnas a on a.id = r.alumna_id join lugares u on u.id = r.usada_en join clases k on k.id = u.clase_id
  where l.clase_id = c.id and r.por_cancelacion order by k.inicio limit 1;
  if found then
    raise exception 'No se puede volver a abrir la clase de las %: % ya % otra para recuperarla, el % a las %.%', to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'), usada.nombre,
      case when usada.inicio > now() then 'reservó' else 'usó' end,
      to_char(usada.inicio at time zone 'America/Argentina/Buenos_Aires', 'DD/MM'), to_char(usada.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
      case when usada.inicio > now() then ' Sacala de esa clase y probá de nuevo.' else '' end;
  end if;
  delete from recuperaciones r using lugares l where l.id = r.lugar_id and l.clase_id = c.id and r.por_cancelacion;
  -- Se arma de nuevo con las fijas de hoy, por si algo cambió mientras estaba cancelada.
  delete from lugares where clase_id = c.id and falta_avisada is null and tipo <> 'plan';
  update clases set cancelada = null where id = c.id;
  -- Si se vuelve a cancelar, no hay que avisarles a las de esta vez.
  update cambios set que = 'Recuperación quitada' where clase_id = c.id and que = 'Recuperación suelta por cancelar la clase';
  -- Quien había avisado tarde a su recuperación la vuelve a perder: la clase al final se da.
  update recuperaciones r set usada_en = l.id from lugares l
  where l.clase_id = c.id and l.tipo = 'recupera' and l.a_tiempo = false and r.id = l.recuperacion_id and r.usada_en is null;
  perform completar(e);
  -- Si mientras tanto se sacaron camas, quien quedó en una que ya no existe pasa a otra.
  for x in select l.id, l.alumna_id, a.nombre from lugares l join alumnas a on a.id = l.alumna_id
      where l.clase_id = c.id and l.falta_avisada is null and l.cama > c.cupo loop
    k := cama_suelta(c);
    if k is null then raise exception 'No se puede volver a abrir: ahora ese horario tiene menos camas y no queda lugar para %. Sumale una cama y probá de nuevo.', x.nombre; end if;
    update lugares set cama = k where id = x.id;
    perform anotar(c.id, x.alumna_id, 'Pasó a la cama ' || k);
  end loop;
end $$;

create or replace function quitar_falta(p_lugar uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_miembro(); l lugares; c clases; r recuperaciones; k integer;
begin
  select * into l from lugares where id = p_lugar and estudio_id = e and falta_avisada is not null;
  select * into c from clases where id = l.clase_id and (soy_duena() or profe_id = mi_id());
  if not found then raise exception 'No encontramos esa falta.' using errcode = 'HC001'; end if;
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
    if r.id is null then raise exception 'La clase con la que venía ya no está: se quitó la falta que se la había dado.'; end if;
    if r.usada_en <> l.id then perform falta_usada(); end if;
    update recuperaciones set usada_en = l.id where id = r.id;
  end if;
  perform anotar(c.id, l.alumna_id, 'Falta quitada');
  update lugares set falta_avisada = null, a_tiempo = null, cubierta = false, cama = k where id = l.id;
  return k;
end $$;

create or replace function cancelar_clase(p_clase uuid, p_motivo text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); c clases; m text := btrim(coalesce(p_motivo, '')); limite date; n integer;
begin
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  -- Ese texto marca las clases de un horario que ya no existe.
  if lower(m) = 'horario dado de baja' then raise exception 'Escribí otro motivo, por ejemplo «Ese día no hay clase».'; end if;
  select * into c from clases where id = p_clase and estudio_id = e;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  if c.cancelada is not null then raise exception 'Esa clase ya estaba cancelada.' using errcode = 'HC001'; end if;
  if c.inicio <= now() then raise exception 'Esa clase ya empezó.'; end if;
  select dia_de(c.inicio) + dias_recuperar into limite from estudios where id = e;
  update clases set cancelada = m where id = c.id;
  -- Se compara sin los días de una pausa en curso: congelar, más abajo, los vuelve a sumar una sola vez.
  update recuperaciones r set usada_en = null, pausa_id = null, vence = greatest(limite,
    r.vence - coalesce((select p.vuelve - p.desde from pausas p where p.id = r.pausa_id and p.vuelve > hoy()), 0))
  from lugares l where r.usada_en = l.id and l.clase_id = c.id;
  delete from lugares where clase_id = c.id and tipo = 'recupera' and falta_avisada is null;
  insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence, por_cancelacion)
  select e, l.alumna_id, l.id, limite, true from lugares l
  where l.clase_id = c.id and l.tipo = 'fija' and not exists (select from recuperaciones r where r.lugar_id = l.id);
  get diagnostics n = row_count;
  perform congelar(e);
  return n;
end $$;

create or replace function anular_pago(p_pago uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m text := btrim(coalesce(p_motivo, '')); q uuid;
begin
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  update pagos set anulado = now(), anulado_por = mi_id(), motivo = m where id = p_pago and estudio_id = e and anulado is null
  returning cuota_id into q;
  if not found then raise exception 'No encontramos ese pago, o ya estaba anulado.' using errcode = 'HC001'; end if;
  -- Si una pausa no la había tocado porque estaba paga, ahora sí.
  perform ajustar_cuotas(alumna_id) from cuotas where id = q;
end $$;

create or replace function anular_sueltas(p_cuota uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); q cuotas;
begin
  select * into q from cuotas where id = p_cuota and estudio_id = e and suelta;
  -- Si se borró a la alumna no quedan clases, pero puede quedar la deuda.
  if not found or (q.monto = 0 and not exists (select from recuperaciones where cuota_id = p_cuota)) then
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
  insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo) values (e, q.id, mi_id(), q.monto, p_monto, m);
end $$;

create or replace function alumna_opinar(p_lugar uuid, p_puntaje integer, p_texto text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  if p_puntaje is null or p_puntaje not between 1 and 5 then raise exception 'Elegí cómo estuvo la clase.'; end if;
  if length(p_texto) > 300 then raise exception 'Escribilo más corto: hasta 300 letras.'; end if;
  perform from lugares l join clases c on c.id = l.clase_id where l.id = p_lugar and l.alumna_id = a.id and l.falta_avisada is null
    and c.cancelada is null and c.inicio between now() - interval '8 days' and now() - interval '1 hour';
  if not found then raise exception 'No encontramos esa clase.'; end if;
  insert into opiniones (lugar_id, estudio_id, puntaje, texto) values (p_lugar, a.estudio_id, p_puntaje, nullif(btrim(p_texto), '')) on conflict do nothing;
  if not found then raise exception 'Ya opinaste de esa clase.'; end if;
end $$;

create or replace function descartar_baja(p_alumna uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  delete from bajas where alumna_id = p_alumna and estudio_id = e;
  if not found then raise exception 'Ese pedido ya no está.' using errcode = 'HC001'; end if;
  delete from avisos where tipo = 'baja' and sobre = p_alumna;
end $$;

create or replace function borrada_sin_acceso() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  delete from accesos where alumna_id = new.id;
  delete from cuentas_alumna where alumna_id = new.id;
  delete from bajas where alumna_id = new.id;
  delete from avisos where tipo = 'baja' and sobre = new.id;
  delete from alertas where alumna_id = new.id;
  delete from opiniones o using lugares l where l.id = o.lugar_id and l.alumna_id = new.id;
  return null;
end $$;

create or replace function falta_cargada(p_recuperacion uuid, p_lugar uuid) returns json
language sql volatile security definer set search_path = public, pg_temp as $$
  select json_build_object('tipo', case when (select r.cuota_id is not null from recuperaciones r where r.id = l.recuperacion_id) then 'suelta' else l.tipo end, 'aTiempo', coalesce(l.a_tiempo, p_recuperacion is not null))
  from lugares l where l.id = p_lugar and l.estudio_id = mi_estudio();
$$;

create or replace function sacar_profe(p_profe uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); cuales text[];
begin
  select array_agg((array['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'])[dia] || to_char(hora, ' HH24:MI') order by dia, hora) into cuales
  from horarios where profe_id = p_profe and estudio_id = e and activo;
  if cuales is null then
    select array_agg('el ' || to_char(inicio at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI') order by inicio) into cuales
    from clases where profe_id = p_profe and estudio_id = e and inicio > now() and cancelada is null;
  end if;
  if cuales is not null then
    raise exception 'Todavía tiene clases a cargo: %. Pasáselas a otra profe primero.', array_to_string(cuales[1:4], ', ') || case when cardinality(cuales) > 4 then ' y ' || cardinality(cuales) - 4 || ' más' else '' end;
  end if;
  update miembros set activo = false, usuario_id = null where id = p_profe and estudio_id = e and rol = 'profe' and activo;
  if not found then raise exception 'No encontramos a esa profe.'; end if;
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
        'anulada', q.suelta and q.monto = 0 and not exists (select from recuperaciones r where r.cuota_id = q.id),
        'vencida', q.vence < hoy() and pagado(q.id) < q.monto,
        'pagos', coalesce((select json_agg(json_build_object('monto', p.monto, 'fecha', p.fecha, 'medio', p.medio) order by p.fecha)
          from pagos p where p.cuota_id = q.id and p.anulado is null), '[]')) order by q.mes desc)
      from cuotas q where q.alumna_id = a.id and (q.mes > hoy() - 366 or pagado(q.id) < q.monto)), '[]'));
end $$;

-- Cambia el día o la hora: les avisa a las fijas, y a quien tenía una clase suelta ahí y la pierde.
create or replace function horario_avisa() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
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
  if tg_op = 'UPDATE' and new.activo and old.activo and (new.dia <> old.dia or new.hora <> old.hora) then
    insert into avisos (estudio_id, alumna_id, tipo, horario_id, dia, hora)
    select new.estudio_id, x.alumna_id, 'horario_cambio', new.id, old.dia, old.hora
    from cuentas_alumna x join fijas f on f.alumna_id = x.alumna_id where f.horario_id = new.id;
  end if;
  return null;
end $$;

create or replace function cambiar_horario(p_horario uuid, p_dia integer, p_hora time, p_profe uuid, p_cupo integer) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h horarios; ocupada integer; soltadas integer := 0;
begin
  select * into h from horarios where id = p_horario and estudio_id = e and activo;
  if not found then raise exception 'No encontramos ese horario.'; end if;
  if p_dia is null or p_dia not between 1 and 7 or p_hora is null then raise exception 'Elegí el día y la hora.'; end if;
  if p_cupo is null or p_cupo not between 1 and 30 then raise exception 'Las camas tienen que ser entre 1 y 30.'; end if;
  if not exists (select from miembros where id = p_profe and estudio_id = e and activo) then raise exception 'Elegí la profe.'; end if;
  if exists (select from horarios where estudio_id = e and dia = p_dia and hora = p_hora and activo and id <> h.id) then
    raise exception 'Ya hay una clase ese día a esa hora.';
  end if;
  if h.dia <> p_dia or h.hora <> p_hora then
    soltadas := (select count(distinct l.alumna_id) from lugares l join clases c on c.id = l.clase_id
      where l.tipo <> 'fija' and l.falta_avisada is null and c.horario_id = h.id and c.inicio > now() and c.cancelada is null);
    insert into avisos (estudio_id, alumna_id, tipo, horario_id, dia, hora)
    select distinct e, x.alumna_id, 'horario_soltada', h.id, h.dia, h.hora
    from lugares l join clases c on c.id = l.clase_id join cuentas_alumna x on x.alumna_id = l.alumna_id
    where l.tipo <> 'fija' and l.falta_avisada is null and c.horario_id = h.id and c.inicio > now() and c.cancelada is null;
    -- Quien recuperaba eligió esa fecha y hora: no se la muda, su recuperación vuelve a estar disponible.
    update recuperaciones r set usada_en = null from lugares l join clases c on c.id = l.clase_id
    where r.usada_en = l.id and l.falta_avisada is null and c.horario_id = h.id and c.inicio > now() and c.cancelada is null;
    delete from lugares l using clases c where c.id = l.clase_id and c.horario_id = h.id and c.inicio > now()
      and c.cancelada is null and l.tipo <> 'fija' and l.falta_avisada is null;
    update clases c set inicio = x.inicio
    from (select k.id, (date_trunc('week', dia_de(k.inicio)::timestamp) + make_interval(days => p_dia - 1) + p_hora)
            at time zone 'America/Argentina/Buenos_Aires' as inicio
          from clases k where k.horario_id = h.id and k.inicio > now() and k.cancelada is null) x
    where c.id = x.id and x.inicio > now()
      and not exists (select from clases o where o.estudio_id = e and o.inicio = x.inicio and o.horario_id <> h.id
        and o.cancelada is distinct from 'Horario dado de baja');
  end if;
  select max(cama) into ocupada from (
    select cama from fijas where horario_id = h.id
    union all
    select l.cama from lugares l join clases c on c.id = l.clase_id
    where c.horario_id = h.id and c.inicio > now() and c.cancelada is null and l.falta_avisada is null) x;
  if ocupada > p_cupo then raise exception 'La cama % está ocupada. Liberala antes de sacar camas.', ocupada; end if;
  update horarios set dia = p_dia, hora = p_hora, profe_id = p_profe, cupo = p_cupo where id = h.id;
  update clases set cupo = p_cupo, profe_id = case when profe_id = h.profe_id then p_profe else profe_id end
  where horario_id = h.id and inicio > now();
  perform congelar(e);
  perform completar(e);
  return soltadas;
end $$;

-- Lo mismo, y dice a quiénes hay que escribirles.
create function horario_cambiado(p_horario uuid, p_dia integer, p_hora time, p_profe uuid, p_cupo integer) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); movido boolean; fijas_ json; sueltas_ json;
begin
  select dia <> p_dia or hora <> p_hora into movido from horarios where id = p_horario and estudio_id = e;
  if movido then
    select json_agg(a.nombre order by a.nombre) into fijas_ from fijas f join alumnas a on a.id = f.alumna_id where f.horario_id = p_horario;
    select json_agg(distinct a.nombre) into sueltas_ from lugares l join clases c on c.id = l.clase_id join alumnas a on a.id = l.alumna_id
    where c.horario_id = p_horario and l.tipo <> 'fija' and l.falta_avisada is null and c.inicio > now() and c.cancelada is null;
  end if;
  perform cambiar_horario(p_horario, p_dia, p_hora, p_profe, p_cupo);
  return json_build_object('fijas', coalesce(fijas_, '[]'), 'sueltas', coalesce(sueltas_, '[]'));
end $$;

-- Si el plan nuevo es más caro, la diferencia se suma a las cuotas ya creadas: con lo que pagó por uno chico no se usa uno grande.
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
    values (e, p_alumna, m, p_monto, p_monto, greatest(m + 9, hoy()), p.nombre, case when p_monto <> p.precio then hoy() end,
      -- Si ya tenía una pausa este mes, el monto lo eligió la dueña sabiéndolo: no se descuenta de nuevo.
      exists (select from pausas x where x.alumna_id = p_alumna and x.desde < (m + interval '1 month')::date and x.vuelve > hoy()));
  end if;
  if antes is not distinct from p.id then return; end if;
  for q in select * from cuotas where alumna_id = p_alumna and mes >= m and not suelta and plan is distinct from p.nombre loop
    completo := p.precio;
    -- Empezó a mitad de mes: la parte que le toca. Un plan por mes va entero, porque puede usar todas las clases.
    if q.desde is not null and p.clases is null then
      completo := greatest(100, round(p.precio::numeric * ((q.mes + interval '1 month')::date - q.desde) / ((q.mes + interval '1 month')::date - q.mes), -2));
    end if;
    continue when completo <= q.base;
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

-- Lo mismo, y cuenta cómo quedaron las cuotas ya creadas.
create function plan_puesto(p_alumna uuid, p_plan uuid, p_monto integer) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; antes jsonb;
begin
  select coalesce(jsonb_object_agg(id, monto), '{}') into antes from cuotas where alumna_id = p_alumna and estudio_id = e and mes >= m and not suelta;
  perform poner_plan(p_alumna, p_plan, p_monto);
  return json_build_object('exige', exige_pago(e), 'cuotas', coalesce((
    select json_agg(json_build_object('mes', q.mes, 'monto', q.monto, 'debe', q.monto - pagado(q.id), 'antes', (antes ->> q.id::text)::int,
      'precio', (select precio from planes where id = p_plan)) order by q.mes)
    from cuotas q where q.alumna_id = p_alumna and q.estudio_id = e and q.mes >= m and not q.suelta and antes ? q.id::text), '[]'));
end $$;

revoke execute on all functions in schema public from public;
revoke execute on function auth.clave_cambiada() from public;
grant execute on function horario_cambiado(uuid, integer, time, uuid, integer), plan_puesto(uuid, uuid, integer) to hc_app;
