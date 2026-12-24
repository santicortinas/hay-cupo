"use server";
import { randomBytes } from "node:crypto";
import { huella } from "./alumna";
import { comoUsuario } from "./base";
import { leerCandidatas, leerMes, leerOpciones } from "./consultas";
import { DEMO, EN_DEMO } from "./demo";
import { ejecutarComo } from "./ejecutar";
import { leerFilas } from "./leer-planilla";
import { comparar, fecha, leerMonto, LIBRE, losDias, nombrePlan, normalizarTelefono, pesos, type FilaPlantilla, type Resultado, type TipoPlan } from "./formato";
import { auth, exigirMiembro } from "./ingreso";

async function ejecutar(sql: string, datos: unknown[], aviso: string | ((r: any) => string)): Promise<Resultado> {
  return ejecutarComo((await exigirMiembro()).usuarioId, sql, datos, aviso);
}

const texto = (d: FormData, campo: string) => {
  const v = d.get(campo);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};

// Lo que mostraba la pantalla. Al viajar, el navegador cambia los saltos de línea.
/** Si otra pantalla lo cambió, al actualizar se borra lo escrito: se devuelve en el aviso para copiarlo. */
const conLoEscrito = async (r: Promise<Resultado>, escrito: string | null) => {
  const x = await r;
  return x?.viejo && escrito ? { ...x, aviso: `${x.aviso} Lo que escribiste: «${escrito}»` } : x;
};

const antes = (d: FormData) => (d.get("antes") as string | null)?.replace(/\r\n/g, "\n") ?? null;

type Pasada = { nombre: string; mes: string | null; tiene: number; plan: number | null };

/** Para usar con con_pasadas: suma al aviso quiénes quedaron con más clases que las de su plan. */
const conPasadas = (aviso: string | ((r: any) => string)) => ({ r, pasadas }: { r: any; pasadas: Pasada[] }) =>
  [typeof aviso === "string" ? aviso : aviso(r), ...pasadas.slice(0, 3).map((p) =>
    p.mes === null
      ? `${p.nombre} conserva ${p.tiene === 1 ? "1 clase reservada" : `${p.tiene} clases reservadas`} de su plan anterior.`
      : `${p.nombre} tiene ${p.tiene === 1 ? "1 clase" : `${p.tiene} clases`} en ${fecha(p.mes, { month: "long" })} y su plan es de ${p.plan}.`),
    ...(pasadas.length > 3 ? [`Y ${pasadas.length - 3} más.`] : [])].join(" ");


export async function guardarAlumna(_: Resultado, d: FormData) {
  const escrito = texto(d, "telefono");
  const telefono = escrito && normalizarTelefono(escrito);
  if (escrito && !telefono) return { error: "Revisá el teléfono: característica y número, sin 0 ni 15." };
  const id = texto(d, "alumna");
  let nueva: string | undefined;
  const r = await ejecutar("case when sin_cambios('alumna', $1, $4) then guardar_alumna($1, $2, $3) end", [id, texto(d, "nombre"), telefono, id && antes(d)], (creada: string) => {
    nueva = id ? undefined : creada;
    return id ? "Guardamos los cambios." : "Alumna agregada.";
  });
  return r && { ...r, nueva };
}

/** Lee la plantilla y devuelve lo que dice, sin guardar nada. */
export async function leerPlantilla(d: FormData): Promise<{ error: string } | { filas: FilaPlantilla[] }> {
  await exigirMiembro();
  const archivo = d.get("archivo");
  const otro = { error: "Ese archivo no es nuestra plantilla. Descargala, copiá ahí tus datos y subila." };
  if (!(archivo instanceof File) || archivo.size > 900_000) return otro;
  let filas: string[][];
  try {
    filas = leerFilas(Buffer.from(await archivo.arrayBuffer()));
  } catch {
    return otro;
  }
  const titulos = filas.findIndex((f) => ["nombre", "telefono", "plan"].every((t, i) => comparar(f[i] ?? "") === t));
  if (titulos < 0) return otro;
  const datos = filas.slice(titulos + 1).map(([nombre = "", telefono = "", plan = ""]) => ({ nombre: nombre.replace(/\s+/g, " "), telefono, plan }))
    .filter((f) => (f.nombre || f.telefono || f.plan) && !comparar(f.nombre).startsWith("ejemplo:"));
  if (!datos.length) return { error: "La plantilla está vacía. Completala desde la fila que sigue al ejemplo." };
  if (datos.length > 300) return { error: `Tiene ${datos.length} alumnas. Se pueden cargar hasta 300 por vez: partila en dos.` };
  return { filas: datos };
}

