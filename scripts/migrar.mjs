import { readdirSync, readFileSync } from "node:fs";
import { cargarInventados } from "../base/inventados.mjs";

// Deja la base al día. La usan la copia local y scripts/publicar.mjs.
// `usuarios`: las direcciones de conexión de los usuarios limitados. `clave`: carga los datos inventados si está vacía.
export async function migrar(db, { usuarios, clave = "", demo = false }) {
  const enTransaccion = async (hacer) => {
    await db.query("begin");
    try {
      await hacer();
      await db.query("commit");
    } catch (error) {
      await db.query("rollback");
      throw error;
    }
  };
  // La demo borra todo cada día: nunca sobre una base con estudios que no sea ya la demo.
  const hay = async (tabla) => (await db.query("select to_regclass($1) as t", [tabla])).rows[0].t;
  if (demo && (await hay("public.estudios")) && !(await hay("public.demo")) && (await db.query("select from estudios limit 1")).rowCount)
    throw new Error("Esta base ya tiene estudios y no es la demo. No se tocó nada.");
  if (!demo && (await hay("public.demo"))) throw new Error("Esta base es la de la demo: se borra todos los días. No se tocó nada.");
  for (const url of usuarios) {
    const { username, password } = new URL(url);
    const existe = (await db.query("select from pg_roles where rolname = $1", [username])).rowCount;
    await db.query(`${existe ? "alter" : "create"} role ${db.escapeIdentifier(username)} login password ${db.escapeLiteral(decodeURIComponent(password))}`);
  }
  await db.query("create table if not exists migraciones (archivo text primary key)");
  const hechas = new Set((await db.query("select archivo from migraciones")).rows.map((r) => r.archivo));
  const archivos = readdirSync("base").filter((f) => f.endsWith(".sql")).sort().map((f) => [f, `base/${f}`]);
  for (const [archivo, ruta] of demo ? [...archivos, ["demo", "demo/permisos.sql"]] : archivos) {
    if (hechas.has(archivo)) continue;
    await enTransaccion(async () => {
      await db.query(readFileSync(ruta, "utf8"));
      await db.query("insert into migraciones values ($1)", [archivo]);
    });
  }
  if (clave && !(await db.query("select from estudios limit 1")).rowCount) await enTransaccion(() => cargarInventados(db, clave));
}
