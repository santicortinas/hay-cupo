-- La alumna cambia una clase por otra en un paso, y la dueña carga varias alumnas juntas desde nuestra plantilla.

-- Avisa y reserva juntas: si la nueva no se puede, la excepción deshace todo y conserva su lugar.
create function alumna_cambiar(p_lugar uuid, p_clase uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); otro boolean;
begin
  select l.tipo = 'plan' and date_trunc('month', dia_de(v.inicio)::timestamp) <> date_trunc('month', dia_de(n.inicio)::timestamp) into otro
  from lugares l join clases v on v.id = l.clase_id join clases n on n.id = p_clase and n.estudio_id = l.estudio_id
  where l.id = p_lugar and l.alumna_id = a.id;
  if not found then raise exception 'No encontramos esa clase.'; end if;
  if otro then raise exception 'Una clase de tu plan se cambia por otra del mismo mes.'; end if;
  if not alumna_falta(p_lugar) then
    raise exception 'Ya pasó el límite para avisar, así que esa clase no se puede cambiar.';
  end if;
  perform alumna_reservar(p_clase);
end $$;

-- Por cuáles la puede cambiar. Prueba soltar el lugar y lo deshace: así valen exactamente las mismas reglas que al reservar.
create function alumna_cambios(p_lugar uuid) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna(); r json; mes text;
begin
  select to_char(dia_de(c.inicio), 'YYYY-MM') into mes from lugares l join clases c on c.id = l.clase_id
  where l.id = p_lugar and l.alumna_id = a.id and l.tipo = 'plan';
  begin
    if alumna_falta(p_lugar) then r := alumna_panel()->'opciones'; end if;
    raise exception using errcode = 'HC002';
  exception when sqlstate 'HC002' then null;
  end;
  return coalesce((select json_agg(o) from json_array_elements(r) o
    where (o->>'libre')::boolean and (mes is null or left(o->>'fecha', 7) = mes)), '[]');
end $$;

-- Todas o ninguna: si una falla, no queda cargada la mitad.
create function cargar_alumnas(p_filas jsonb) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); f record; a uuid; n integer := 0;
begin
  if jsonb_array_length(p_filas) not between 1 and 300 then raise exception 'Se pueden cargar de 1 a 300 alumnas por vez.'; end if;
  for f in select * from jsonb_to_recordset(p_filas) as x(nombre text, telefono text, plan uuid) loop
    begin
      a := guardar_alumna(null, f.nombre, f.telefono);
      -- Sin monto: no le crea la cuota de este mes.
      if f.plan is not null then perform poner_plan(a, f.plan, null); end if;
    exception when raise_exception then
      raise exception '%: %', coalesce(f.nombre, 'Sin nombre'), sqlerrm;
    end;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function alumna_cambiar(uuid, uuid), alumna_cambios(uuid), cargar_alumnas(jsonb) to hc_app;
