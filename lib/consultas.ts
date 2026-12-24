import "server-only";
import type { PoolClient } from "pg";
import { comoUsuario } from "./base";
import type { Alumna, Cama, Candidata, Clase, Cobros, Cuota, Falta, Horario, HorarioDelMes, Opcion, Profe, Reglas, PlanEstudio, Semanas } from "./formato";
import { quedaLibre, toca } from "./formato";

const ZONA = "America/Argentina/Buenos_Aires";

type Lugar = Falta & { tipo: "fija" | "recupera" | "plan" | "suelta"; falta: boolean };
type FilaClase = Omit<Clase, "camas" | "faltas"> & { cupo: number; lugares: Lugar[]; fijas: Fija[] | null };
type Fija = { cama: number; semanas: Semanas | null };

/** `fijas` llega solo a la dueña: con eso se sabe si un lugar libre se puede dar todas las semanas. */
const armarCamas = (cupo: number, lugares: Lugar[], fijas: Fija[] | null, fecha: string): Cama[] =>
  Array.from({ length: cupo }, (_, i) => {
    const deEsta = lugares.filter((l) => l.cama === i + 1);
    // En una quinta semana no viene ninguna de las quincenales, pero la cama no se puede dar.
    const queda = fijas && quedaLibre(fijas.filter((f) => f.cama === i + 1));
    const ocupa = deEsta.find((l) => !l.falta);
    return ocupa ? { estado: ocupa.tipo, nombre: ocupa.nombre, lugar: ocupa.lugar } : { estado: "libre", falta: deEsta[0]?.nombre, fijo: fijas ? queda !== null && toca(queda || null, fecha) : undefined, mitad: queda || undefined };
  });

/** Lunes a domingo; `semana` 0 es la actual. */
export function leerSemana(usuarioId: string, semana: number) {
  return comoUsuario(usuarioId, async (db) => {
    await db.query("select asegurar_clases()");
    const { rows: dias } = await db.query<{ hoy: string; lunes: string }>(
      `select h::text as hoy, (date_trunc('week', h)::date + $2::int * 7)::text as lunes
       from (select (now() at time zone $1)::date as h) x`,
      [ZONA, semana],
    );
    return { ...dias[0], clases: await clasesDesde(db, dias[0].lunes, 7) };
  });
}

/** El mes entero; `n` 0 es el actual. */
export function leerMes(usuarioId: string, n: number) {
  return comoUsuario(usuarioId, async (db) => {
    await db.query("select asegurar_clases()");
    const { rows: [m] } = await db.query<{ hoy: string; mes: string; dias: number }>(
      `select h::text as hoy, x::date::text as mes, (x + interval '1 month')::date - x::date as dias
       from (select (now() at time zone $1)::date as h) y cross join lateral (select date_trunc('month', h::timestamp) + make_interval(months => $2::int) as x) z`,
      [ZONA, n],
    );
    return { hoy: m.hoy, mes: m.mes, clases: await clasesDesde(db, m.mes, m.dias) };
  });
}

