-- La alumna ve si la clase que canceló la pierde o no: alumna_panel suma sinPerder.
create or replace function alumna_panel() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare a alumnas := soy_alumna();
begin
  perform asegurar(a.estudio_id);
  return (select json_build_object(
    'nombre', a.nombre, 'estudio', s.nombre, 'horas', s.horas_aviso, 'max', s.max_por_mes, 'recuperadas', recuperadas_mes(a.id, hoy()),
    'whatsapp', (select g.whatsapp from paginas g where g.estudio_id = s.id and g.publicada),
    'frenada', exists (select from reservas_frenadas f where f.alumna_id = a.id),
    'plan', (select json_build_object('clases', q.clases, 'usadas', clases_usadas(a.id, hoy()),
        'proximo', clases_usadas(a.id, (date_trunc('month', hoy()::timestamp) + interval '1 month')::date))
      from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null),
    'impago', case when exige_pago(a.estudio_id) then json_build_object(
      'vencida', sin_pagar(a.id, null, null) is not null,
      'este', x.por_mes and not mes_pago(a.id, hoy()),
      'proximo', x.por_mes and not mes_pago(a.id, (hoy() + interval '1 month')::date),
      'sueltas', (select count(*) from recuperaciones r join cuotas q on q.id = r.cuota_id
        where r.alumna_id = a.id and r.usada_en is null and r.vence >= hoy() and pagado(q.id) < q.monto)) end,
    'baja', (select dia_de(b.pedida) from bajas b where b.alumna_id = a.id),
    'pausa', (select json_build_object('desde', p.desde, 'vuelve', p.vuelve) from pausas p where p.alumna_id = a.id and p.vuelve > hoy()),
    'recuperar', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is null and r.vence >= hoy() - 31 and v.vence >= hoy()), '[]'),
    'sueltas', coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r
      cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
      where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is not null and r.vence >= hoy() - 31 and v.vence >= hoy()
        and (not exige_pago(a.estudio_id) or suelta_paga(r.cuota_id))), '[]'),
    'clases', coalesce((select json_agg(json_build_object(
        'lugar', l.id, 'fecha', dia_de(c.inicio), 'hora', to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', m.nombre, 'recupera', l.tipo = 'recupera', 'suelta', exists (select from recuperaciones z where z.id = l.recuperacion_id and z.cuota_id is not null), 'cubierta', l.cubierta, 'delPlan', l.tipo = 'plan', 'cancelada', c.cancelada is not null, 'falta', l.falta_avisada is not null, 'puedeVolver', l.falta_avisada is not null and traba_vuelta(l, c) is null,
        'sinPerder', l.a_tiempo, 'aTiempo', now() <= c.inicio - make_interval(hours => s.horas_aviso)) order by c.inicio)
      from lugares l join clases c on c.id = l.clase_id join miembros m on m.id = c.profe_id
      where l.alumna_id = a.id and c.inicio > now() and (l.tipo <> 'fija' or c.inicio < now() + interval '28 days')
        and c.cancelada is distinct from 'Horario dado de baja'), '[]'),
    'opciones', coalesce((select json_agg(json_build_object(
        'clase', o.id, 'fecha', dia_de(o.inicio), 'hora', to_char(o.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'),
        'profe', o.profe, 'libre', o.libre, 'alerta', exists (select from alertas t where t.clase_id = o.id and t.alumna_id = a.id)) order by o.inicio)
      from (
        select u.id, u.inicio, u.profe, bool_or(u.motivo is null) as libre from (
        select c.id, c.inicio, m.nombre as profe, t.motivo
        from recuperaciones r join clases c on c.estudio_id = r.estudio_id and c.inicio > now() and dia_de(c.inicio) <= r.vence + 31
        join miembros m on m.id = c.profe_id
        cross join lateral (select traba(r, c) as motivo) t
        where r.alumna_id = a.id and r.usada_en is null and r.vence >= hoy() - 31 and sin_pagar(a.id, r.cuota_id, null) is null
        union all
        select c.id, c.inicio, m.nombre, traba_plan(a.id, c)
        from clases c join miembros m on m.id = c.profe_id
        where c.estudio_id = a.estudio_id and c.inicio > now()
          and dia_de(c.inicio) < date_trunc('month', hoy()::timestamp) + interval '2 months' and sin_pagar(a.id, null, dia_de(c.inicio)) is null
          and exists (select from planes_alumna x join planes q on q.id = x.plan_id where x.alumna_id = a.id and q.clases is not null)) u
        where (u.motivo is null or u.motivo = 'No quedan camas libres en esa clase.')
          and not exists (select from reservas_frenadas f where f.alumna_id = a.id)
        group by u.id, u.inicio, u.profe) o), '[]'))
  from estudios s cross join lateral (select exists (select from planes_alumna z join planes q on q.id = z.plan_id where z.alumna_id = a.id and q.clases is not null) as por_mes) x
  where s.id = a.estudio_id);
end $$;
