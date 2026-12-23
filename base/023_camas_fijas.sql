-- La cama fija no se mueve: la suelta ocupa lo que queda. Y una fija puede venir dos semanas por mes.
set local lock_timeout = '5s';

-- null: todas las semanas. 1: la 1ª y la 3ª del mes. 2: la 2ª y la 4ª. La quinta queda libre.
alter table fijas add column semanas smallint check (semanas in (1, 2)), drop constraint fijas_horario_id_cama_key;
-- Que «todas» no conviva con otra lo mira poner_fija, con el estudio trabado.
create unique index una_fija_por_cama on fijas (horario_id, cama, coalesce(semanas, 0));

create function toca(p_semanas integer, p_inicio timestamptz) returns boolean language sql stable set search_path = public, pg_temp as $$
  select p_semanas is null or (n <= 4 and n % 2 = p_semanas % 2)
  from (select (extract(day from dia_de(p_inicio))::int + 6) / 7 as n) x;
$$;

-- La primera cama libre, dejando para el final las que tienen una fija que ese día no viene: así, si vuelve, la encuentra.
create function cama_suelta(c clases, p_menos integer default 0) returns integer language sql stable set search_path = public, pg_temp as $$
  select n from generate_series(1, c.cupo) n
  where n <> p_menos and not exists (select from lugares o where o.clase_id = c.id and o.cama = n and o.falta_avisada is null)
  order by exists (select from fijas f where f.horario_id = c.horario_id and f.cama = n and toca(f.semanas, c.inicio)), n limit 1;
$$;

-- Los días en que otra ya cubrió su lugar mientras no venía. null: ninguno.
drop function sin_lugar(uuid);
create function dias_cubiertos(p_alumna uuid) returns text language sql stable set search_path = public, pg_temp as $$
  select string_agg(to_char(dia_de(c.inicio), 'DD/MM'), ', ' order by c.inicio) from fijas f join clases c on c.horario_id = f.horario_id
  where f.alumna_id = p_alumna and c.inicio > now() and c.cancelada is null and toca(f.semanas, c.inicio)
    and not exists (select from lugares l where l.clase_id = c.id and l.alumna_id = p_alumna)
    and not exists (select from pausas p where p.alumna_id = p_alumna and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve);
$$;

create or replace function completar(e uuid) returns void language sql set search_path = public, pg_temp as $$
  insert into clases (estudio_id, horario_id, inicio, profe_id, cupo)
  select h.estudio_id, h.id, x.inicio, h.profe_id, h.cupo
  from estudios s
  join horarios h on h.estudio_id = s.id and h.activo
  cross join lateral generate_series(hoy()::timestamp, s.clases_hasta::timestamp, interval '1 day') d
  cross join lateral (select (d + h.hora) at time zone 'America/Argentina/Buenos_Aires' as inicio) x
  where s.id = e and extract(isodow from d) = h.dia and x.inicio > now()
    and not exists (select from clases c where c.horario_id = h.id
      and date_trunc('week', dia_de(c.inicio)::timestamp) = date_trunc('week', d))
    and not exists (select from clases c where c.estudio_id = e and c.inicio = x.inicio
      and c.cancelada is distinct from 'Horario dado de baja')
  on conflict do nothing;

  delete from lugares l using clases c, pausas p
  where c.id = l.clase_id and c.estudio_id = e and c.inicio > now() and c.cancelada is null
    and l.tipo <> 'recupera' and l.falta_avisada is null and p.alumna_id = l.alumna_id
    and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve
    and not exists (select from recuperaciones r where r.lugar_id = l.id);

  -- Al mudar un horario de día, la fecha puede pasar a otra semana del mes.
  delete from lugares l using clases c, fijas f
  where c.id = l.clase_id and c.estudio_id = e and c.inicio > now() and c.cancelada is null
    and l.tipo = 'fija' and l.falta_avisada is null and f.horario_id = c.horario_id and f.alumna_id = l.alumna_id
    and not toca(f.semanas, c.inicio) and not exists (select from recuperaciones r where r.lugar_id = l.id);

  -- Si otra ya tomó la cama mientras la fija no venía, se la queda ese día.
  insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo)
  select c.estudio_id, c.id, f.alumna_id, f.cama, 'fija'
  from clases c join fijas f on f.horario_id = c.horario_id
  where c.estudio_id = e and c.inicio > now() and c.cancelada is null and f.cama <= c.cupo and toca(f.semanas, c.inicio)
    and not exists (select from pausas p where p.alumna_id = f.alumna_id
      and dia_de(c.inicio) >= p.desde and dia_de(c.inicio) < p.vuelve)
  on conflict do nothing;
