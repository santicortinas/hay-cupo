import "server-only";
import { refresh } from "next/cache";
import { comoUsuario } from "./base";
import type { Resultado } from "./formato";

// Los permisos y las reglas están en las funciones de PostgreSQL: base/*.sql.
export async function ejecutarComo(usuarioId: string, sql: string, datos: unknown[], aviso: string | ((r: any) => string)): Promise<Resultado> {
  let r;
  try {
    r = await comoUsuario(usuarioId, async (db) => (await db.query(`select ${sql} as r`, datos)).rows[0].r);
  } catch (error) {
    const { code, message } = error as { code?: string; message: string };
    // P0001 y 42501 son los mensajes que escribimos nosotros para la persona.
    if (code === "P0001" || (code === "42501" && /^(Solo la dueña|Tu enlace)/.test(message))) return { error: message };
    console.error("No se pudo guardar:", code, message);
    return { error: "No pudimos guardar el cambio. Probá de nuevo." };
  }
  refresh();
  return { aviso: typeof aviso === "string" ? aviso : aviso(r) };
}
