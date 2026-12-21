import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { comoUsuario } from "./base";
import { reiniciarDemo } from "./demo";
import type { PanelAlumna } from "./formato";
import { auth } from "./ingreso";

/** En la base va la huella de la invitación: con una copia de la base no se puede usar. */
export const huella = (clave: string) => createHash("sha256").update(clave).digest();

export const exigirSesion = cache(async () => {
  const sesion = await auth.api.getSession({ headers: await headers() });
  if (!sesion) redirect("/ingresar");
  return sesion.user.id;
});

/** null: la cuenta existe, pero no es de una alumna o ya no tiene acceso. */
export async function leerPanel(): Promise<PanelAlumna | null> {
  const usuario = await exigirSesion();
  await reiniciarDemo();
  try {
    return await comoUsuario(usuario, async (db) => (await db.query("select alumna_panel() as p")).rows[0].p);
  } catch (error) {
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
}
