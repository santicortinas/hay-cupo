import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { cache } from "react";
import { comoUsuario } from "./base";
import { reiniciarDemo } from "./demo";
import type { AvisoGuardado, ClaseAgenda, EstudioAlumna, MarcaEstudio, PanelAlumna, Plan, Progreso } from "./formato";
import { auth, pedirIngreso } from "./ingreso";

/** En la base va la huella de la invitación: con una copia de la base no se puede usar. */
export const huella = (clave: string) => createHash("sha256").update(clave).digest();

export const exigirSesion = cache(async () => {
  const sesion = await auth.api.getSession({ headers: await headers() });
  if (!sesion) return pedirIngreso();
  return sesion.user.id;
});

/** null: la cuenta existe, pero no es de una alumna o ya no tiene acceso. */
async function leer<T>(funcion: "alumna_panel" | "alumna_progreso" | "alumna_plan" | "alumna_agenda" | "alumna_estudio"): Promise<T | null> {
  const usuario = await exigirSesion();
  await reiniciarDemo();
  try {
    return await comoUsuario(usuario, async (db) => (await db.query(`select ${funcion}() as p`)).rows[0].p);
  } catch (error) {
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
}

const conTarde = (opciones: PanelAlumna["opciones"], horas: number) =>
  opciones.map((o) => ({ ...o, tarde: Date.parse(`${o.fecha}T${o.hora}-03:00`) - Date.now() < horas * 3_600_000 }));

export async function leerPanel() {
  const p = await leer<PanelAlumna>("alumna_panel");
  return p && { ...p, opciones: conTarde(p.opciones, p.horas) };
}

/** Por qué clases puede cambiar una suya. Solo para una que todavía está a tiempo. */
export async function leerCambios(lugar: string, horas: number) {
  const usuario = await exigirSesion();
  return conTarde(await comoUsuario(usuario, async (db) => (await db.query("select alumna_cambios($1) as r", [lugar])).rows[0].r), horas);
}
export const leerProgreso = () => leer<Progreso>("alumna_progreso");
/** null también si el estudio eligió no mostrar cuotas ni precios. */
export const leerPlan = () => leer<Plan>("alumna_plan");

export const leerAgenda = () => leer<ClaseAgenda[]>("alumna_agenda");
export const leerEstudio = () => leer<EstudioAlumna>("alumna_estudio");

export const leerMarca = cache(async () =>
  comoUsuario(await exigirSesion(), async (db) => (await db.query<{ m: MarcaEstudio }>("select mi_marca() as m")).rows[0].m));

/** La campanita, también para la dueña y las profes. */
export const leerAvisos = async () =>
  comoUsuario(await exigirSesion(), async (db) => (await db.query<{ a: AvisoGuardado[] }>("select mis_avisos() as a")).rows[0].a);
export const leerSinVer = async () =>
  comoUsuario(await exigirSesion(), async (db) => (await db.query<{ n: number }>("select avisos_sin_ver() as n")).rows[0].n);
