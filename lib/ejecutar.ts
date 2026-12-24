import "server-only";
import { refresh } from "next/cache";
import { after } from "next/server";
import { mandarAvisos } from "./avisos";
import { comoUsuario } from "./base";
import type { Resultado } from "./formato";

// La pantalla mostraba algo que ya no es así: repetirlo no sirve, hay que ver lo último.
const VIEJA = /^(No encontramos (es[ae]|a es[ae]) |Esa cama (ya tiene|no existe|se acaba)|Esa alumna (ya (no )?tiene|no está)|Esa clase (ya|está|no se puede)|Ese plan ya|Ese día no (hay|quedan) clases|En esos días no quedan|No quedan camas libres|Podés tener hasta 3 novedades)/;

// Los permisos y las reglas están en las funciones de PostgreSQL: base/*.sql.
export async function ejecutarComo(usuarioId: string, sql: string, datos: unknown[], aviso: string | ((r: any) => string)): Promise<Resultado> {
  let r;
  try {
    r = await comoUsuario(usuarioId, async (db) => (await db.query(`select ${sql} as r`, datos)).rows[0].r);
  } catch (error) {
    const { code, message: crudo } = error as { code?: string; message: string };
    // Los montos, escritos igual que en el resto de la pantalla.
    const message = crudo.replace(/\$(?=\d)/g, "$\u00a0");
    // Algo cambió mientras la pantalla estaba abierta. Va como aviso: al actualizar, el formulario puede desaparecer.
    if (code === "HC001") {
      refresh();
      return { aviso: message, viejo: true };
    }
    // P0001 y 42501 son los mensajes que escribimos nosotros para la persona.
    if (code === "P0001" && VIEJA.test(message)) {
      refresh();
      return { aviso: `${message} Ahora ves lo último.`, viejo: true };
    }
    if (code === "P0001" || (code === "42501" && /^(Solo la dueña|Tu cuenta)/.test(message))) return { error: message };
    console.error("No se pudo guardar:", code, message);
    return { error: "No pudimos guardar el cambio. Probá de nuevo." };
  }
  refresh();
  // Casi cualquier cambio puede liberar un lugar o tocar una clase: se mira siempre, y la base dice si hay a quién avisar.
  after(() => mandarAvisos(usuarioId));
  return { aviso: typeof aviso === "string" ? aviso : aviso(r) };
}