export async function cargarAlumnas(_: Resultado, d: FormData) {
  let filas: FilaPlantilla[];
  try {
    filas = JSON.parse(String(d.get("filas")));
    filas = filas.map((f) => ({ nombre: String(f.nombre), telefono: String(f.telefono), plan: String(f.plan) }));
  } catch {
    return { error: "No pudimos leer la lista. Volvé a subir la plantilla." };
  }
  const mal = filas.find((f) => (f.telefono && !normalizarTelefono(f.telefono)) || (f.plan && !ID.test(f.plan)));
  if (mal) return { error: `${mal.nombre}: revisá el teléfono y el plan.` };
  return ejecutar("cargar_alumnas($1::jsonb)", [JSON.stringify(filas.map((f) => ({ nombre: f.nombre, telefono: f.telefono ? normalizarTelefono(f.telefono) : null, plan: f.plan || null })))],
    (n) => (n === 1 ? "Cargamos 1 alumna." : `Cargamos ${n} alumnas.`));
}

export async function pausarAlumna(_: Resultado, d: FormData) {
  return ejecutar("pausar_alumna($1, $2, $3)", [texto(d, "alumna"), texto(d, "desde"), texto(d, "vuelve")],
    "Pausa cargada. Sus camas quedan libres hasta que vuelva.");
}

export async function cambiarVuelta(_: Resultado, d: FormData) {
  return ejecutar("case when sin_cambios('vuelta', $1, $3) then cambiar_vuelta($1, $2) end", [texto(d, "alumna"), texto(d, "vuelve"), antes(d)], (dias: string | null) =>
    `Cambiamos la fecha de vuelta.${dias ? ` Su lugar ya lo cubrió otra alumna el ${dias}. Avisale: le dimos una clase para recuperar por cada día. Para acomodarla en otro horario, tocá «Buscar lugar» en su ficha.` : ""}`);
}

export async function crearHorario(_: Resultado, d: FormData) {
  return ejecutar("crear_horario($1, $2, $3, $4)", [texto(d, "dia"), texto(d, "hora"), texto(d, "profe"), texto(d, "camas")],
    "Horario agregado.");
}

export async function cambiarHorario(_: Resultado, d: FormData) {
  return ejecutar("case when sin_cambios('horario', $1, $6) then horario_cambiado($1, $2, $3, $4, $5) end",
    [texto(d, "horario"), texto(d, "dia"), texto(d, "hora"), texto(d, "profe"), texto(d, "camas"), antes(d)], ({ fijas, sueltas }: { fijas: string[]; sueltas: string[] }) =>
      ["Guardamos los cambios.",
        ...(fijas.length ? [`Avisales a sus fijas: ${fijas.join(", ")}.`] : []),
        ...(sueltas.length ? [`${sueltas.length === 1 ? "Había reservado una clase suelta ahí y tiene" : "Habían reservado una clase suelta ahí y tienen"} que elegir otra: ${sueltas.join(", ")}.`] : []),
        ...(fijas.length + sueltas.length ? ["A las que tienen cuenta les queda en sus avisos, pero pueden tardar en verlo."] : [])].join(" "));
}

