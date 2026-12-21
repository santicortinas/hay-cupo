import "server-only";
import { Pool, type PoolClient } from "pg";

// Neon corta las conexiones quietas. Sin escuchar el error, ese corte tiraría abajo la app; así se abre otra y listo.
export function abrirPool(connectionString?: string) {
  const avisar = (error: Error) => console.error("Se cortó una conexión:", error.message);
  // En la conexión, por si se corta mientras trabaja; en el grupo, por si estaba quieta.
  return new Pool({ connectionString }).on("connect", (db) => db.on("error", avisar)).on("error", avisar);
}

const pool = abrirPool(process.env.BASE_APP_URL);

// Toda consulta de la app pasa por acá: PostgreSQL decide qué filas ve esta persona.
export async function comoUsuario<T>(usuarioId: string, consultar: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("select set_config('app.usuario', $1, true)", [usuarioId]);
    const resultado = await consultar(db);
    await db.query("commit");
    return resultado;
  } catch (error) {
    await db.query("rollback").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}
