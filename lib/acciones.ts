"use server";
import { randomBytes } from "node:crypto";
import { huella } from "./alumna";
import { comoUsuario } from "./base";
import { leerCandidatas, leerOpciones } from "./consultas";
import { DEMO, EN_DEMO } from "./demo";
import { ejecutarComo } from "./ejecutar";
import { leerMonto, normalizarTelefono, pesos, type Resultado } from "./formato";
import { auth, exigirMiembro } from "./ingreso";

async function ejecutar(sql: string, datos: unknown[], aviso: string | ((r: any) => string)): Promise<Resultado> {
  return ejecutarComo((await exigirMiembro()).usuarioId, sql, datos, aviso);
}

const texto = (d: FormData, campo: string) => {
  const v = d.get(campo);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};

const conChoques = (hecho: string) => (n: number) =>
  n === 0 ? hecho : `${hecho} En ${n === 1 ? "1 clase" : `${n} clases`} su cama ya la usa otra alumna que recupera.`;

export async function guardarAlumna(_: Resultado, d: FormData) {
  const escrito = texto(d, "telefono");
  const telefono = escrito && normalizarTelefono(escrito);
  if (escrito && !telefono) return { error: "Revisá el teléfono: característica y número, sin 0 ni 15." };
  const id = texto(d, "alumna");
  return ejecutar("guardar_alumna($1, $2, $3)", [id, texto(d, "nombre"), telefono], id ? "Guardamos los cambios." : "Alumna agregada.");
}

export async function pausarAlumna(_: Resultado, d: FormData) {
  return ejecutar("pausar_alumna($1, $2, $3)", [texto(d, "alumna"), texto(d, "desde"), texto(d, "vuelve")],
    "Pausa cargada. Sus camas quedan libres hasta que vuelva.");
}

export async function cambiarVuelta(_: Resultado, d: FormData) {
  return ejecutar("cambiar_vuelta($1, $2)", [texto(d, "alumna"), texto(d, "vuelve")], conChoques("Cambiamos la fecha de vuelta."));
}

export async function crearHorario(_: Resultado, d: FormData) {
  return ejecutar("crear_horario($1, $2, $3, $4)", [texto(d, "dia"), texto(d, "hora"), texto(d, "profe"), texto(d, "camas")],
    "Horario agregado.");
}

export async function cambiarHorario(_: Resultado, d: FormData) {
  return ejecutar("cambiar_horario($1, $2, $3, $4, $5)",
    [texto(d, "horario"), texto(d, "dia"), texto(d, "hora"), texto(d, "profe"), texto(d, "camas")], (n: number) =>
      n === 0 ? "Guardamos los cambios."
        : n === 1 ? "Guardamos los cambios. Una alumna recuperaba en este horario y tiene que elegir otra clase."
          : `Guardamos los cambios. ${n} alumnas recuperaban en este horario y tienen que elegir otra clase.`);
}

/** `cuando`: "ahora", "antes" (con la fecha y hora en `avisada`) o "no". */
export async function cargarFalta(_: Resultado, d: FormData) {
  const { rol } = await exigirMiembro();
  const cuando = texto(d, "cuando");
  const avisada = cuando === "antes" ? texto(d, "avisada") : null;
  if (cuando === "antes" && !avisada) return { error: "Elegí el día y la hora en que avisó." };
  return ejecutar("cargar_falta($1, $2, $3, $4)", [texto(d, "lugar"), avisada, cuando === "no", texto(d, "corrige") === "si"], (recuperacion) =>
    rol !== "duena" ? "Falta cargada."
      : recuperacion ? "Falta cargada. Avisó a tiempo: tiene una clase para recuperar."
        : cuando === "no" ? "Falta cargada. No avisó, así que no la recupera." : "Falta cargada. Avisó tarde, así que no la recupera.");
}

export async function quitarFalta(_: Resultado, d: FormData) {
  return ejecutar("quitar_falta($1)", [texto(d, "lugar")], (cama) => `Quitamos la falta. Va a la cama ${cama}.`);
}

export async function asignar(_: Resultado, d: FormData) {
  const alumna = texto(d, "alumna");
  if (alumna) return ejecutar("asignar_plan($1, $2, $3)", [alumna, texto(d, "clase"), texto(d, "cama")], (cama) => `Listo: tiene la cama ${cama}.`);
  return ejecutar("asignar($1, $2, $3)", [texto(d, "recuperacion"), texto(d, "clase"), texto(d, "cama")],
    (cama) => `Listo: tiene la cama ${cama}.`);
}