/** `cuando`: "ahora", "antes" (con la fecha y hora en `avisada`) o "no". */
export async function cargarFalta(_: Resultado, d: FormData) {
  const { rol } = await exigirMiembro();
  const cuando = texto(d, "cuando");
  const avisada = cuando === "antes" ? texto(d, "avisada") : null;
  if (cuando === "antes" && !avisada) return { error: "Elegí el día y la hora en que avisó." };
  return ejecutar("falta_cargada(cargar_falta($1, $2, $3, $4), $1)", [texto(d, "lugar"), avisada, cuando === "no", texto(d, "corrige") === "si"], ({ tipo, aTiempo }) =>
    rol !== "duena" ? "Falta cargada."
      : tipo === "plan" ? (aTiempo ? "Falta cargada. Avisó a tiempo: la clase vuelve a su plan." : `Falta cargada. ${cuando === "no" ? "No avisó" : "Avisó tarde"}, así que cuenta como usada.`)
      : tipo === "suelta" && aTiempo ? "Falta cargada. Avisó a tiempo: la clase vuelve a sus clases sueltas."
      : aTiempo ? "Falta cargada. Avisó a tiempo: tiene una clase para recuperar."
        : cuando === "no" ? "Falta cargada. No avisó, así que no la recupera." : "Falta cargada. Avisó tarde, así que no la recupera.");
}

export async function quitarFalta(_: Resultado, d: FormData) {
  return ejecutar("con_pasadas(to_json(quitar_falta($1)), $1)", [texto(d, "lugar")], conPasadas((cama) => `Quitamos la falta. Va a la cama ${cama}.`));
}

export async function asignar(_: Resultado, d: FormData) {
  const alumna = texto(d, "alumna");
  // El texto solo vuelve a quien lo mandó.
  const listo = (cama: number) => `Listo: ${(texto(d, "para") ?? "viene").slice(0, 200)}, en la cama ${cama}. Si no era, abrí esa clase, tocala y sacala.`;
  if (alumna) return ejecutar("asignar_plan($1, $2, $3)", [alumna, texto(d, "clase"), texto(d, "cama")], listo);
  return ejecutar("asignar($1, $2, $3)", [texto(d, "recuperacion"), texto(d, "clase"), texto(d, "cama")], listo);
}

export async function quitarRecuperacion(_: Resultado, d: FormData) {
  return ejecutar("quitar_recuperacion($1)", [texto(d, "lugar")], d.has("plan") ? "La sacamos de esta clase. Vuelve a su plan del mes." : d.has("suelta") ? "La sacamos de esta clase. Le queda para usar otro día." : "La sacamos de esta clase. Su recuperación sigue disponible.");
}

export async function cancelarDia(_: Resultado, d: FormData) {
  return ejecutar("cancelar_dia($1, $2)", [texto(d, "dia"), texto(d, "motivo")], (n) =>
    n === 0 ? "Día cancelado." : `Día cancelado. ${n === 1 ? "Dimos 1 clase" : `Dimos ${n} clases`} para recuperar.`);
}

/** Varios días seguidos. */
export async function cancelarDias(_: Resultado, d: FormData) {
  const recuperan = d.get("recuperan") === "si";
  return ejecutar("cancelar_dias($1, $2, $3, $4)", [texto(d, "desde"), texto(d, "hasta"), texto(d, "motivo"), recuperan], ({ clases, dadas }: { clases: number; dadas: number }) =>
    `Listo: cancelamos ${clases === 1 ? "1 clase" : `${clases} clases`}. ${!recuperan ? "No se recuperan." : dadas === 0 ? "" : dadas === 1 ? "Dimos 1 clase para recuperar." : `Dimos ${dadas} clases para recuperar.`} En cada una tenés el mensaje para avisarles.`.replace("  ", " "));
}

const AFUERA = (nombres: string[], base: string) =>
  nombres.length ? `${base} Sin lugar para ${nombres.join(", ")}: está completa. ${nombres.length === 1 ? "Le dimos una clase para acomodarla" : "Les dimos una clase para acomodarlas"} en otro horario: tocá Buscar lugar en su ficha.` : base;

export async function reabrirDia(_: Resultado, d: FormData) {
  return ejecutar("con_pasadas(reabrir(null, $1), null, $1)", [texto(d, "dia")], conPasadas((r) => AFUERA(r, "Las clases de ese día están abiertas de nuevo. Si alguien venía a recuperar, tiene que volver a elegir la clase.")));
}

