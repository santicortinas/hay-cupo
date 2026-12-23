import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Client } from "pg";
import * as webpush from "web-push";

const huella = (clave: string) => createHash("sha256").update(clave).digest();

test.describe("a quién se le avisa", () => {
  let db: Client;
  let duena: string;
  const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
  const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
  const pendientes = async () => (await db.query("select endpoint from avisos_pendientes()")).rows.map((r) => r.endpoint).sort();
  /** Le da cuenta, una clase para recuperar y un dispositivo. */
  const preparar = async (nombre: string, usuario: string) => {
    const id = await uno("select id from alumnas where nombre = $1", [nombre]);
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ($1, $1, $1 || '@prueba.test', false)`, [usuario]);
    await soy(duena);
    await db.query("select dar_acceso($1, $2)", [id, huella(usuario)]);
    await db.query("select aceptar_invitacion($1, $2)", [huella(usuario), usuario]);
    await db.query("insert into recuperaciones (estudio_id, alumna_id, vence) select estudio_id, id, hoy() + 40 from alumnas where id = $1", [id]);
    await soy(usuario);
    await db.query("select alumna_avisos($1, 'p', 'a')", [`https://fcm.googleapis.com/${usuario}`]);
  };

  test.beforeAll(async () => {
    db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
    await db.connect();
    duena = await uno(`select id from auth."user" where email = 'duena@aljibe.test'`);
  });
  test.afterAll(() => db.end());
  test.beforeEach(async () => {
    await db.query("begin");
    await soy(duena);
    await db.query("select asegurar_clases()");
    await db.query("select exigir_pago(false)");
  });
  test.afterEach(() => db.query("rollback"));

  test("avisa una vez a cada una, y de nuevo solo si la clase se llenó y se volvió a liberar", async () => {
    await preparar("Carla N.", "u-carla");
    await preparar("Sol M.", "u-sol");
    const llena = (await uno("select alumna_panel()")).opciones.find((o: any) => !o.libre).clase;
    for (const u of ["u-carla", "u-sol"]) {
      await soy(u);
      await db.query("select alumna_alerta($1, true)", [llena]);
    }
    expect(await pendientes()).toEqual([]);
    await soy(duena);
    const lugar = await uno("select id from lugares where clase_id = $1 and falta_avisada is null order by cama limit 1", [llena]);
    await db.query("select cargar_falta($1, null, false)", [lugar]);
    const [carla, sol] = ["u-carla", "u-sol"].map((u) => `https://fcm.googleapis.com/${u}`);
    expect(await pendientes()).toEqual([carla, sol]);
    expect(await pendientes()).toEqual([]);
    // Sol lo toma: la clase se llena, y Carla queda lista para la próxima.
    await soy("u-sol");
    await db.query("select alumna_reservar($1)", [llena]);
    expect(await pendientes()).toEqual([]);
    const suyo = await uno("select id from lugares where clase_id = $1 and falta_avisada is null order by tipo desc limit 1", [llena]);
    await soy(duena);
    await db.query("select quitar_recuperacion($1)", [suyo]);
    expect(await pendientes()).toEqual([carla]);
  });

  test("recuerda la clase de mañana una sola vez, y no a quien avisó, ni si se canceló", async () => {
    // El horario fijo de mañana se arma a mano: así la prueba no depende del día en que corre.
    await preparar("Carla N.", "u-carla");
    await preparar("Sol M.", "u-sol");
    const recordar = async () => (await db.query("select endpoint, hora, limite, limite_hoy from recordatorios_pendientes()")).rows;
    await db.query("update lugares l set recordada = now() from clases c where c.id = l.clase_id and dia_de(c.inicio) = hoy() + 1");
    const clase = await uno(`insert into clases (estudio_id, horario_id, inicio, profe_id, cupo) select h.estudio_id, h.id,
      (hoy() + 1 + time '23:30') at time zone 'America/Argentina/Buenos_Aires', h.profe_id, 6 from horarios h join alumnas a on a.estudio_id = h.estudio_id where a.nombre = 'Carla N.' limit 1 returning id`);
    for (const [i, n] of ["Carla N.", "Sol M."].entries())
      await db.query("insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) select estudio_id, $1, id, $2, 'fija' from alumnas where nombre = $3", [clase, i + 1, n]);
    await db.query("savepoint s");
    await db.query("update clases set cancelada = 'Feriado' where id = $1", [clase]);
    expect(await recordar()).toEqual([]);
    await db.query("rollback to s");
    await db.query("update lugares set falta_avisada = now() where clase_id = $1 and cama = 2", [clase]);
    // Con 12 horas de aviso, para las 23:30 de mañana hay tiempo hasta las 11:30 de mañana.
    expect(await recordar()).toEqual([{ endpoint: "https://fcm.googleapis.com/u-carla", hora: "23:30", limite: "11:30", limite_hoy: false }]);
    expect(await recordar()).toEqual([]);
  });

  test("otro estudio no recibe nada, y sin acceso se van sus dispositivos", async () => {
    await preparar("Carla N.", "u-carla");
    const llena = (await uno("select alumna_panel()")).opciones.find((o: any) => !o.libre).clase;
    await db.query("select alumna_alerta($1, true)", [llena]);
    await soy(duena);
    await db.query("select cargar_falta((select id from lugares where clase_id = $1 and falta_avisada is null limit 1), null, false)", [llena]);
    await soy(await uno(`select id from auth."user" where email = 'duena@zaguan.test'`));
    expect(await pendientes()).toEqual([]);
    await soy("");
    expect(await pendientes()).toEqual([]);
    await soy(duena);
    await db.query("select quitar_acceso((select id from alumnas where nombre = 'Carla N.'))");
    expect(await uno("select count(*)::int from suscripciones")).toBe(0);
    expect(await pendientes()).toEqual([]);
  });

  test("la app no lee los dispositivos de nadie", async () => {
    await db.query("set local role hc_app");
    await expect(db.query("select * from suscripciones")).rejects.toThrow(/permission denied/);
  });
});