$$;

-- Devuelve en cuántas clases hubo que correr a una suelta a otra cama.
drop function poner_fija(uuid, integer, uuid);
create function poner_fija(p_horario uuid, p_cama integer, p_alumna uuid, p_semanas integer default null) returns integer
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

-- Devuelve los días que ya cubrió otra.
drop function cambiar_vuelta(uuid, date);
create function cambiar_vuelta(p_alumna uuid, p_vuelve date) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); p pausas; v date;
begin
  select * into p from pausas where alumna_id = p_alumna and estudio_id = e and vuelve > hoy();
  if not found then raise exception 'Esa alumna no está en pausa.'; end if;
  if p_vuelve is null or p_vuelve < hoy() then raise exception 'Puede volver hoy o más adelante.'; end if;
  if p_vuelve > p.desde + 366 then raise exception 'La pausa puede durar un año como máximo.'; end if;
  v := greatest(p_vuelve, p.desde);
  update recuperaciones set vence = vence + (v - p.vuelve) where pausa_id = p.id;
  if v = p.desde then
    delete from pausas where id = p.id;
  else
    update pausas set vuelve = v where id = p.id;
    perform vaciar(p_alumna, p.desde, v);
    perform congelar(e);
  end if;
  perform completar(e);
  return dias_cubiertos(p_alumna);
end $$;

-- Desde acá ya existía: cambia solo qué cama toca.
create or replace function reservar(r recuperaciones, c clases, p_cama integer) returns integer
language plpgsql set search_path = public, pg_temp as $$
declare k integer; nuevo uuid; motivo text := traba(r, c);
begin
  if motivo is not null then raise exception '%', motivo; end if;
  k := case when p_cama is null then cama_suelta(c)
    when p_cama between 1 and c.cupo and not exists (select from lugares o where o.clase_id = c.id and o.cama = p_cama and o.falta_avisada is null) then p_cama end;
  if k is null then raise exception 'Esa cama se acaba de ocupar. Elegí otra.'; end if;
  insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, recuperacion_id)
  values (c.estudio_id, c.id, r.alumna_id, k, 'recupera', r.id) returning id into nuevo;
  update recuperaciones set usada_en = nuevo where id = r.id;
  delete from alertas where clase_id = c.id and alumna_id = r.alumna_id;
  return k;
end $$;

create or replace function reservar_plan(p_alumna uuid, c clases, p_cama integer) returns integer
language plpgsql set search_path = public, pg_temp as $$
declare k integer; motivo text := traba_plan(p_alumna, c);
begin
  if motivo is not null then raise exception '%', motivo; end if;
  k := case when p_cama is null then cama_suelta(c)
    when p_cama between 1 and c.cupo and not exists (select from lugares o where o.clase_id = c.id and o.cama = p_cama and o.falta_avisada is null) then p_cama end;
  if k is null then raise exception 'Esa cama se acaba de ocupar. Elegí otra.'; end if;
  insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) values (c.estudio_id, c.id, p_alumna, k, 'plan');
  delete from alertas where clase_id = c.id and alumna_id = p_alumna;
  perform anotar(c.id, p_alumna, 'Clase reservada');
  return k;
end $$;

-- Al final viene, o la falta se cargó por error. La fija vuelve solo si nadie tomó su cama; la suelta, a cualquiera libre.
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
  update lugares set falta_avisada = null, a_tiempo = null, cama = k where id = l.id;
  return k;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function poner_fija(uuid, integer, uuid, integer), cambiar_vuelta(uuid, date) to hc_app;
