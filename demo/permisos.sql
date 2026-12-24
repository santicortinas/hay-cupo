-- Solo en la demo. Un usuario aparte que puede borrar y volver a cargar los datos inventados, y nada más:
-- no lee contraseñas ni sesiones, y no cambia la estructura.
create table demo (dia date not null);
insert into demo values (hoy());
grant select, update on demo to hc_demo;

do $$
declare t text;
begin
  foreach t in array array['estudios', 'miembros', 'alumnas', 'contactos', 'horarios', 'fijas', 'clases', 'lugares', 'recuperaciones', 'cuotas', 'pagos'] loop
    execute format('grant select, insert, update on %I to hc_demo', t);
    execute format('create policy demo on %I to hc_demo using (true) with check (true)', t);
  end loop;
end $$;
-- Vacía todos los estudios con todo lo suyo. Las cuentas quedan.
create function vaciar_demo() returns void language sql security definer set search_path = public, pg_temp as $$
  truncate estudios cascade;
$$;
revoke execute on function vaciar_demo() from public;
grant execute on function vaciar_demo() to hc_demo;
grant execute on function hoy(), mi_id(), pausar_alumna(uuid, date, date), cobrar_pausa(boolean),
  guardar_plan(uuid, text, text, integer, integer, integer, integer, integer, date), poner_plan(uuid, uuid, integer),
  crear_cuotas(date), guardar_pagina(boolean, text, text, text, text, boolean), guardar_plan_alumna(boolean, text),
  guardar_prueba(boolean, text), mostrar_lugares(boolean), guardar_pregunta(uuid, text, text),
  guardar_que_llevar(text), agregar_novedad(text, date), guardar_ficha_profe(uuid, text, bytea, boolean) to hc_demo;

grant usage on schema auth to hc_demo;
grant select ("id", "email") on auth."user" to hc_demo;
-- Las sesiones vencidas de quienes ya se fueron.
grant select ("expiresAt"), delete on auth."session" to hc_demo;
