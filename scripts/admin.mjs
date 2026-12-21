// Tareas de quien administra la app, desde su computadora.
//   node scripts/admin.mjs alta <base> "Nombre del estudio" "Nombre de la dueña" mail
//   node scripts/admin.mjs clave <base> mail                 (contraseña nueva para una dueña o profe)
//   node scripts/admin.mjs copiar <base>                     (guarda todo en la carpeta copias)
//   node scripts/admin.mjs recuperar <base> copias/archivo   (solo en una base sin estudios)
// <base>: local, real o demo.
import { randomInt } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";

const LETRAS = "abcdefghijkmnpqrstuvwxyz23456789";
const nuevaClave = () => Array.from({ length: 12 }, () => LETRAS[randomInt(LETRAS.length)]).join("");

export async function enTransaccion(db, hacer, modo = "") {
  await db.query(`begin ${modo}`);
  try {
    const resultado = await hacer();
    await db.query("commit");
    return resultado;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

const limpio = (texto) => String(texto ?? "").trim().replace(/\s+/g, " ");

export async function alta(db, estudio, duena, mailEscrito) {
  const nombre = limpio(estudio);
  const persona = limpio(duena);
  const mail = limpio(mailEscrito).toLowerCase();
  const slug = nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug || nombre.length > 80 || !persona || persona.length > 80) throw new Error("Revisá el nombre del estudio y el de la dueña: hasta 80 letras.");
  if (mail.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Error("Revisá el mail.");
  // Direcciones que ya usa la app.
  if (["panel", "ingresar", "api", "mi"].includes(slug)) throw new Error("Ese nombre no se puede usar. Probá con «Estudio» adelante.");
  if ((await db.query("select from estudios where slug = $1", [slug])).rowCount) throw new Error("Ya hay un estudio con ese nombre.");
  if ((await db.query('select from auth."user" where "email" = $1', [mail])).rowCount) throw new Error("Ese mail ya tiene una cuenta.");
  const clave = nuevaClave();
  const contrasena = await hashPassword(clave);
  await enTransaccion(db, async () => {
    const usuario = (await db.query(
      `insert into auth."user" ("id", "name", "email", "emailVerified") values (gen_random_uuid(), $1, $2, false) returning id`, [persona, mail])).rows[0].id;
    await db.query(
      `insert into auth."account" ("id", "accountId", "providerId", "userId", "password", "updatedAt")
       values (gen_random_uuid(), $1, 'credential', $1, $2, now())`, [usuario, contrasena]);
    await db.query(
      `with e as (insert into estudios (slug, nombre) values ($1, $2) returning id)
       insert into miembros (estudio_id, usuario_id, rol, nombre, clave_provisoria) select id, $3, 'duena', $4, true from e`,
      [slug, nombre, usuario, persona]);
  });
  return { slug, mail, clave };
}

export async function claveNueva(db, mailEscrito) {
  const mail = limpio(mailEscrito).toLowerCase();
  const clave = nuevaClave();
  const contrasena = await hashPassword(clave);
  await enTransaccion(db, async () => {
    const usuario = (await db.query(
      `update auth."account" c set "password" = $2, "updatedAt" = now() from auth."user" u
       where u."id" = c."userId" and u."email" = $1 and c."providerId" = 'credential' returning u."id"`, [mail, contrasena])).rows[0]?.id;
    if (!usuario) throw new Error("No hay una cuenta con ese mail.");
    await db.query('delete from auth."session" where "userId" = $1', [usuario]);
    await db.query("update miembros set clave_provisoria = true where usuario_id = $1", [usuario]);
  });
  return { mail, clave };
}

// Las sesiones no se copian: después de recuperar, se ingresa de nuevo.
const tablas = async (db) => (await db.query(
  `select c.oid::regclass::text as tabla from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'r' and n.nspname in ('public', 'auth') and c.relname not in ('migraciones', 'demo', 'session', 'verification', 'rateLimit')
   order by 1`)).rows.map((r) => r.tabla);

const migraciones = async (db) => (await db.query("select archivo from migraciones where archivo <> 'demo' order by 1")).rows.map((r) => r.archivo);

export const copiar = (db) =>
  // Una sola foto de la base: si alguien guarda algo mientras tanto, no queda a medias.
  enTransaccion(db, async () => {
    const datos = {};
    for (const t of await tablas(db)) datos[t] = (await db.query(`select coalesce(json_agg(t), '[]')::text as j from ${t} t`)).rows[0].j;
    return JSON.stringify({ migraciones: await migraciones(db), datos });
  }, "isolation level repeatable read read only");

export async function recuperar(db, copia) {
  const { migraciones: antes, datos } = JSON.parse(copia);
  if (String(antes) !== String(await migraciones(db))) throw new Error("La copia es de otra versión de la app. Usá el código de esa fecha.");
  return enTransaccion(db, async () => {
    if ((await db.query('select from estudios union all select from auth."user" limit 1')).rowCount) throw new Error("Esta base ya tiene datos. Recuperá en una base nueva.");
    const todas = await tablas(db);
    // Hay tablas que se necesitan entre sí: se sueltan las relaciones y se vuelven a crear al final, que además revisa la copia.
    const relaciones = (await db.query(
      `select conrelid::regclass::text as tabla, quote_ident(conname) as nombre, pg_get_constraintdef(oid) as definicion
       from pg_constraint where contype = 'f' and conrelid::regclass::text = any($1)`, [todas])).rows;
    for (const x of relaciones) await db.query(`alter table ${x.tabla} drop constraint ${x.nombre}`);
    // Los cálculos automáticos ya están hechos en la copia.
    for (const t of todas) await db.query(`alter table ${t} disable trigger user`);
    for (const t of todas) {
      await db.query(`insert into ${t} overriding system value select * from json_populate_recordset(null::${t}, $1::json)`, [datos[t] ?? "[]"]);
      const { rowCount } = await db.query("select from pg_attribute where attrelid = $1::regclass and attname = 'id' and attidentity <> ''", [t]);
      if (rowCount) await db.query(`select setval(pg_get_serial_sequence($1, 'id'), coalesce(max(id), 0) + 1, false) from ${t}`, [t]);
    }
    for (const x of relaciones) await db.query(`alter table ${x.tabla} add constraint ${x.nombre} ${x.definicion}`);
    for (const t of todas) await db.query(`alter table ${t} enable trigger user`);
  });
}

async function correr() {
  const [tarea, base, ...datos] = process.argv.slice(2);
  const archivo = { local: ".env.local", real: ".env.neon-real", demo: ".env.neon" }[base];
  let db;
  try {
    if (!archivo || !["alta", "clave", "copiar", "recuperar"].includes(tarea)) throw new Error("Mirá cómo se usa al principio de scripts/admin.mjs.");
    loadEnvFile(archivo);
    const url = new URL(process.env.BASE_ADMIN_URL);
    if (base !== "local") url.search = "?sslmode=verify-full";
    db = new pg.Client({ connectionString: url.href });
    await db.connect();
    if (tarea === "copiar") {
      mkdirSync("copias", { recursive: true });
      const destino = `copias/${base}-${new Date().toISOString().slice(0, 16).replace(":", "")}.json`;
      writeFileSync(destino, await copiar(db), { flag: "wx" });
      console.log(`Copia guardada en ${destino}. Tiene datos personales: no la compartas.`);
    } else if (tarea === "recuperar") {
      await recuperar(db, readFileSync(datos[0], "utf8"));
      console.log("Datos recuperados.");
    } else {
      const r = tarea === "alta" ? await alta(db, ...datos) : await claveNueva(db, ...datos);
      console.log(`Mail: ${r.mail}\nContraseña provisoria: ${r.clave}\nPasásela por un medio privado; la cambia en Ajustes.${r.slug ? `\nPágina: /${r.slug}` : ""}`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await db?.end();
  }
}

// Solo si se corre directo, no cuando lo usan las pruebas.
if (process.argv[1]?.endsWith("admin.mjs")) correr();