export async function guardarReglas(_: Resultado, d: FormData) {
  return ejecutar("case when sin_cambios('reglas', null, $4) then guardar_reglas($1, $2, $3) end", [texto(d, "horas"), texto(d, "dias"), texto(d, "max"), d.get("antes")],
    "Guardamos las reglas. Valen para las faltas nuevas.");
}

const MONTO = { error: "Escribí el monto en pesos, sin centavos. Por ejemplo: 48.000." };

export async function cobrarPausa(_: Resultado, d: FormData) {
  return ejecutar("case when sin_cambios('pausa', null, $2) then cobrar_pausa($1) end", [texto(d, "pausa") === "si", d.get("antes")], "Guardado. Vale para las pausas que cargues desde ahora.");
}

export async function exigirPago(_: Resultado, d: FormData) {
  const si = d.get("exige") === "si";
  return ejecutar("exigir_pago($1)", [si], si ? "Ahora reservan solo lo que ya pagaron." : "Ahora pueden reservar aunque deban.");
}

export async function guardarPlan(_: Resultado, d: FormData) {
  const precio = leerMonto(texto(d, "precio") ?? "");
  if (precio === null) return MONTO;
  const tipo = d.get("tipo") as TipoPlan;
  const cuantas = tipo === "libre" ? String(LIBRE) : texto(d, "cuantas");
  // Si nunca le cambió el nombre, sigue a la cantidad: «4 veces por semana» no queda en un plan de 5.
  const escrito = texto(d, "nombre");
  const nombre = escrito && escrito !== d.get("automatico") ? escrito : nombrePlan(tipo, Number(cuantas));
  const guardar = d.has("plan") ? "guardar_plan($1, $2, $3, $4, $5, $6, $7, $8, $10)" : "guardar_plan($1, $2, $3, $4, $5, $6, $7, $8)";
  const desde = texto(d, "desde");
  return ejecutar(d.has("plan") ? `con_pasadas(case when sin_cambios('plan', $1, $9) then to_json(${guardar}) end, $1)` : guardar,
    [texto(d, "plan"), nombre, texto(d, "descripcion"), tipo === "semana" ? cuantas : null, precio,
      tipo === "mes" || tipo === "libre" ? cuantas : null, tipo === "sueltas" ? cuantas : null, texto(d, "dias"), ...(d.has("plan") ? [d.get("antes"), desde] : [])],
    d.has("plan") ? conPasadas(tipo === "sueltas" ? "Guardamos el plan. Vale para las próximas ventas." : desde ? `Guardamos el plan. El precio nuevo rige desde ${fecha(desde, { month: "long" })}. Las que tienen cuenta se enteran en su app.` : "Guardamos el plan.") : "Agregamos el plan. Ya se lo podés dar a tus alumnas.");
}

export async function activarPlan(_: Resultado, d: FormData) {
  const activo = d.get("activo") === "si";
  return ejecutar("activar_plan($1, $2)", [texto(d, "plan"), activo], activo ? "El plan se ofrece de nuevo." : "El plan ya no se ofrece. Quienes lo tienen siguen igual.");
}

export async function mostrarPlan(_: Resultado, d: FormData) {
  const ver = d.get("ver") === "si";
  return ejecutar("mostrar_plan($1, $2)", [texto(d, "plan"), ver], ver ? "Las alumnas ven este plan." : "Las alumnas ya no ven este plan. La que lo tiene, lo sigue viendo.");
}

export async function venderSueltas(_: Resultado, d: FormData) {
  const precio = Number(texto(d, "precio"));
  return ejecutar("case when sin_cambios('sueltas', $1, $3) and sin_cambios('precio', $2, $4) then vender_sueltas($1, $2) end", [texto(d, "alumna"), texto(d, "plan"), antes(d), texto(d, "precio")], `Listo: quedaron ${pesos(precio)} pendientes en Cuotas. Si pedís el pago antes de reservar, las usa cuando lo cargues.`);
}

