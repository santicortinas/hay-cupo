import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";
import * as webpush from "web-push";

// GRUPO=1 usa otros puertos y otra base: así se puede correr una parte de las pruebas al lado de la otra.
const grupo = Number(process.env.GRUPO ?? 0);
// Claves de un solo uso para la base de pruebas. Los procesos hijos heredan estas mismas.
const clave = () => randomBytes(16).toString("hex");
const url = (usuario: string) => `postgres://${usuario}:${clave()}@localhost:${5434 + grupo * 10}/postgres`;
process.env.BASE_ADMIN_URL ??= url("postgres");
process.env.BASE_APP_URL ??= url("hc_app");
process.env.BASE_AUTH_URL ??= url("hc_auth");
process.env.BETTER_AUTH_SECRET ??= clave();
process.env.BETTER_AUTH_URL ??= `http://localhost:${3100 + grupo * 10}`;
process.env.CLAVE_INVENTADA ??= clave();
process.env.CRON_SECRET ??= clave();

// Los mails llegan a un servidor que abre la prueba, nunca a un servicio de verdad.
process.env.MAIL_CLAVE ??= clave();
process.env.MAIL_DESDE = "Hay Cupo <no-responder@prueba.test>";
process.env.MAIL_URL = `http://localhost:${3105 + grupo * 10}/emails`;

const avisos = webpush.generateVAPIDKeys();
process.env.AVISOS_PUBLICA ??= avisos.publicKey;
process.env.AVISOS_PRIVADA ??= avisos.privateKey;

// La demo corre aparte, con su propia base.
const urlDemo = (usuario: string) => `postgres://${usuario}:${clave()}@localhost:5435/postgres`;
process.env.DEMO_ADMIN_URL ??= urlDemo("postgres");
process.env.DEMO_DEMO_URL ??= urlDemo("hc_demo");

export default defineConfig({
  testDir: "pruebas",
  reporter: "list",
  // Todas comparten la misma base: de a una, para que ninguna cuente filas mientras otra escribe.
  workers: 1,
  use: { baseURL: process.env.BETTER_AUTH_URL, channel: "msedge" },
  webServer: [
    {
      command: "node scripts/local.mjs prueba",
      url: `${process.env.BETTER_AUTH_URL}/ingresar`,
      timeout: 60_000,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    },
    // La demo la usan demo.spec.ts y administrar.spec.ts, que van en el grupo 0.
    ...(grupo ? [] : [{
      command: "node scripts/local.mjs demo",
      url: "http://localhost:3200/ingresar",
      env: {
        BASE_ADMIN_URL: process.env.DEMO_ADMIN_URL,
        BASE_DEMO_URL: process.env.DEMO_DEMO_URL,
        BASE_APP_URL: urlDemo("hc_app"),
        BASE_AUTH_URL: urlDemo("hc_auth"),
        BETTER_AUTH_URL: "http://localhost:3200",
      },
      timeout: 60_000,
      gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5_000 },
    }]),
  ],
});
