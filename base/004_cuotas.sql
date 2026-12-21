-- Etapa 5: precios, cuotas del mes, pagos parciales y su registro.
set local lock_timeout = '5s';

-- Aparte de estudios, porque esa tabla también la ve la profe.
create table cobros (
  estudio_id uuid primary key references estudios (id) on delete cascade,
  -- Por mes, según cuántas veces por semana viene: 1, 2 y 3 o más.
  una integer check (una between 1 and 10000000),
  dos integer check (dos between 1 and 10000000),
  tres integer check (tres between 1 and 10000000),
  cobra_pausa boolean not null default true
);
alter table cobros enable row level security;
create policy ver on cobros for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));

-- base: la cuota sin descontar la pausa. a_mano: la cambió la dueña, y una pausa ya no la toca.
-- Una cuota puede quedar en 0: el mes entero en pausa, o la dueña decidió no cobrarla.
alter table cuotas add column base integer, add column a_mano boolean not null default false,
  drop constraint cuotas_monto_check, add check (monto >= 0);
update cuotas set base = monto;
alter table cuotas alter column base set not null;

-- Un pago no se modifica ni se borra: se anula, con el motivo, y se carga de nuevo.
alter table pagos
  add column cargado_por uuid,
  add column cargado timestamptz not null default now(),
  add column anulado_por uuid,
  add column anulado timestamptz,
  add column motivo text,
  add foreign key (estudio_id, cargado_por) references miembros (estudio_id, id),
  add foreign key (estudio_id, anulado_por) references miembros (estudio_id, id),
  add check ((anulado is null) = (motivo is null) and (anulado is null) = (anulado_por is null));

create table cambios_cuota (
  id bigint generated always as identity primary key,
  estudio_id uuid not null,
  cuota_id uuid not null,
  miembro_id uuid not null,
  antes integer not null,
  despues integer not null,
  motivo text not null,
  cuando timestamptz not null default now(),
  foreign key (estudio_id, cuota_id) references cuotas (estudio_id, id) on delete cascade,
  foreign key (estudio_id, miembro_id) references miembros (estudio_id, id)
);
create index on cambios_cuota (cuota_id);
alter table cambios_cuota enable row level security;
create policy ver on cambios_cuota for select to hc_app
  using ((select soy_duena()) and estudio_id = (select mi_estudio()));
grant select on cobros, cambios_cuota to hc_app;

create function pagado(p_cuota uuid) returns integer language sql stable set search_path = public, pg_temp as $$
  select coalesce(sum(monto), 0)::int from pagos where cuota_id = p_cuota and anulado is null;
$$;

-- Lo que paga ese mes si el estudio no cobra los días en pausa.
-- El filter hace falta: least y greatest saltean los null, y sin pausa daría el mes entero.
create function con_pausa(p_alumna uuid, p_mes date, p_base integer) returns integer
language sql stable set search_path = public, pg_temp as $$
  select round(p_base * (1 - coalesce(sum(least(p.vuelve, m.fin) - greatest(p.desde, p_mes)) filter (where p.id is not null), 0)::numeric / (m.fin - p_mes)))::int
  from (select (p_mes + interval '1 month')::date as fin) m
  left join pausas p on p.alumna_id = p_alumna and p.desde < m.fin and p.vuelve > p_mes
  group by m.fin;
$$;

-- Una pausa puede llegar, cambiar o terminar con la cuota ya creada. Si ya pagó más de lo que quedaría, no se toca:
-- devolver plata lo decide la dueña.
create function ajustar_cuotas(a uuid) returns void language plpgsql set search_path = public, pg_temp as $$
declare q record;
begin
  if not exists (select from alumnas where id = a and activa) then return; end if;
  for q in
    select c.*, case when k.cobra_pausa then c.base else con_pausa(a, c.mes, c.base) end as nuevo
    from cuotas c join cobros k on k.estudio_id = c.estudio_id
    where c.alumna_id = a and not c.a_mano and c.mes >= date_trunc('month', hoy()::timestamp)::date
  loop
    if q.nuevo <> q.monto and q.nuevo >= pagado(q.id) then
      update cuotas set monto = q.nuevo where id = q.id;
      insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo)
      values (q.estudio_id, q.id, mi_id(), q.monto, q.nuevo, 'Cambió su pausa');
    end if;
  end loop;
end $$;

create function pausa_en_cuotas() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  perform ajustar_cuotas(coalesce(new.alumna_id, old.alumna_id));
  return null;
end $$;
create trigger pausa_en_cuotas after insert or update or delete on pausas
  for each row execute function pausa_en_cuotas();

-- Una alumna borrada no debe los meses que todavía no empezaron. Lo que ya debía, queda.
create function borrada_en_cuotas() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  with q as (
    select * from cuotas where alumna_id = new.id and mes > hoy() and monto > 0 and pagado(id) = 0),
  hecho as (update cuotas set monto = 0, a_mano = true where id in (select id from q))
  insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo)
  select estudio_id, id, mi_id(), monto, 0, 'Se borró a la alumna' from q;
  return null;
end $$;
create trigger borrada_en_cuotas after update of activa on alumnas
  for each row when (old.activa and not new.activa) execute function borrada_en_cuotas();

-- Lo que la app puede ejecutar.