export async function anularSueltas(_: Resultado, d: FormData) {
  return ejecutar("anular_sueltas($1)", [texto(d, "cuota")], "Venta anulada. Ya no tiene esas clases.");
}

type PlanPuesto = { exige: boolean; cuotas: { mes: string; monto: number; debe: number; antes: number; precio: number | null }[] };

/** Qué pasó con las cuotas que ya estaban: la app suma la diferencia, pero no baja ni borra ninguna. */
function cuotasYaCreadas({ exige, cuotas }: PlanPuesto, sinPlan: boolean) {
  const mes = (iso: string) => fecha(iso, { month: "long" });
  const subieron = cuotas.filter((q) => q.monto > q.antes);
  const quedan = cuotas.filter((q) => q.monto === q.antes && (sinPlan ? q.debe > 0 : q.monto > q.precio!));
  return [
    ...subieron.map((q) => `Sumamos la diferencia a la cuota de ${mes(q.mes)}: ahora debe ${pesos(q.debe)}.`),
    ...(subieron.length && exige ? ["Hasta que la pague conserva lo reservado, pero no reserva más."] : []),
    ...quedan.map((q) => sinPlan
      ? `La de ${mes(q.mes)} sigue pendiente: ${pesos(q.debe)}. Si no corresponde, cambiala a 0 en Cuotas.`
      : `La de ${mes(q.mes)} ya estaba creada por ${pesos(q.monto)} y no cambia. Si no corresponde, cambiala en Cuotas.`),
  ];
}

export async function ponerPlan(_: Resultado, d: FormData) {
  const escrito = texto(d, "monto");
  const monto = escrito ? leerMonto(escrito) : null;
  if (escrito && monto === null) return MONTO;
  const plan = texto(d, "plan");
  return ejecutar("con_pasadas(case when sin_cambios('plan_alumna', $1, $4) then plan_puesto($1, $2, $3) end, $1)", [texto(d, "alumna"), plan, plan ? monto : null, antes(d)],
    conPasadas((r: PlanPuesto) => [
      !plan ? "Quedó sin plan. No se le crean más cuotas." : monto === null ? "Guardamos su plan. Vale desde su próxima cuota." : "Guardamos su plan y creamos la cuota de este mes.",
      ...cuotasYaCreadas(r, !plan)].join(" ")));
}

export async function congelarAlumna(_: Resultado, d: FormData) {
  const si = d.get("congelar") === "si";
  return ejecutar("frenar_reservas($1, $2)", [texto(d, "alumna"), si], si ? "Congelamos sus reservas." : "Ya puede reservar de nuevo.");
}

export async function guardarPlanAlumna(_: Resultado, d: FormData) {
  return ejecutar("case when sin_cambios('ven', null, $3) then guardar_plan_alumna($1, $2) end", [d.get("ve") === "si", texto(d, "alias"), d.get("antes")], "Guardamos lo que ven las alumnas.");
}

export async function crearCuotas(_: Resultado, d: FormData) {
  return ejecutar("crear_cuotas($1)", [texto(d, "mes")], (n) =>
    n === 0 ? "Ya estaban todas creadas." : n === 1 ? "Creamos 1 cuota." : `Creamos ${n} cuotas.`);
}

export async function cargarPago(_: Resultado, d: FormData) {
  const monto = leerMonto(texto(d, "monto") ?? "");
  if (monto === null) return MONTO;
  const de = texto(d, "de");
  const cargado = de ? `Pago de ${de} cargado.` : "Pago cargado.";
  return ejecutar("cargar_pago($1, $2, $3, $4, $5)", [texto(d, "cuota"), monto, texto(d, "fecha"), texto(d, "medio"), Number(texto(d, "debe") ?? -1)], (resta) =>
    `${cargado} ${resta ? `Le quedan ${pesos(resta)}.` : "La cuota está paga."}`);
}

export async function anularPago(_: Resultado, d: FormData) {
  return ejecutar("anular_pago($1, $2)", [texto(d, "pago"), texto(d, "motivo")], "Pago anulado. Queda en el registro.");
}