async function clasesDesde(db: PoolClient, desde: string, dias: number): Promise<Clase[]> {
    const { rows } = await db.query<FilaClase>(
      `select c.id, c.cupo, c.cancelada, m.nombre as profe, m.id as "profeId",
              to_char(c.inicio at time zone $1, 'YYYY-MM-DD') as fecha,
              to_char(c.inicio at time zone $1, 'HH24:MI') as hora,
              c.inicio <= now() as empezo, c.inicio + interval '1 hour' <= now() as termino,
              c.cancelada is null and c.inicio > now() - interval '7 days' as cambiable,
              c.cancelada is not null and (select h.activo from horarios h where h.id = c.horario_id) as reabrible,
              case when (select soy_duena()) then to_char(c.inicio at time zone $1 - make_interval(hours => (select horas_aviso from estudios)), 'YYYY-MM-DD"T"HH24:MI') end as limite,
              case when c.cancelada is not null and (select soy_duena()) then coalesce((select json_agg(json_build_object('id', a.id, 'nombre', a.nombre, 'telefono', t.telefono,
                  'pierde', c.sin_recuperar and exists (select from lugares l where l.clase_id = c.id and l.alumna_id = a.id and l.tipo <> 'recupera') and not exists (select from recuperaciones r join lugares l on l.id = r.lugar_id where l.clase_id = c.id and l.alumna_id = a.id)
                    and not exists (select from lugares l join planes_alumna x on x.alumna_id = l.alumna_id join planes q on q.id = x.plan_id where l.clase_id = c.id and l.alumna_id = a.id and l.tipo = 'plan' and q.clases is not null)) order by a.nombre collate castellano)
                from alumnas a left join contactos t on t.alumna_id = a.id
                where a.activa and (exists (select from lugares l where l.clase_id = c.id and l.alumna_id = a.id and l.falta_avisada is null)
                  or exists (select from cambios k where k.clase_id = c.id and k.alumna_id = a.id and k.que = 'Recuperación suelta por cancelar la clase'))), '[]') else '[]' end as avisar,
              case when (select soy_duena()) then coalesce((select json_agg(json_build_object('cama', f.cama, 'semanas', f.semanas)) from fijas f where f.horario_id = c.horario_id), '[]') end as fijas,
              -- La profe no ve quién recupera ni qué ganó cada falta.
              coalesce((select json_agg(json_build_object(
                  'lugar', l.id, 'cama', l.cama, 'nombre', a.nombre, 'falta', l.falta_avisada is not null,
                  'tipo', case when (select soy_duena()) then case when (select r.cuota_id is not null from recuperaciones r where r.id = l.recuperacion_id) then 'suelta' else l.tipo end else 'fija' end,
                  'cubierta', l.cubierta and (select soy_duena()),
                  'avisada', case when l.falta_avisada < c.inicio then to_char(l.falta_avisada at time zone $1, 'YYYY-MM-DD"T"HH24:MI') end,
                  'aTiempo', case when (select soy_duena()) then l.a_tiempo end,
                  'recuperacion', (select r.id from recuperaciones r
                    where r.usada_en is null and (r.lugar_id = l.id or r.id = l.recuperacion_id) and vence_real(r.estudio_id, r.vence) >= hoy() limit 1))
                  order by l.falta_avisada desc, l.cama)
                from lugares l join alumnas a on a.id = l.alumna_id
                -- Al cancelar se van las que recuperaban: ver quién queda le diría a la profe quiénes eran.
                where l.clase_id = c.id and (c.cancelada is null or (select soy_duena()))), '[]') as lugares,
              coalesce((select json_agg(json_build_object('que', k.que, 'alumna', a.nombre, 'quien', coalesce(q.nombre, 'La alumna, desde su app'),
                  'cuando', to_char(k.cuando at time zone $1, 'YYYY-MM-DD"T"HH24:MI'),
                  'avisada', to_char(k.avisada at time zone $1, 'YYYY-MM-DD"T"HH24:MI')) order by k.id desc)
                from cambios k join alumnas a on a.id = k.alumna_id left join miembros q on q.id = k.miembro_id
                where k.clase_id = c.id), '[]') as cambios
       from clases c join miembros m on m.id = c.profe_id
       where c.cancelada is distinct from 'Horario dado de baja' and c.inicio >= $2::date::timestamp at time zone $1
         and c.inicio < ($2::date + $3::int)::timestamp at time zone $1
       order by c.inicio`,
      [ZONA, desde, dias],
    );
    return rows.map(({ cupo, lugares, fijas, ...clase }): Clase => ({
      ...clase,
      camas: armarCamas(cupo, lugares, fijas, clase.fecha),
      faltas: lugares.filter((l) => l.falta)
        .map(({ lugar, nombre, cama, avisada, aTiempo, cubierta, recuperacion }) => ({ lugar, nombre, cama, avisada, aTiempo, cubierta, recuperacion })),
    }));
}

