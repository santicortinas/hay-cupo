-- El logo y el color de cada estudio también se ven adentro de la app, aunque su página no esté publicada.
set local lock_timeout = '5s';

-- El estudio de quien ingresó: dueña, profe o alumna.
create function estudio_propio() returns uuid language sql stable set search_path = public, pg_temp as $$
  select coalesce(mi_estudio(), (select s.estudio_id from cuentas_alumna s join alumnas a on a.id = s.alumna_id
    where s.usuario_id = current_setting('app.usuario', true) and a.activa));
$$;

create function mi_marca() returns json language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object('color', p.color, 'logo', '/' || e.slug || '/logo?v=' || p.logo_version)
  from paginas p join estudios e on e.id = p.estudio_id where e.id = estudio_propio();
$$;

create or replace function logo_publico(p_slug text, p_version bigint) returns table (logo bytea, tipo text, publicada boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.logo, p.logo_tipo, p.publicada from estudios e join paginas p on p.estudio_id = e.id
  where e.slug = p_slug and p.logo_version = p_version and (p.publicada or e.id = estudio_propio());
$$;

revoke execute on all functions in schema public from public;
grant execute on function mi_marca() to hc_app;