export async function cambiarCuota(_: Resultado, d: FormData) {
  const monto = leerMonto(texto(d, "monto") ?? "");
  if (monto === null) return MONTO;
  return ejecutar("case when sin_cambios('cuota', $1, $4) then cambiar_cuota($1, $2, $3) end", [texto(d, "cuota"), monto, texto(d, "motivo"), antes(d)], "Cambiamos el monto.");
}

export async function marcarRecordada(cuota: string) {
  return ejecutar("marcar_recordada($1)", [cuota], "Anotamos el recordatorio.");
}

// La página y el logo se ven sin ingresar: en la demo nadie puede escribir ahí.
export async function guardarPagina(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  const escrito = texto(d, "whatsapp");
  const whatsapp = escrito && normalizarTelefono(escrito);
  if (escrito && !whatsapp) return { error: "Revisá el WhatsApp: característica y número, sin 0 ni 15." };
  const publicada = d.has("publicada");
  return conLoEscrito(ejecutar("case when sin_cambios('pagina', null, $7) then guardar_pagina($1, $2, $3, $4, $5, $6) end",
    [publicada, texto(d, "descripcion")?.replace(/\r\n/g, "\n"), texto(d, "direccion"), whatsapp, texto(d, "color")?.toLowerCase(), d.has("precios"), antes(d)],
    publicada ? "Guardamos la página. Está publicada." : "Guardamos la página. Todavía no está publicada."), texto(d, "descripcion"));
}

export async function mostrarLugares(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  const si = d.get("muestra") === "si";
  return ejecutar("mostrar_lugares($1)", [si], si ? "Tu página muestra en qué horarios hay lugar." : "Tu página ya no muestra dónde hay lugar.");
}

export async function guardarPrueba(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  const ofrece = d.has("prueba");
  return ejecutar("case when sin_cambios('prueba', null, $3) then guardar_prueba($1, $2) end", [ofrece, texto(d, "detalle")?.replace(/\s+/g, " "), antes(d)],
    ofrece ? (d.has("sinWhatsapp") ? "Guardado. Para que aparezca en tu página, cargá el WhatsApp del estudio." : "Tu página ofrece la clase de prueba.") : "Tu página ya no ofrece la clase de prueba.");
}

export async function agregarFoto(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  const foto = d.get("foto");
  if (!foto || typeof foto === "string" || !foto.size) return { error: "Elegí una foto." };
  if (foto.size > 700 * 1024) return { error: "La foto pesa demasiado. Probá con otra." };
  return ejecutar("agregar_foto($1)", [Buffer.from(await foto.arrayBuffer())], "Agregamos la foto.");
}
export async function quitarFoto(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  return ejecutar("quitar_foto($1)", [texto(d, "foto")], "Quitamos la foto. Puede tardar hasta una hora en dejar de verse.");
}
export async function fotoDePortada(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  return ejecutar("foto_de_portada($1)", [texto(d, "foto")], "Cambiamos la portada.");
}

export async function guardarPregunta(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  return ejecutar("case when sin_cambios('pregunta', $1, $4) then guardar_pregunta($1, $2, $3) end", [texto(d, "id"), texto(d, "pregunta"), texto(d, "respuesta")?.replace(/\r\n/g, "\n"), antes(d)], "Guardamos la pregunta.");
}
export async function quitarPregunta(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  return ejecutar("quitar_pregunta($1)", [texto(d, "id")], "Quitamos la pregunta.");
}

/** Sin archivo, quita el logo. */
export async function guardarLogo(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  const logo = d.get("logo");
  if (logo === null) return ejecutar("guardar_logo($1)", [null], "Quitamos el logo.");
  if (typeof logo === "string" || !logo.size) return { error: "Elegí una imagen." };
  if (logo.size > 200 * 1024) return { error: "El logo pesa más de 200 KB. Elegí uno más liviano." };
  return ejecutar("guardar_logo($1)", [Buffer.from(await logo.arrayBuffer())], "Guardamos el logo.");
}

