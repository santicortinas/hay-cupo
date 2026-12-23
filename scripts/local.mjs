// Levanta PostgreSQL y la app en esta computadora, sin Docker.
//   dev:     node scripts/local.mjs          (guarda los datos en .datos)
//   celular: node scripts/local.mjs celular  (igual que dev, pero se abre desde el teléfono en el mismo wifi)
//   demo:    npm run demo                    (como va a quedar publicada; base nueva que se borra al terminar)
//   pruebas: node scripts/local.mjs prueba   (base nueva que se borra al terminar)
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { loadEnvFile } from "node:process";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import * as webpush from "web-push";
import { migrar } from "./migrar.mjs";

const demo = process.argv[2] === "demo";
const prueba = demo || process.argv[2] === "prueba";
const celular = process.argv[2] === "celular";

if (demo) {
  const clave = () => randomBytes(24).toString("hex");
  const url = (usuario) => `postgres://${usuario}:${clave()}@localhost:5435/postgres`;
  process.env.DEMO = "1";
  process.env.BASE_ADMIN_URL ??= url("postgres");
  process.env.BASE_APP_URL ??= url("hc_app");
  process.env.BASE_AUTH_URL ??= url("hc_auth");
  process.env.BASE_DEMO_URL ??= url("hc_demo");
  process.env.BETTER_AUTH_SECRET ??= clave();
  process.env.BETTER_AUTH_URL ??= "http://localhost:3200";
  process.env.CLAVE_INVENTADA ??= clave();
}
if (!prueba) {
  // Claves al azar por computadora: no hay ninguna en el código.
  if (!existsSync(".env.local")) {
    const clave = () => randomBytes(24).toString("hex");
    const url = (usuario) => `postgres://${usuario}:${clave()}@localhost:5433/postgres`;
    writeFileSync(
      ".env.local",
      `BASE_ADMIN_URL=${url("postgres")}
BASE_APP_URL=${url("hc_app")}
BASE_AUTH_URL=${url("hc_auth")}
BETTER_AUTH_SECRET=${clave()}
BETTER_AUTH_URL=http://localhost:3000
# Contraseña de todas las cuentas inventadas, por ejemplo duena@aljibe.test y belen@aljibe.test
CLAVE_INVENTADA=${randomBytes(6).toString("hex")}
`,
    );
  }
  loadEnvFile(".env.local");
  // Para los avisos al celular. Se agregan una vez: si cambian, hay que activar los avisos de nuevo.
  if (!process.env.CRON_SECRET) {
    process.env.CRON_SECRET = randomBytes(24).toString("hex");
    appendFileSync(".env.local", `CRON_SECRET=${process.env.CRON_SECRET}\n`);
  }
  if (!process.env.AVISOS_PRIVADA) {
    const { publicKey, privateKey } = webpush.generateVAPIDKeys();
    appendFileSync(".env.local", `AVISOS_PUBLICA=${publicKey}\nAVISOS_PRIVADA=${privateKey}\n`);
    loadEnvFile(".env.local");
  }
}
if (celular) {
  // La red de tu casa; se saltean las internas de programas como Docker o WSL.
  const ip = Object.entries(networkInterfaces()).filter(([n]) => !/vEthernet|WSL|Docker|VirtualBox|VMware/i.test(n))
    .flatMap(([, d]) => d).find((d) => d.family === "IPv4" && !d.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(d.address))?.address;
  if (!ip) {
    console.error("No encontramos tu red wifi. Conectate y probá de nuevo.");
    process.exit(1);
  }
  process.env.BETTER_AUTH_URL = `http://${ip}:3000`;
  process.env.ORIGEN_CELULAR = ip;
  console.log(`\nAbrí en el teléfono, con el mismo wifi: http://${ip}:3000\nCtrl+C para cerrar.\n`);
}

const { BASE_ADMIN_URL, BASE_APP_URL, BASE_AUTH_URL, BASE_DEMO_URL, BETTER_AUTH_URL, CLAVE_INVENTADA } = process.env;
const admin = new URL(BASE_ADMIN_URL);
const carpeta = `.datos/${demo ? "demo" : prueba ? `prueba${process.env.GRUPO ?? ""}` : "dev"}`;
const ocupado = await new Promise((resolver) => {
  const s = connect(Number(admin.port), "localhost");
  s.on("connect", () => (s.destroy(), resolver(true))).on("error", () => resolver(false));
});
if (ocupado) {
  console.error(`El puerto ${admin.port} está ocupado: cerrá la otra copia de la base (postgres.exe) y probá de nuevo.`);
  process.exit(1);
}
if (prueba) rmSync(carpeta, { recursive: true, force: true });

const postgres = new EmbeddedPostgres({
  databaseDir: carpeta,
  port: Number(admin.port),
  user: admin.username,
  password: admin.password,
  persistent: !prueba,
  authMethod: "scram-sha-256",
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  // Sin procesos auxiliares de lectura: en Windows uno quedaba vivo al cortar y ocupaba el puerto.
  postgresFlags: ["-c", "io_method=sync"],
  onLog: () => {},
});
if (!existsSync(`${carpeta}/PG_VERSION`)) await postgres.initialise();
await postgres.start();

const db = new pg.Client({ connectionString: BASE_ADMIN_URL });
await db.connect();
await migrar(db, { usuarios: [BASE_APP_URL, BASE_AUTH_URL, ...(demo ? [BASE_DEMO_URL] : [])], clave: CLAVE_INVENTADA, demo });
await db.end();

const next = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", prueba ? "start" : "dev", "-p", new URL(BETTER_AUTH_URL).port,
    // Sin esto, cualquiera en el mismo wifi podría abrir la app mientras programás.
    "-H", celular ? "0.0.0.0" : "localhost"],
  { stdio: "inherit" },
);
const cerrar = async () => {
  next.kill();
  await postgres.stop();
  process.exit();
};
next.on("exit", cerrar);
process.on("SIGINT", cerrar);
process.on("SIGTERM", cerrar);