export function leerRecuperaciones(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => {
    const { rows } = await db.query<{ id: string; nombre: string; vence: string; pronto: boolean; falta: string | null; cancelada: boolean }>(
      `select r.id, a.nombre, v.vence::text, v.vence <= h + 7 as pronto,
              to_char(c.inicio at time zone $1, 'YYYY-MM-DD') as falta,
              r.por_cancelacion as cancelada
       from recuperaciones r
       cross join (select (now() at time zone $1)::date as h) x
       cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
       join alumnas a on a.id = r.alumna_id
       left join lugares l on l.id = r.lugar_id
       left join clases c on c.id = l.clase_id
       -- Los 31 días son lo máximo que vence_real puede correr la fecha.
       where r.usada_en is null and r.cuota_id is null and r.vence >= h - 31 and v.vence >= h
       order by v.vence, a.nombre collate castellano`,
      [ZONA],
    );
    return rows;
  });
}

/** Qué le falta cargar a un estudio nuevo. */
export function leerPrimerosPasos(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => (await db.query<{ horarios: boolean; alumnas: boolean; lugares: boolean }>(
    `select exists (select from horarios where activo) as horarios, exists (select from alumnas where activa) as alumnas,
            exists (select from fijas) or exists (select from planes_alumna x join planes p on p.id = x.plan_id where p.clases is not null) as lugares`)).rows[0]);
}

/** Alumnas con alguna cuota vencida sin pagar del todo, y cuánto falta en total. */
export function contarDeudas(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => (await db.query<{ n: number; falta: number }>(
    "select count(distinct alumna_id)::int as n, coalesce(sum(monto - p), 0)::int as falta from cuotas cross join lateral (select pagado(id) as p) x where vence < hoy() and p < monto")).rows[0]);
}

/** Las que tienen plan y no tienen la cuota: de este mes y, si ya se tendrían que haber creado solas, del que viene. */
export function contarSinCuota(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => (await db.query<{ mes: string; n: number }>(
    `select m::date::text as mes, count(*)::int as n
     from generate_series(date_trunc('month', hoy()::timestamp), date_trunc('month', (hoy() + 6)::timestamp), interval '1 month') m
     join alumnas a on a.activa and exists (select from planes_alumna x where x.alumna_id = a.id) and not exists (select from cuotas q where q.alumna_id = a.id and q.mes = m::date and not q.suelta)
     group by m order by m`)).rows);
}

export function leerProfes(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => (await db.query<Profe>(
    `select id, nombre, rol = 'duena' as duena, clave_provisoria as provisoria, f.frase, f.foto_version as foto from miembros left join fichas_profe f on f.miembro_id = id where activo order by nombre collate castellano`)).rows);
}

export function leerReglas(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => (await db.query<Reglas>(
    "select horas_aviso as horas, dias_recuperar as dias, max_por_mes as max from estudios")).rows[0]);
}

/** Dónde puede usar esta recuperación. */
export function leerOpciones(usuarioId: string, recuperacion: string) {
  return comoUsuario(usuarioId, async (db) => {
    const { rows: quien } = await db.query<{ nombre: string; telefono: string | null; vence: string; suelta: boolean; cancelada: string | null }>(
      `select a.nombre, t.telefono, vence_real(r.estudio_id, r.vence)::text as vence, r.cuota_id is not null as suelta,
              case when r.por_cancelacion then dia_de(c.inicio)::text end as cancelada
       from recuperaciones r join alumnas a on a.id = r.alumna_id left join contactos t on t.alumna_id = a.id
       left join lugares l on l.id = r.lugar_id left join clases c on c.id = l.clase_id
       where r.id = $1 and r.usada_en is null`,
      [recuperacion],
    );
    if (!quien[0]) return null;
    const { rows: opciones } = await db.query<Opcion>(
      `select c.id as clase, dia_de(c.inicio)::text as fecha, to_char(c.inicio at time zone $2, 'HH24:MI') as hora, m.nombre as profe,
              c.cupo - (select count(*)::int from lugares l where l.clase_id = c.id and l.falta_avisada is null) as libres
       from recuperaciones r join clases c on c.estudio_id = r.estudio_id and c.inicio > now()
         and dia_de(c.inicio) <= r.vence + 31
       join miembros m on m.id = c.profe_id
       where r.id = $1 and puede_recuperar(r.id, c.id) order by c.inicio`,
      [recuperacion, ZONA],
    );
    return { ...quien[0], opciones };
  });
}

