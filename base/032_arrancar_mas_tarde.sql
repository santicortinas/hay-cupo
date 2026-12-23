-- Un turno fijo se puede dar aunque alguna fecha esté completa: esos días los cubre otra y a la alumna le queda una clase.
create or replace function poner_fija(p_horario uuid, p_cama integer, p_alumna uuid, p_semanas integer default null) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); h horarios; c clases; suyo lugares; otra lugares; k integer; corridas integer := 0; llenas uuid[] := '{}';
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
        -- Una cancelada no cuenta: si se vuelve a abrir, entra quien tenga lugar.
        if c.cancelada is null then llenas := llenas || c.id; end if;
        continue;
      end if;
      update lugares set cama = k where id = otra.id;
      perform anotar(c.id, otra.alumna_id, 'Pasó a la cama ' || k);
      corridas := corridas + 1;
    end if;
    update lugares set cama = p_cama where id = suyo.id;
  end loop;
  insert into fijas (estudio_id, horario_id, alumna_id, cama, semanas) values (e, h.id, p_alumna, p_cama, p_semanas);
  -- Donde la clase ya está completa no se le quita el lugar a nadie: ese día le queda una clase para acomodarla en otro horario.
  with nuevos as (
    insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, falta_avisada, a_tiempo, cubierta)
    select x.estudio_id, x.id, p_alumna, p_cama, 'fija', now(), true, true from clases x
    where x.id = any (llenas) and not exists (select from lugares l where l.clase_id = x.id and l.alumna_id = p_alumna)
    returning id, clase_id)
  insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence, sin_tope)
  select e, p_alumna, n.id, dia_de(x.inicio) + s.dias_recuperar, true from nuevos n join clases x on x.id = n.clase_id join estudios s on s.id = e;
  perform congelar(e);
  perform completar(e);
  return corridas;
end $$;

-- Como poner_fija, y dice qué días no tiene lugar y cuándo arranca.
create function dar_fija(p_horario uuid, p_cama integer, p_alumna uuid, p_semanas integer default null) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer := poner_fija(p_horario, p_cama, p_alumna, p_semanas);
begin
  return (select json_build_object('corridas', n,
      'llenas', coalesce(json_agg(dia_de(c.inicio) order by c.inicio) filter (where l.cubierta), '[]'),
      'arranca', min(dia_de(c.inicio)) filter (where l.falta_avisada is null))
    from lugares l join clases c on c.id = l.clase_id
    where c.horario_id = p_horario and l.alumna_id = p_alumna and c.inicio > now() and c.cancelada is null);
end $$;

-- Al sacarle el turno fijo, tampoco le quedan las clases dadas por los días que cubría otra, si no las usó.
create or replace function sacar_fija(p_horario uuid, p_alumna uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  delete from fijas where horario_id = p_horario and alumna_id = p_alumna and estudio_id = e;
  if not found then raise exception 'Esa alumna ya no tiene cama en este horario.'; end if;
  delete from recuperaciones r using lugares l, clases c
  where l.id = r.lugar_id and c.id = l.clase_id and c.horario_id = p_horario and l.alumna_id = p_alumna and l.cubierta
    and r.usada_en is null and c.inicio > now();
  delete from lugares l using clases c
  where c.id = l.clase_id and c.horario_id = p_horario and l.alumna_id = p_alumna and l.tipo = 'fija'
    and c.inicio > now() and (l.falta_avisada is null or l.cubierta)
    and not exists (select from recuperaciones r where r.lugar_id = l.id);
end $$;

revoke execute on all functions in schema public from public;
grant execute on function dar_fija(uuid, integer, uuid, integer) to hc_app;
do $$ begin
  if exists (select from pg_roles where rolname = 'hc_demo') then
    grant execute on function dar_fija(uuid, integer, uuid, integer) to hc_demo;
  end if;
end $$;