export async function clavePropia() {
  await ejecutar("clave_propia()", [], "");
}

const ID = /^[0-9a-f-]{36}$/i;

// Lecturas que se piden al abrir un panel. RLS decide qué ve cada una: a la profe le llegan vacías.
export async function buscarLugares(recuperacion: string) {
  const { usuarioId } = await exigirMiembro();
  return ID.test(recuperacion) ? leerOpciones(usuarioId, recuperacion) : null;
}

/** Cuántas clases se cancelarían entre esos días, y cuántas habría que devolver. */
export async function contarCierre(desde: string, hasta: string) {
  const { usuarioId } = await exigirMiembro();
  if (![desde, hasta].every((x) => /^\d{4}-\d\d-\d\d$/.test(x))) return null;
  return comoUsuario(usuarioId, async (db) => (await db.query<{ r: { clases: number; recuperan: number } }>("select contar_cierre($1, $2) as r", [desde, hasta])).rows[0].r);
}

export async function buscarCandidatas(clase: string) {
  const { usuarioId } = await exigirMiembro();
  return ID.test(clase) ? leerCandidatas(usuarioId, clase) : [];
}

/** El mes para elegir un turno fijo: sin faltas, cambios ni a quién avisar, que ahí no se muestran. */
export async function buscarMes(n: number) {
  const { usuarioId } = await exigirMiembro();
  const m = await leerMes(usuarioId, n === 1 ? 1 : 0);
  return { ...m, clases: m.clases.map((c) => ({ ...c, faltas: [], cambios: [], avisar: [] })) };
}

export async function terminarHorario(_: Resultado, d: FormData) {
  return ejecutar("terminar_horario($1)", [texto(d, "horario")], (n) =>
    n === 0 ? "Horario dado de baja."
      : n === 1 ? "Horario dado de baja. Una alumna tenía reservada una clase ahí y tiene que elegir otra."
        : `Horario dado de baja. ${n} alumnas tenían reservada una clase ahí y tienen que elegir otra.`);
}

export async function ponerFija(_: Resultado, d: FormData) {
  return ejecutar("con_pasadas(dar_fija($1, $2, $3, $4), $3)", [texto(d, "horario"), texto(d, "cama"), texto(d, "alumna"), texto(d, "semanas")],
    conPasadas(({ corridas, llenas, quedaron, arranca }: { corridas: number; llenas: string[]; quedaron: number; arranca: string | null }) => [
      `Ya tiene su cama fija.${arranca ? ` Arranca ${losDias([arranca])}.` : ""}`,
      ...(llenas.length ? [`Sin lugar ${losDias(llenas)}, porque la clase está completa.${quedaron ? ` Le ${quedaron === 1 ? "quedó 1 clase" : `quedaron ${quedaron} clases`} para acomodarla en otro horario: tocá Buscar lugar en su ficha.` : ""}`] : []),
      ...(corridas ? [`En ${corridas === 1 ? "1 clase" : `${corridas} clases`} pasamos a otra cama a quien la había reservado suelta.`] : []),
      "La cuota no cambia: sale de su plan, que se elige en Alumnas.",
    ].join(" ")));
}

export async function sacarFija(_: Resultado, d: FormData) {
  return ejecutar("sacar_fija($1, $2)", [texto(d, "horario"), texto(d, "alumna")], "Cama liberada. La cuota no cambia: sale de su plan, que se elige en Alumnas.");
}

export async function cancelarClase(_: Resultado, d: FormData) {
  return ejecutar("cancelar_clase($1, $2)", [texto(d, "clase"), texto(d, "motivo")], (n) =>
    [n === 0 ? "Clase cancelada." : `Clase cancelada. ${n === 1 ? "1 alumna tiene" : `${n} alumnas tienen`} una clase para recuperar.`,
      ...(texto(d, "profe") ? [`A ${texto(d, "profe")} le queda en sus avisos.`] : [])].join(" "));
}

export async function reabrirClase(_: Resultado, d: FormData) {
  return ejecutar("con_pasadas(reabrir($1, null), $1)", [texto(d, "clase")], conPasadas((r) => AFUERA(r, "La clase está abierta de nuevo. Si alguien venía a recuperar, tiene que volver a elegirla.")));
}