/** Quiénes pueden venir a esta clase: primero a la que se le vence antes una recuperación, después las que tienen plan por mes. */
export function leerCandidatas(usuarioId: string, clase: string) {
  return comoUsuario(usuarioId, async (db): Promise<Candidata[]> => {
    const { rows: recuperan } = await db.query<Candidata & { suelta: boolean }>(
    `select * from (
       select distinct on (a.id) r.id as recuperacion, a.id as alumna, a.nombre, vence_real(r.estudio_id, r.vence)::text as vence, r.cuota_id is not null as suelta
       from clases c join recuperaciones r on r.estudio_id = c.estudio_id and r.usada_en is null and r.vence >= hoy() - 31
       join alumnas a on a.id = r.alumna_id
       where c.id = $1 and puede_recuperar(r.id, c.id) order by a.id, r.cuota_id is not null, r.vence) x
     order by suelta, vence, nombre collate castellano`,
      [clase],
    );
    const { rows: conPlan } = await db.query<Candidata>("select alumna, nombre, quedan, null as recuperacion from candidatas_plan($1) order by nombre collate castellano", [clase]);
    const ganadas = recuperan.filter((r) => !r.suelta);
    const delPlan = conPlan.filter((c) => !ganadas.some((r) => r.alumna === c.alumna));
    // Las sueltas al final: se pagaron aparte y duran más que el mes.
    return [...ganadas, ...delPlan, ...recuperan.filter((r) => r.suelta && !delPlan.some((c) => c.alumna === r.alumna))];
  });
}

export function leerHorarios(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => {
    await db.query("select asegurar_clases()");
    const { rows } = await db.query<Horario>(
      `select h.id, h.dia, to_char(h.hora, 'HH24:MI') as hora, m.nombre as profe, m.id as "profeId",
              (select json_agg(coalesce((select json_agg(json_build_object('alumnaId', a.id, 'nombre', a.nombre, 'semanas', f.semanas,
                    'enPausa', exists (select from pausas p where p.alumna_id = a.id and hoy() >= p.desde and hoy() < p.vuelve)) order by f.semanas)
                  from fijas f join alumnas a on a.id = f.alumna_id where f.horario_id = h.id and f.cama = n), '[]') order by n)
               from generate_series(1, h.cupo) n) as camas,
              coalesce((select json_agg(json_build_object('fecha', dia_de(c.inicio),
                  'llena', c.cupo <= (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null)) order by c.inicio)
                from clases c where c.horario_id = h.id and c.inicio > now() and c.cancelada is null), '[]') as vienen
       from horarios h join miembros m on m.id = h.profe_id
       where h.activo order by h.dia, h.hora`,
    );
    return rows;
  });
}

