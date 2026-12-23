// Prepara una base de Neon. Se puede repetir: solo aplica lo que falta.
//   npm run publicar-base            la demo, con .env.neon y .env.vercel
//   npm run publicar-base -- real    la app para estudios reales, con .env.neon-real y .env.vercel-real
// 1. En .env.neon van BASE_ADMIN_URL (la conexión directa de Neon, sin "-pooler") y BETTER_AUTH_URL (la dirección de la app).
// 2. Deja en .env.vercel las variables para pegar en Vercel. La de administradora no va ahí.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";
import * as webpush from "web-push";
import { migrar } from "./migrar.mjs";

const demo = process.argv[2] !== "real";
const NEON = demo ? ".env.neon" : ".env.neon-real";
const VERCEL = demo ? ".env.vercel" : ".env.vercel-real";

const salir = (mensaje) => {
  console.error(mensaje);
  process.exit(1);
};
if (!existsSync(NEON)) salir(`Falta el archivo ${NEON} con BASE_ADMIN_URL y BETTER_AUTH_URL.`);
// Lo primero que se carga gana: así vale la dirección corregida en el archivo de Neon.
loadEnvFile(NEON);
if (existsSync(VERCEL)) loadEnvFile(VERCEL);
const { BASE_ADMIN_URL, BETTER_AUTH_URL } = process.env;
if (!BASE_ADMIN_URL) salir(`Falta BASE_ADMIN_URL en ${NEON}.`);
if (BETTER_AUTH_URL && !/^https:\/\//.test(BETTER_AUTH_URL)) salir("BETTER_AUTH_URL tiene que empezar con https://.");
const admin = new URL(BASE_ADMIN_URL);
if (!admin.hostname.endsWith(".neon.tech")) salir("BASE_ADMIN_URL no es de Neon.");
if (!admin.hostname.includes("sa-east-1")) salir("El proyecto de Neon tiene que estar en São Paulo: más lejos, la app andaría lenta.");
if (admin.hostname.includes("-pooler")) salir('Usá la conexión directa: en Neon, apagá "Connection pooling" y copiala de nuevo.');

const clave = () => `${randomBytes(24).toString("hex")}Aa_1`;
// La app usa la conexión compartida (-pooler): en Vercel se abren y cierran muchas copias.
const url = (variable, usuario) => {
  const u = new URL(admin);
  u.username = usuario;
  u.password = clave();
  u.hostname = u.hostname.replace(".", "-pooler.");
  u.search = "?sslmode=verify-full";
  // Se conserva la de antes solo si es de esta misma base: después de una mudanza, la app no puede seguir en la vieja.
  const antes = process.env[variable];
  return antes && new URL(antes).host === u.host && new URL(antes).pathname === u.pathname ? antes : u.href;
};
const avisos = webpush.generateVAPIDKeys();
const variables = {
  BASE_APP_URL: url("BASE_APP_URL", "hc_app"),
  BASE_AUTH_URL: url("BASE_AUTH_URL", "hc_auth"),
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? clave(),
  BETTER_AUTH_URL: BETTER_AUTH_URL ?? "",
  // Para los avisos al celular. Si cambian, cada alumna los tiene que activar de nuevo.
  AVISOS_PUBLICA: process.env.AVISOS_PRIVADA ? process.env.AVISOS_PUBLICA : avisos.publicKey,
  AVISOS_PRIVADA: process.env.AVISOS_PRIVADA ?? avisos.privateKey,
  // Con esta clave el reloj de Vercel pide los recordatorios del día antes.
  CRON_SECRET: process.env.CRON_SECRET ?? clave(),
  // Lo que enciende los botones sin contraseña y el borrado diario: nunca en la app real.
  ...(demo && { BASE_DEMO_URL: url("BASE_DEMO_URL", "hc_demo"), CLAVE_INVENTADA: process.env.CLAVE_INVENTADA ?? clave(), DEMO: "1" }),
};
writeFileSync(VERCEL, Object.entries(variables).map(([k, v]) => `${k}=${v}\n`).join(""));

admin.search = "?sslmode=verify-full";
const db = new pg.Client({ connectionString: admin.href });
await db.connect();
await migrar(db, {
  usuarios: [variables.BASE_APP_URL, variables.BASE_AUTH_URL, variables.BASE_DEMO_URL].filter(Boolean), clave: variables.CLAVE_INVENTADA, demo,
});
// Por si se perdió .env.vercel y la contraseña es nueva.
if (demo) await db.query('update auth."account" set "password" = $1', [await hashPassword(variables.CLAVE_INVENTADA)]);
await db.end();
if (!BETTER_AUTH_URL) console.log(`Falta la dirección de Vercel: cargala en ${NEON} como BETTER_AUTH_URL y repetí este comando.`);
console.log(`La base está lista. Pegá el contenido de ${VERCEL} en Vercel, en Environment Variables.`);