export async function cambiarProfe(_: Resultado, d: FormData) {
  return ejecutar("case when sin_cambios('profe', $1, $3) then cambiar_profe($1, $2) end", [texto(d, "clase"), texto(d, "profe"), antes(d)], "Cambiamos la profe de esta fecha. A las profes les queda en sus avisos.");
}

/** La invitación se muestra una sola vez: en la base queda su huella. */
export async function crearInvitacion(_: Resultado, d: FormData): Promise<Resultado> {
  const clave = randomBytes(32).toString("base64url");
  // Va después del #: el navegador no lo manda al servidor, así no queda en registros.
  return ejecutar("dar_acceso($1, $2)", [texto(d, "alumna"), huella(clave)], `${process.env.BETTER_AUTH_URL}/mi/entrar#${clave}`);
}

/** Hace el cambio y después borra la cuenta de ingreso de la alumna, si tenía. */
async function sinCuenta(d: FormData, cambio: string, aviso: string, datos: unknown[] = []): Promise<Resultado> {
  const { usuarioId } = await exigirMiembro();
  const alumna = texto(d, "alumna");
  const usuario = (await comoUsuario(usuarioId, (db) =>
    db.query<{ usuario_id: string }>("select usuario_id from cuentas_alumna where alumna_id::text = $1", [alumna]))).rows[0]?.usuario_id;
  const r = await ejecutar(cambio, [alumna, ...datos], aviso);
  // Otro aviso quiere decir que algo cambió y no se hizo. En la demo queda, para el próximo «Entrar como alumna».
  if (usuario && r?.aviso === aviso && !DEMO) await (await auth.$context).internalAdapter.deleteUser(usuario).catch((e) => console.error("Cuenta sin borrar:", e.message));
  return r;
}

export async function quitarAcceso(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  return sinCuenta(d, "quitar_acceso($1)", "Ya no puede entrar.");
}

export async function borrarAlumna(_: Resultado, d: FormData) {
  return sinCuenta(d, "case when sin_cambios('baja', $1, $2) then borrar_alumna($1) end", "Alumna borrada.", [antes(d)]);
}

export async function descartarBaja(_: Resultado, d: FormData) {
  return ejecutar("descartar_baja($1)", [texto(d, "alumna")], "Listo, se queda. Sacamos el pedido.");
}

export async function olvidarAlumna(_: Resultado, d: FormData) {
  return ejecutar("olvidar_alumna($1)", [texto(d, "alumna")], "Borramos su nombre del historial.");
}

export async function agregarNovedad(_: Resultado, d: FormData) {
  return ejecutar("agregar_novedad($1, $2)", [texto(d, "texto")?.replace(/\r\n/g, "\n"), texto(d, "hasta")], "Publicamos la novedad.");
}

export async function quitarNovedad(_: Resultado, d: FormData) {
  return ejecutar("quitar_novedad($1)", [texto(d, "id")], "Quitamos la novedad.");
}

export async function guardarQueLlevar(_: Resultado, d: FormData) {
  return conLoEscrito(ejecutar("case when sin_cambios('llevar', null, $2) then guardar_que_llevar($1) end", [texto(d, "texto")?.replace(/\r\n/g, "\n"), antes(d)], "Guardamos qué llevar."), texto(d, "texto"));
}

export async function guardarFicha(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  const foto = d.get("foto");
  if (foto && typeof foto !== "string" && foto.size > 200 * 1024) return { error: "La foto pesa demasiado. Probá con otra." };
  return ejecutar("case when sin_cambios('frase', $1, $5) then guardar_ficha_profe($1, $2, $3, $4) end",
    [texto(d, "profe"), texto(d, "frase")?.replace(/\s+/g, " "), foto && typeof foto !== "string" && foto.size ? Buffer.from(await foto.arrayBuffer()) : null, d.has("quitar"), antes(d)],
    "Guardamos la presentación.");
}