export function leerAlumnas(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => {
    const { rows } = await db.query<Alumna>(
      `select a.id, a.nombre, t.telefono,
              coalesce((select json_agg(json_build_object('id', h.id, 'dia', h.dia, 'hora', to_char(h.hora, 'HH24:MI'), 'semanas', f.semanas) order by h.dia, h.hora)
                from fijas f join horarios h on h.id = f.horario_id where f.alumna_id = a.id), '[]') as horarios,
              (select json_build_object('desde', p.desde, 'vuelve', p.vuelve, 'empezo', p.desde <= hoy())
                from pausas p where p.alumna_id = a.id and p.vuelve > hoy()) as pausa,
              coalesce((select json_agg(v.vence order by v.vence) from recuperaciones r cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
                where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is null and r.vence >= hoy() - 31 and v.vence >= hoy()), '[]') as recuperar,
              s.sueltas, s.suelta, s."sinPagar",
              (select r.id from recuperaciones r where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is null and r.vence >= hoy() - 31 and vence_real(r.estudio_id, r.vence) >= hoy()
                order by vence_real(r.estudio_id, r.vence) limit 1) as recuperacion,
              coalesce((select json_agg(json_build_object('fecha', dia_de(c.inicio), 'hora', to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI'), 'con', case when (select r.cuota_id is not null from recuperaciones r where r.id = l.recuperacion_id) then 'suelta' else l.tipo end) order by c.inicio)
                from lugares l join clases c on c.id = l.clase_id where l.alumna_id = a.id and l.tipo <> 'fija' and l.falta_avisada is null and c.cancelada is null and c.inicio > now()), '[]') as reservas,
              (select coalesce(sum(q.monto - pagado(q.id)), 0)::int from cuotas q where q.alumna_id = a.id and q.mes <= hoy() and pagado(q.id) < q.monto) as debe,
              (select json_build_object('mes', q.mes, 'falta', q.monto - pagado(q.id)) from cuotas q where q.alumna_id = a.id and q.mes > hoy() and not q.suelta and pagado(q.id) < q.monto order by q.mes limit 1) as proxima,
              (select json_build_object('id', p.id, 'nombre', p.nombre, 'veces', p.veces, 'clases', p.clases, 'precio', case when r.rige > hoy() then p.precio else precio_en(p, hoy()) end,
                  'nuevo', case when r.rige > hoy() then json_build_object('precio', p.precio_nuevo, 'desde', r.rige) end,
                  'usadas', case when p.clases is null then 0 else clases_usadas(a.id, hoy()) end)
                from planes_alumna x join planes p on p.id = x.plan_id cross join lateral (select precio_rige(a.id, p) as rige) r where x.alumna_id = a.id) as plan,
              exists (select from reservas_frenadas f where f.alumna_id = a.id) as congelada,
              exists (select from cuotas q where q.alumna_id = a.id and q.mes = date_trunc('month', hoy()::timestamp)::date and not q.suelta) as "conCuota"
              , (select dia_de(x.creado)::text from accesos x where x.alumna_id = a.id and x.creado > now() - interval '30 days') as invitada,
              exists (select from cuentas_alumna x where x.alumna_id = a.id) as cuenta,
              (select dia_de(b.pedida)::text from bajas b where b.alumna_id = a.id) as baja
       from alumnas a left join contactos t on t.alumna_id = a.id
       cross join lateral (select coalesce(json_agg(v.vence order by v.vence), '[]') as sueltas, (array_agg(r.id order by v.vence))[1] as suelta,
           (count(*) filter (where (select pagado(q.id) < q.monto from cuotas q where q.id = r.cuota_id)))::int as "sinPagar"
         from recuperaciones r cross join lateral (select vence_real(r.estudio_id, r.vence) as vence) v
         where r.alumna_id = a.id and r.usada_en is null and r.cuota_id is not null and r.vence >= hoy() - 31 and v.vence >= hoy()) s
       where a.activa
       order by a.nombre collate castellano`,
    );
    return rows;
  });
}

/** Las que ya se borraron y siguen con nombre en el historial. */
export function leerBorradas(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => (await db.query<{ id: string; nombre: string; debe: number }>(
    `select a.id, a.nombre, (select coalesce(sum(q.monto - pagado(q.id)), 0)::int from cuotas q where q.alumna_id = a.id and pagado(q.id) < q.monto) as debe
     from alumnas a where not a.activa and a.nombre <> 'Alumna borrada' order by a.nombre collate castellano`,
  )).rows);
}