test("el celular muestra el aviso, y la app se puede instalar", async ({ page, request }) => {
  const manifiesto = await (await request.get("/manifest.webmanifest")).json();
  expect(manifiesto).toMatchObject({ display: "standalone", start_url: "/panel/hoy" });
  for (const { src } of manifiesto.icons) expect((await request.get(src)).headers()["content-type"]).toBe("image/png");
  const sw = await request.get("/sw.js");
  expect(sw.headers()["cache-control"]).toContain("no-cache");

  await page.context().grantPermissions(["notifications"], { origin: process.env.BETTER_AUTH_URL });
  await page.goto("/ingresar");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("ServiceWorker.enable");
  const version = new Promise<string>((listo) => cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => registrations[0] && listo(registrations[0].registrationId)));
  await page.evaluate(async () => { await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready; });
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: process.env.BETTER_AUTH_URL!, registrationId: await version, data: JSON.stringify({ titulo: "Se liberó un lugar", texto: "Lunes 28 de diciembre, 18:00." }),
  });
  await expect.poll(() => page.evaluate(async () =>
    (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body]))).toEqual([["Se liberó un lugar", "Lunes 28 de diciembre, 18:00."]]);
});

test("el aviso sale cifrado y firmado", async () => {
  const { publicKey, privateKey } = webpush.generateVAPIDKeys();
  // La clave de un navegador inventado: el mismo formato que una de estas.
  const d = await webpush.generateRequestDetails(
    { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: Buffer.alloc(16, 1).toString("base64url") } },
    "Se liberó un lugar", { vapidDetails: { subject: "https://hay-cupo.invalid", publicKey, privateKey } });
  expect(String(d.headers.Authorization)).toMatch(/^vapid /);
  expect(d.body.includes("liber")).toBe(false);
});

test("los recordatorios solo salen con la clave del reloj", async ({ request }) => {
  const pedir = (authorization?: string) => request.get("/api/recordatorios", { headers: authorization ? { authorization } : {} });
  expect((await pedir()).status()).toBe(404);
  expect((await pedir(`Bearer ${"x".repeat(process.env.CRON_SECRET!.length)}`)).status()).toBe(404);
  const r = await pedir(`Bearer ${process.env.CRON_SECRET}`);
  expect(r.status()).toBe(200);
  expect(await r.json()).toEqual({ enviados: expect.any(Number) });
});
