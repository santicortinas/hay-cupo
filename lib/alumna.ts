import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";
import { comoUsuario } from "./base";
import { reiniciarDemo } from "./demo";
import type { PanelAlumna } from "./formato";

export const COOKIE = "hc_alumna";
/** En la base va la huella: con una copia de la base no se puede entrar como nadie. */
export const huella = (clave: string) => createHash("sha256").update(clave).digest();

export const miHuella = async () => {
  const clave = (await cookies()).get(COOKIE)?.value;
  return clave ? huella(clave) : null;
};

export async function leerPanel(h: Buffer): Promise<PanelAlumna | null> {
  await reiniciarDemo();
  try {
    return await comoUsuario("", async (db) => (await db.query("select alumna_panel($1) as p", [h])).rows[0].p);
  } catch (error) {
    // El enlace se anuló o nunca existió.
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
}

export const miPanel = cache(async () => {
  const h = await miHuella();
  return h && leerPanel(h);
});

export async function guardarEnlace(clave: string) {
  (await cookies()).set(COOKIE, clave, {
    httpOnly: true, sameSite: "lax", path: "/mi", maxAge: 60 * 60 * 24 * 365,
    secure: process.env.BETTER_AUTH_URL?.startsWith("https:"),
  });
}