/** Filas listas para una planilla. Las alumnas borradas no salen, pero sus cuotas sí. */
export function leerParaExportar(usuarioId: string, que: "alumnas" | "cuotas") {
  return comoUsuario(usuarioId, async (db) => (await db.query<(string | number | null)[]>({
    rowMode: "array",
    text: que === "cuotas"
      ? `select q.mes::text, a.nombre, q.plan, q.monto, c.pagado, q.monto - c.pagado, q.vence::text,
                case when q.suelta and q.monto = 0 and not exists (select from recuperaciones r where r.cuota_id = q.id) then 'Anulada' when q.monto = 0 then 'No paga' when c.pagado >= q.monto then 'Paga' when q.vence < hoy() then 'Vencida' else 'Pendiente' end
         from cuotas q join alumnas a on a.id = q.alumna_id cross join lateral (select pagado(q.id)::int as pagado) c
         order by q.mes desc, a.nombre collate castellano`
      : `select a.nombre, regexp_replace(t.telefono, '^\\+(..)', '\\1 '),
                (select string_agg((array['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'])[h.dia] || to_char(h.hora, ' HH24:MI') || case f.semanas when 1 then ' (1ª y 3ª semana)' when 2 then ' (2ª y 4ª semana)' else '' end, ', ' order by h.dia, h.hora)
                 from fijas f join horarios h on h.id = f.horario_id where f.alumna_id = a.id),
                (select p.nombre from planes_alumna x join planes p on p.id = x.plan_id where x.alumna_id = a.id),
                case when exists (select from pausas p where p.alumna_id = a.id and p.desde <= hoy() and p.vuelve > hoy()) then 'En pausa'
                  else coalesce((select 'Pausa desde el ' || to_char(p.desde, 'DD/MM') from pausas p where p.alumna_id = a.id and p.desde > hoy() order by p.desde limit 1), 'Activa') end
         from alumnas a left join contactos t on t.alumna_id = a.id where a.activa order by a.nombre collate castellano`,
  })).rows);
}

export function leerCobros(usuarioId: string) {
  return comoUsuario(usuarioId, async (db): Promise<Cobros> => (await db.query<Cobros>(
    'select cobra_pausa as "cobraPausa", exige_pago as "exigePago", alumna_ve as "alumnaVe", alias from cobros')).rows[0] ?? { cobraPausa: true, exigePago: true, alumnaVe: true, alias: null });
}

/** Primero los que se ofrecen. */
export function leerPlanes(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => (await db.query<PlanEstudio>(
    `select p.id, p.nombre, p.descripcion, p.veces, p.clases, precio_en(p, hoy()) as precio, p.activo, p.visible, p.sueltas, p.dias,
            case when p.precio_desde > hoy() then json_build_object('precio', p.precio_nuevo, 'desde', p.precio_desde) end as nuevo,
            coalesce((select json_agg(json_build_object('id', a.id, 'nombre', a.nombre, 'telefono', t.telefono, 'desde', precio_rige(a.id, p)) order by a.nombre collate castellano)
              from planes_alumna x join alumnas a on a.id = x.alumna_id left join contactos t on t.alumna_id = a.id
              where x.plan_id = p.id and a.activa and p.precio_desde > hoy() and not exists (select from cuentas_alumna k where k.alumna_id = a.id)), '[]') as "sinCuenta",
            (select count(*)::int from planes_alumna x join alumnas a on a.id = x.alumna_id where x.plan_id = p.id and a.activa) as alumnas
     from planes p order by not p.activo, p.veces nulls last, p.clases nulls last, p.sueltas, p.precio`)).rows);
}

export function leerMiPagina(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => (await db.query<{
    slug: string; existe: boolean; publicada: boolean; descripcion: string | null; direccion: string | null;
    whatsapp: string | null; color: string; conPrecios: boolean; logo: string | null; conLugares: boolean; prueba: boolean; detalle: string | null; fotos: string[];
    preguntas: { id: string; pregunta: string; respuesta: string }[];
  }>(
    `select e.slug, p.estudio_id is not null as existe, coalesce(p.publicada, false) as publicada, p.descripcion, p.direccion, p.whatsapp,
            coalesce(p.color, '#2b4c8c') as color, coalesce(p.con_precios, false) as "conPrecios", p.logo_version as logo,
            coalesce(p.con_lugares, false) as "conLugares", coalesce(p.prueba, false) as prueba, p.prueba_detalle as detalle,
            coalesce((select json_agg(f.id order by f.orden) from fotos f), '[]') as fotos,
            coalesce((select json_agg(json_build_object('id', q.id, 'pregunta', q.pregunta, 'respuesta', q.respuesta) order by q.creada) from preguntas q), '[]') as preguntas
     from estudios e left join paginas p on p.estudio_id = e.id`)).rows[0]);
}

