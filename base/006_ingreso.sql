-- Antes iba en la conexión, pero la conexión compartida de Neon no lo acepta ahí.
alter role hc_auth set search_path = auth;