export async function quitarRecuperacion(_: Resultado, d: FormData) {
  return ejecutar("quitar_recuperacion($1)", [texto(d, "lugar")], d.has("plan") ? "La sacamos de esta clase. Vuelve a su plan del mes." : "La sacamos de esta clase. Su recuperación sigue disponible.");
}

export async function cancelarDia(_: Resultado, d: FormData) {
  return ejecutar("cancelar_dia($1, $2)", [texto(d, "dia"), texto(d, "motivo")], (n) =>
    `Día cancelado. ${n === 1 ? "Dimos 1 clase" : `Dimos ${n} clases`} para recuperar.`);
}

export async function reabrirDia(_: Resultado, d: FormData) {
  return ejecutar("reabrir_dia($1)", [texto(d, "dia")], "Las clases de ese día están abiertas de nuevo. Si alguien venía a recuperar, tiene que volver a elegir la clase.");
}

export async function guardarReglas(_: Resultado, d: FormData) {
  return ejecutar("guardar_reglas($1, $2, $3)", [texto(d, "horas"), texto(d, "dias"), texto(d, "max")],
    "Guardamos las reglas. Valen para las faltas nuevas.");
}

const MONTO = { error: "Escribí el monto en pesos, sin centavos. Por ejemplo: 48.000." };

export async function cobrarPausa(_: Resultado, d: FormData) {
  return ejecutar("cobrar_pausa($1)", [texto(d, "pausa") === "si"], "Guardado. Vale para las cuotas que crees desde ahora y para las pausas nuevas.");
}

export async function guardarPlan(_: Resultado, d: FormData) {
  const precio = leerMonto(texto(d, "precio") ?? "");
  if (precio === null) return MONTO;
  const porMes = d.get("cada") === "mes";
  return ejecutar("guardar_plan($1, $2, $3, $4, $5, $6)",
    [texto(d, "plan"), texto(d, "nombre"), texto(d, "descripcion"), porMes ? null : texto(d, "cuantas"), precio, porMes ? texto(d, "cuantas") : null],
    d.has("plan") ? "Guardamos el plan. El precio vale para las cuotas que crees desde ahora." : "Agregamos el plan. Ya se lo podés dar a tus alumnas.");
}

export async function activarPlan(_: Resultado, d: FormData) {
  const activo = d.get("activo") === "si";
  return ejecutar("activar_plan($1, $2)", [texto(d, "plan"), activo], activo ? "El plan se ofrece de nuevo." : "El plan ya no se ofrece. Quienes lo tienen siguen igual.");
}

export async function ponerPlan(_: Resultado, d: FormData) {
  const escrito = texto(d, "monto");
  const monto = escrito ? leerMonto(escrito) : null;
  if (escrito && monto === null) return MONTO;
  const plan = texto(d, "plan");
  return ejecutar("poner_plan($1, $2, $3)", [texto(d, "alumna"), plan, plan ? monto : null],
    !plan ? "Quedó sin plan. No se le crean más cuotas." : monto === null ? "Guardamos su plan. Vale para las cuotas que crees desde ahora." : "Guardamos su plan y creamos la cuota de este mes.");
}

export async function congelarAlumna(_: Resultado, d: FormData) {
  const si = d.get("congelar") === "si";
  return ejecutar("frenar_reservas($1, $2)", [texto(d, "alumna"), si], si ? "Congelamos sus reservas." : "Ya puede reservar de nuevo.");
}

export async function guardarPlanAlumna(_: Resultado, d: FormData) {
  return ejecutar("guardar_plan_alumna($1, $2)", [d.get("ve") === "si", texto(d, "alias")], "Guardamos lo que ven las alumnas.");
}

export async function crearCuotas(_: Resultado, d: FormData) {
  return ejecutar("crear_cuotas($1)", [texto(d, "mes")], (n) =>
    n === 0 ? "Ya estaban todas creadas." : n === 1 ? "Creamos 1 cuota." : `Creamos ${n} cuotas.`);
}

export async function cargarPago(_: Resultado, d: FormData) {
  const monto = leerMonto(texto(d, "monto") ?? "");
  if (monto === null) return MONTO;
  return ejecutar("cargar_pago($1, $2, $3, $4, $5)", [texto(d, "cuota"), monto, texto(d, "fecha"), texto(d, "medio"), Number(texto(d, "debe") ?? -1)], (resta) =>
    resta ? `Pago cargado. Le quedan ${pesos(resta)}.` : "Pago cargado. La cuota está paga.");
}

export async function anularPago(_: Resultado, d: FormData) {
  return ejecutar("anular_pago($1, $2)", [texto(d, "pago"), texto(d, "motivo")], "Pago anulado. Queda en el registro.");
}

