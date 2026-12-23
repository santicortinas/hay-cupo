import { createServer, type Server } from "node:http";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

let db: Client;
let correo: Server;
const mails: { to: string[]; text: string }[] = [];
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
  correo = createServer((q, r) => {
    let t = "";
    q.on("data", (d) => (t += d)).on("end", () => {
      if (q.headers.authorization === `Bearer ${process.env.MAIL_CLAVE}`) mails.push(JSON.parse(t));
      r.end("{}");
    });
  });
  await new Promise<void>((listo) => correo.listen(Number(new URL(process.env.MAIL_URL!).port), listo));
});
test.afterAll(async () => {
  correo.close();
  await db.end();
});

test("quien olvidó la contraseña elige otra con el enlace del mail, una sola vez", async ({ page, browser }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const vaciar = () => db.query('delete from auth."rateLimit"');
  const mail = "romina@aljibe.test";
  const entrar = async (p: typeof page, clave: string) => {
    await vaciar();
    await p.goto("/ingresar");
    await p.getByLabel("Mail").fill(mail);
    await p.getByLabel("Contraseña").fill(clave);
    await p.getByRole("button", { name: "Ingresar" }).click();
  };
  const sin = async (donde: string) => {
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id), donde).toEqual([]);
    if (process.env.FOTOS) await page.screenshot({ path: `${process.env.FOTOS}/c-${donde}.png` });
  };
  await db.query("update miembros set clave_provisoria = true where nombre = 'Romina'");
  const otro = await browser.newContext();
  const abierta = await otro.newPage();
  await entrar(abierta, process.env.CLAVE_INVENTADA!);
  await abierta.waitForURL(/panel/);

  const pedir = async (cual: string) => {
    await vaciar();
    await page.goto("/ingresar");
    await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
    await expect(page.getByRole("heading", { name: "Recuperá tu contraseña" })).toBeVisible();
    await page.getByLabel("Mail").fill(cual);
    await page.getByRole("button", { name: "Mandarme el enlace" }).click();
    await expect(page.getByText("Si ese mail tiene una cuenta", { exact: false })).toBeVisible();
  };
  // Con un mail que no existe responde lo mismo y no manda nada.
  await pedir("nadie@prueba.test");
  await sin("pedir");
  await pedir(mail);
  await expect.poll(() => mails.length).toBe(1);
  expect(mails[0].to).toEqual([mail]);
  const enlace = mails[0].text.match(/https?:\S+/)![0];
  await page.goto(enlace);
  await page.getByLabel(/Contraseña nueva/).fill("otra-clave-de-romina");
  await sin("elegir");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByText("Cambiaste la contraseña.", { exact: false })).toBeVisible();
  // Las sesiones abiertas se cierran y la contraseña de antes no sirve.
  await abierta.goto("/panel/hoy");
  await expect(abierta).toHaveURL(/ingresar/);
  await entrar(abierta, process.env.CLAVE_INVENTADA!);
  await expect(abierta.getByText("no coinciden", { exact: false })).toBeVisible();
  await entrar(abierta, "otra-clave-de-romina");
  await abierta.waitForURL(/panel/);
  expect((await db.query("select clave_provisoria as p from miembros where nombre = 'Romina'")).rows[0].p).toBe(false);
  // El enlace no se puede repetir.
  await page.goto(enlace);
  await page.getByLabel(/Contraseña nueva/).fill("una-tercera-clave");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByText("El enlace venció o ya se usó.", { exact: false })).toBeVisible();
  await page.goto("/ingresar/clave");
  await expect(page.getByText("Este enlace está incompleto.", { exact: false })).toBeVisible();
  // Frena los pedidos seguidos.
  await vaciar();
  const estados = [];
  for (let i = 0; i < 4; i++) estados.push((await page.request.post("/api/auth/request-password-reset", { data: { email: "nadie@prueba.test" }, headers: { origin: process.env.BETTER_AUTH_URL! } })).status());
  expect(estados).toEqual([200, 200, 200, 429]);
  // Queda como estaba para las demás pruebas.
  await db.query(`update auth."account" set password = (select x.password from auth."account" x join auth."user" u on u.id = x."userId" where u.email = 'belen@aljibe.test')
    where "userId" = (select id from auth."user" where email = $1)`, [mail]);
  await vaciar();
  await otro.close();
});
