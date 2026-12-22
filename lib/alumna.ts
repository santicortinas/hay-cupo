import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { comoUsuario } from "./base";
import { reiniciarDemo } from "./demo";
import type { PanelAlumna, Plan, Progreso } from "./formato";
import { auth } from "./ingreso";

/** En la base va la huella de la invitación: con una copia de la base no se puede usar. */
export const huella = (clave: string) => createHash("sha256").update(clave).digest();

export const exigirSesion = cache(async () => {
  const sesion = await auth.api.getSession({ headers: await headers() });
  if (!sesion) redirect("/ingresar");
  return sesion.user.id;
});

/** null: la cuenta existe, pero no es de una alumna o ya no tiene acceso. */
async function leer<T>(funcion: "alumna_panel" | "alumna_progreso" | "alumna_plan"): Promise<T | null> {
  const usuario = await exigirSesion();
  await reiniciarDemo();
  try {
    return await comoUsuario(usuario, async (db) => (await db.query(`select ${funcion}() as p`)).rows[0].p);
  } catch (error) {
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
}

export const leerPanel = () => leer<PanelAlumna>("alumna_panel");
export const leerProgreso = () => leer<Progreso>("alumna_progreso");
/** null también si el estudio eligió no mostrar cuotas ni precios. */
export const leerPlan = () => leer<Plan>("alumna_plan");