export async function cambiarCuota(_: Resultado, d: FormData) {
  const monto = leerMonto(texto(d, "monto") ?? "");
  if (monto === null) return MONTO;
  return ejecutar("cambiar_cuota($1, $2, $3)", [texto(d, "cuota"), monto, texto(d, "motivo")], "Cambiamos el monto.");
}

// La página y el logo se ven sin ingresar: en la demo nadie puede escribir ahí.
export async function guardarPagina(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  const escrito = texto(d, "whatsapp");
  const whatsapp = escrito && normalizarTelefono(escrito);
  if (escrito && !whatsapp) return { error: "Revisá el WhatsApp: característica y número, sin 0 ni 15." };
  const publicada = d.has("publicada");
  return ejecutar("guardar_pagina($1, $2, $3, $4, $5, $6)",
    [publicada, texto(d, "descripcion")?.replace(/\r\n/g, "\n"), texto(d, "direccion"), whatsapp, texto(d, "color")?.toLowerCase(), d.has("precios")],
    publicada ? "Guardamos la página. Está publicada." : "Guardamos la página. Todavía no está publicada.");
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

export async function buscarCandidatas(clase: string) {
  const { usuarioId } = await exigirMiembro();
  return ID.test(clase) ? leerCandidatas(usuarioId, clase) : [];
}

export async function terminarHorario(_: Resultado, d: FormData) {
  return ejecutar("terminar_horario($1)", [texto(d, "horario")], (n) =>
    n === 0 ? "Horario dado de baja."
      : n === 1 ? "Horario dado de baja. Una alumna recuperaba ahí y tiene que elegir otra clase."
        : `Horario dado de baja. ${n} alumnas recuperaban ahí y tienen que elegir otra clase.`);
}

export async function ponerFija(_: Resultado, d: FormData) {
  return ejecutar("poner_fija($1, $2, $3)", [texto(d, "horario"), texto(d, "cama"), texto(d, "alumna")], conChoques("Ya tiene su cama fija. La cuota no cambia: sale de su plan, que se elige en Alumnas."));
}

export async function sacarFija(_: Resultado, d: FormData) {
  return ejecutar("sacar_fija($1, $2)", [texto(d, "horario"), texto(d, "alumna")], "Cama liberada. La cuota no cambia: sale de su plan, que se elige en Alumnas.");
}

export async function cancelarClase(_: Resultado, d: FormData) {
  return ejecutar("cancelar_clase($1, $2)", [texto(d, "clase"), texto(d, "motivo")], (n) =>
    n === 0 ? "Clase cancelada." : `Clase cancelada. ${n === 1 ? "1 alumna tiene" : `${n} alumnas tienen`} una clase para recuperar.`);
}

export async function reabrirClase(_: Resultado, d: FormData) {
  return ejecutar("reabrir_clase($1)", [texto(d, "clase")], "La clase está abierta de nuevo. Si alguien venía a recuperar, tiene que volver a elegirla.");
}

export async function cambiarProfe(_: Resultado, d: FormData) {
  return ejecutar("cambiar_profe($1, $2)", [texto(d, "clase"), texto(d, "profe")], "Cambiamos la profe de esta fecha.");
}

/** La invitación se muestra una sola vez: en la base queda su huella. */
export async function crearInvitacion(_: Resultado, d: FormData): Promise<Resultado> {
  const clave = randomBytes(32).toString("base64url");
  // Va después del #: el navegador no lo manda al servidor, así no queda en registros.
  return ejecutar("dar_acceso($1, $2)", [texto(d, "alumna"), huella(clave)], `${process.env.BETTER_AUTH_URL}/mi/entrar#${clave}`);
}

/** Hace el cambio y después borra la cuenta de ingreso de la alumna, si tenía. */
async function sinCuenta(d: FormData, cambio: string, aviso: string): Promise<Resultado> {
  const { usuarioId } = await exigirMiembro();
  const alumna = texto(d, "alumna");
  const usuario = (await comoUsuario(usuarioId, (db) =>
    db.query<{ usuario_id: string }>("select usuario_id from cuentas_alumna where alumna_id::text = $1", [alumna]))).rows[0]?.usuario_id;
  const r = await ejecutar(cambio, [alumna], aviso);
  // En la demo queda, para el próximo «Entrar como alumna».
  if (usuario && r?.aviso && !DEMO) await (await auth.$context).internalAdapter.deleteUser(usuario).catch((e) => console.error("Cuenta sin borrar:", e.message));
  return r;
}

export async function quitarAcceso(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  return sinCuenta(d, "quitar_acceso($1)", "Ya no puede entrar.");
}

export async function borrarAlumna(_: Resultado, d: FormData) {
  return sinCuenta(d, "borrar_alumna($1)", "Alumna borrada.");
}
