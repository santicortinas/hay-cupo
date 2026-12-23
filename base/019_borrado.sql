-- Borrado definitivo, si una alumna pide que saquen sus datos: también se van su nombre y los motivos escritos a mano.
-- Quedan las clases y los montos, sin decir de quién eran.
create function olvidar_alumna(p_alumna uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e uuid := exigir_duena();
begin
  update alumnas set nombre = 'Alumna borrada' where id = p_alumna and estudio_id = e and not activa and nombre <> 'Alumna borrada';
  if not found then raise exception 'No encontramos a esa alumna, o su nombre ya no está.'; end if;
  update pagos p set motivo = 'Motivo borrado' from cuotas q where q.id = p.cuota_id and q.alumna_id = p_alumna and p.anulado is not null;
  update cambios_cuota c set motivo = 'Motivo borrado' from cuotas q where q.id = c.cuota_id and q.alumna_id = p_alumna;
end $$;
revoke execute on function olvidar_alumna(uuid) from public;
grant execute on function olvidar_alumna(uuid) to hc_app;
