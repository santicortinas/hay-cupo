import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { comoUsuario } from "./base";
import type { PlanPublico } from "./formato";
import { auth } from "./ingreso";

export type Pagina = {
  nombre: string; publicada: boolean; descripcion: string | null; direccion: string | null; whatsapp: string | null;
  color: string; logo: number | null; prueba: { detalle: string | null } | null; fotos: string[]; preguntas: { pregunta: string; respuesta: string }[]; horarios: { dia: number; horas: string[] }[]; /** Solo si el estudio elige mostrarlo. */ lugares: { fecha: string; hora: string; hay: boolean }[] | null; planes: PlanPublico[] | null;
};

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Sin ingresar va vacío, y la base solo devuelve lo publicado.
const visitante = async () => (await auth.api.getSession({ headers: await headers() }))?.user.id ?? "";

export const leerPagina = cache(async (slug: string) => {
  if (!SLUG.test(slug)) return null;
  return comoUsuario(await visitante(), async (db) =>
    (await db.query<{ p: Pagina | null }>("select pagina_publica($1) as p", [slug])).rows[0]?.p ?? null);
});

export async function leerLogo(slug: string, version: string) {
  if (!SLUG.test(slug) || !/^\d{1,15}$/.test(version)) return null;
  return comoUsuario(await visitante(), async (db) =>
    (await db.query<{ logo: Buffer; tipo: string; publicada: boolean }>("select * from logo_publico($1, $2)", [slug, version])).rows[0] ?? null);
}

export async function leerFoto(slug: string, id: string) {
  if (!SLUG.test(slug) || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return null;
  return comoUsuario(await visitante(), async (db) =>
    (await db.query<{ imagen: Buffer; publicada: boolean }>("select * from foto_publica($1, $2)", [slug, id])).rows[0] ?? null);
}