/** Cómo le fue al estudio en un mes. Las clases cuentan una vez que empezaron; la plata, igual que en Cuotas. */
export function leerResumen(usuarioId: string, mes: number) {
  return comoUsuario(usuarioId, async (db) => {
    const { rows: [total] } = await db.query<{ mes: string; cobrado: number; falta: number; deben: number; clases: number; canceladas: number; vinieron: number; faltas: number; atiempo: number; recuperaron: number }>(
      `select m.mes::text, q.*, c.* from (select (date_trunc('month', hoy()::timestamp) + make_interval(months => $1))::date as mes) m
       cross join lateral (select coalesce(sum(p.pagado), 0)::int as cobrado, coalesce(sum(greatest(x.monto - p.pagado, 0)), 0)::int as falta,
           count(distinct x.alumna_id) filter (where p.pagado < x.monto)::int as deben
         from cuotas x cross join lateral (select pagado(x.id) as pagado) p where x.mes = m.mes) q
       cross join lateral (select count(distinct k.id) filter (where k.cancelada is null)::int as clases, count(distinct k.id) filter (where k.cancelada is not null)::int as canceladas,
           count(distinct l.alumna_id) filter (where k.cancelada is null and l.falta_avisada is null)::int as vinieron,
           count(l.id) filter (where k.cancelada is null and l.falta_avisada is not null and not l.cubierta)::int as faltas,
           count(l.id) filter (where k.cancelada is null and l.falta_avisada is not null and l.a_tiempo and not l.cubierta)::int as atiempo,
           count(l.id) filter (where k.cancelada is null and l.falta_avisada is null and l.tipo = 'recupera'
             and (select r.cuota_id is not null from recuperaciones r where r.id = l.recuperacion_id) is not true)::int as recuperaron
         from clases k left join lugares l on l.clase_id = k.id
         where k.inicio <= now() and k.inicio >= m.mes::timestamp at time zone $2 and k.inicio < (m.mes + interval '1 month') at time zone $2) c`,
      [mes, ZONA],
    );
    const { rows: horarios } = await db.query<HorarioDelMes>(
      `select h.dia, to_char(h.hora, 'HH24:MI') as hora, count(*)::int as clases, sum(k.cupo)::int as lugares, sum(o.n)::int as ocupados
       from clases k join horarios h on h.id = k.horario_id
       cross join lateral (select count(*) as n from lugares l where l.clase_id = k.id and l.falta_avisada is null) o
       where k.cancelada is null and k.inicio <= now() and k.inicio >= $1::date::timestamp at time zone $2 and k.inicio < ($1::date + interval '1 month') at time zone $2
       group by h.id, h.dia, h.hora order by h.dia, h.hora`,
      [total.mes, ZONA],
    );
    return { ...total, horarios };
  });
}