-- Los precios valen para las cuotas que se creen desde ahora.
create function guardar_cobros(p_una integer, p_dos integer, p_tres integer, p_cobra_pausa boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  if exists (select from unnest(array[p_una, p_dos, p_tres]) x where x not between 1 and 10000000) then
    raise exception 'Cada precio puede ser de $1 a $10.000.000.';
  end if;
  if p_cobra_pausa is null then raise exception 'Elegí si se paga durante la pausa.'; end if;
  insert into cobros values (e, p_una, p_dos, p_tres, p_cobra_pausa)
  on conflict (estudio_id) do update set una = excluded.una, dos = excluded.dos, tres = excluded.tres, cobra_pausa = excluded.cobra_pausa;
end $$;

-- Crea las que falten de este mes o del que viene. Se puede repetir: no duplica ni cambia las que ya están.
create function crear_cuotas(p_mes date) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m date := date_trunc('month', hoy()::timestamp)::date; k cobros; falta integer; quienes uuid[]; precios integer[]; n integer;
begin
  if p_mes is null or p_mes not in (m, (m + interval '1 month')::date) then
    raise exception 'Se pueden crear las cuotas de este mes o del que viene.';
  end if;
  select * into k from cobros where estudio_id = e;
  -- El precio que le toca a cada alumna con horario fijo que todavía no tiene cuota.
  with x as (
    select a.id, least(count(*), 3)::int as veces from alumnas a join fijas f on f.alumna_id = a.id
    where a.estudio_id = e and a.activa and not exists (select from cuotas q where q.alumna_id = a.id and q.mes = p_mes)
    group by a.id)
  select min(veces) filter (where (array[k.una, k.dos, k.tres])[veces] is null),
    array_agg(id), array_agg((array[k.una, k.dos, k.tres])[veces]) into falta, quienes, precios from x;
  if falta is not null then
    raise exception 'Cargá en Ajustes el precio de %.', (array['1 vez por semana', '2 veces por semana', '3 veces por semana o más'])[falta];
  end if;
  insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence)
  select e, x.id, p_mes, x.precio, case when k.cobra_pausa then x.precio else con_pausa(x.id, p_mes, x.precio) end,
    -- Quien empieza después del 10 no nace vencida.
    greatest(p_mes + 9, hoy())
  from unnest(quienes, precios) x (id, precio);
  get diagnostics n = row_count;
  return n;
end $$;

-- Devuelve lo que queda por pagar.
create function cargar_pago(p_cuota uuid, p_monto integer, p_fecha date, p_medio text) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); q cuotas; resta integer;
begin
  select * into q from cuotas where id = p_cuota and estudio_id = e;
  if not found then raise exception 'No encontramos esa cuota.'; end if;
  resta := q.monto - pagado(q.id);
  if resta <= 0 then raise exception 'Esta cuota ya está paga.'; end if;
  if p_monto is null or p_monto < 1 then raise exception 'Escribí cuánto pagó.'; end if;
  if p_monto > resta then raise exception 'Es más de lo que debe: le quedan $% por pagar.', replace(to_char(resta, 'FM99,999,999'), ',', '.'); end if;
  if p_fecha is null or p_fecha > hoy() or p_fecha < hoy() - 366 then
    raise exception 'Revisá la fecha: tiene que ser de hoy o anterior, hasta un año atrás.';
  end if;
  if p_medio is null or p_medio not in ('efectivo', 'transferencia', 'tarjeta') then raise exception 'Elegí cómo pagó.'; end if;
  insert into pagos (estudio_id, cuota_id, monto, fecha, medio, cargado_por) values (e, q.id, p_monto, p_fecha, p_medio, mi_id());
  return resta - p_monto;
end $$;

create function anular_pago(p_pago uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); m text := btrim(coalesce(p_motivo, '')); q uuid;
begin
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  update pagos set anulado = now(), anulado_por = mi_id(), motivo = m where id = p_pago and estudio_id = e and anulado is null
  returning cuota_id into q;
  if not found then raise exception 'No encontramos ese pago, o ya estaba anulado.'; end if;
  -- Si una pausa no la había tocado porque estaba paga, ahora sí.
  perform ajustar_cuotas(alumna_id) from cuotas where id = q;
end $$;

-- Un descuento, un arreglo o no cobrarla (0). Queda fija: una pausa posterior no la cambia.
create function cambiar_cuota(p_cuota uuid, p_monto integer, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena(); q cuotas; m text := btrim(coalesce(p_motivo, ''));
begin
  select * into q from cuotas where id = p_cuota and estudio_id = e;
  if not found then raise exception 'No encontramos esa cuota.'; end if;
  if p_monto is null or p_monto not between 0 and 10000000 then raise exception 'La cuota puede ser de $0 a $10.000.000.'; end if;
  if length(m) not between 1 and 80 then raise exception 'Escribí el motivo, con 80 letras como máximo.'; end if;
  if p_monto < pagado(q.id) then raise exception 'Ya pagó más que eso. Anulá el pago primero.'; end if;
  if p_monto = q.monto then raise exception 'La cuota ya es de ese monto.'; end if;
  update cuotas set monto = p_monto, a_mano = true where id = q.id;
  insert into cambios_cuota (estudio_id, cuota_id, miembro_id, antes, despues, motivo) values (e, q.id, mi_id(), q.monto, p_monto, m);
end $$;

revoke execute on all functions in schema public from public;
grant execute on function pagado(uuid), guardar_cobros(integer, integer, integer, boolean), crear_cuotas(date),
  cargar_pago(uuid, integer, date, text), anular_pago(uuid, text), cambiar_cuota(uuid, integer, text) to hc_app;