/** `mes`: 0 es el actual, -1 el anterior, 1 el que viene. En el actual vienen también las deudas de meses anteriores. */
export function leerCuotas(usuarioId: string, mes: number) {
  return comoUsuario(usuarioId, async (db) => {
    const { rows: [este] } = await db.query<{ mes: string; hoy: string; faltan: number; sinPlan: number }>(
      `select m.mes::text, hoy()::text as hoy, (select count(*)::int from alumnas a where a.activa
           and exists (select from planes_alumna where alumna_id = a.id) and not exists (select from cuotas where alumna_id = a.id and mes = m.mes and not suelta)) as faltan,
         (select count(*)::int from alumnas a where a.activa and exists (select from fijas where alumna_id = a.id)
           and not exists (select from planes_alumna where alumna_id = a.id)) as "sinPlan"
       from (select (date_trunc('month', hoy()::timestamp) + make_interval(months => $1))::date as mes) m`,
      [mes],
    );
    const { rows } = await db.query<Cuota>(
      `select q.id, a.id as alumna, a.nombre, a.activa, t.telefono, q.mes::text, q.monto, q.suelta, q.suelta and q.monto = 0 and not exists (select from recuperaciones r where r.cuota_id = q.id) as anulada, q.plan, q.vence::text, q.recordada::text, p.pagado,
              p.pagado < q.monto and q.vence < hoy() as vencida,
              coalesce((select json_agg(json_build_object('id', g.id, 'monto', g.monto, 'fecha', g.fecha, 'medio', g.medio, 'quien', c.nombre,
                  'anulado', case when g.anulado is not null then json_build_object('motivo', g.motivo, 'quien', n.nombre,
                    'cuando', to_char(g.anulado at time zone $2, 'YYYY-MM-DD"T"HH24:MI')) end) order by g.fecha, g.cargado)
                from pagos g left join miembros c on c.id = g.cargado_por left join miembros n on n.id = g.anulado_por
                where g.cuota_id = q.id), '[]') as pagos,
              coalesce((select json_agg(json_build_object('antes', k.antes, 'despues', k.despues, 'motivo', k.motivo, 'quien', m.nombre,
                  'cuando', to_char(k.cuando at time zone $2, 'YYYY-MM-DD"T"HH24:MI')) order by k.id desc)
                from cambios_cuota k join miembros m on m.id = k.miembro_id where k.cuota_id = q.id), '[]') as cambios
       from cuotas q
       cross join lateral (select pagado(q.id) as pagado) p
       join alumnas a on a.id = q.alumna_id
       left join contactos t on t.alumna_id = a.id
       where q.mes = $1::date or ($3 and q.mes < $1::date and p.pagado < q.monto)
       order by a.nombre collate castellano, q.mes`,
      [este.mes, ZONA, mes === 0],
    );
    return { ...este, cuotas: rows.filter((q) => q.mes === este.mes), anteriores: rows.filter((q) => q.mes !== este.mes) };
  });
}

/** Novedades, qué llevar y las opiniones de los últimos 90 días. */
export function leerParaAlumnas(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => {
    const { rows: [e] } = await db.query<{ hoy: string; enDosSemanas: string; queLlevar: string | null }>(
      `select hoy()::text as hoy, (hoy() + 14)::text as "enDosSemanas", que_llevar as "queLlevar" from estudios`);
    const { rows: novedades } = await db.query<{ id: string; texto: string; hasta: string }>("select id, texto, hasta::text from novedades order by creada desc");
    const { rows: opiniones } = await db.query<{ id: string; puntaje: number; texto: string | null; alumna: string; profe: string; fecha: string; hora: string }>(
      `select o.lugar_id as id, o.puntaje, o.texto, a.nombre as alumna, m.nombre as profe, dia_de(c.inicio)::text as fecha,
         to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI') as hora
       from opiniones o join lugares l on l.id = o.lugar_id join clases c on c.id = l.clase_id join alumnas a on a.id = l.alumna_id join miembros m on m.id = c.profe_id
       where o.creada > now() - interval '90 days' order by o.creada desc limit 100`);
    return { ...e, novedades, opiniones };
  });
}

/** Cómo ven las alumnas a quien pregunta. */
export function leerMiFicha(usuarioId: string) {
  return comoUsuario(usuarioId, async (db) => (await db.query<Profe>(
    `select id, nombre, rol = 'duena' as duena, clave_provisoria as provisoria, f.frase, f.foto_version as foto
     from miembros left join fichas_profe f on f.miembro_id = id where id = mi_id()`)).rows[0]);
}
