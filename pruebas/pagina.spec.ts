import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { letraSobre } from "../lib/formato";

let db: Client;
const ids: Record<string, string> = {};
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
  for (const { id, email } of (await db.query(`select id, email from auth."user"`)).rows) ids[email] = id;
  await db.query('delete from auth."rateLimit"');
});
test.afterAll(() => db.end());

async function entrar(page: Page, mail = "duena@aljibe.test") {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill(mail);
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/panel\/hoy/);
}

test("cualquiera ve la página publicada, y nada de alumnas, profes ni camas", async ({ page, request }) => {
  await page.goto("/estudio-aljibe");
  await expect(page).toHaveTitle("Estudio Aljibe");
  await expect(page.getByRole("heading", { level: 1, name: "Estudio Aljibe" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Horarios" })).toContainText("08:00");
  await expect(page.getByRole("region", { name: "Precios por mes" })).toContainText("2 veces por semana");
  await expect(page.getByRole("link", { name: "Escribir por WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/5491100009999\?text=Hola/);
  const { rows } = await db.query(
    `select nombre from alumnas union select nombre from miembros union select telefono from contactos union select email from auth."user" union select id::text from estudios`);
  for (const headers of [undefined, { rsc: "1" }]) {
    const texto = await (await request.get("/estudio-aljibe", { headers })).text();
    for (const { nombre } of rows) expect(texto.includes(nombre), nombre).toBe(false);
    expect(texto).not.toMatch(/cupo"|libres/);
  }
});

test("una página sin publicar o que no existe no se ve, y no se distingue una de otra", async ({ page, request }) => {
  for (const ruta of ["/estudio-zaguan", "/no-existe", "/%27%20or%201=1", "/estudio-zaguan/logo", "/estudio-aljibe/logo"])
    expect((await request.get(ruta)).status(), ruta).toBe(404);
  await page.goto("/no-existe");
  await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible();
});

test("la dueña la arma, la ve antes, la publica con su logo y la vuelve a ocultar", async ({ page, browser }) => {
  await entrar(page, "duena@zaguan.test");
  await page.getByRole("link", { name: "Ajustes" }).click();
  await page.getByRole("link", { name: "Editar la página de tu estudio" }).click();
  await page.getByLabel("Descripción", { exact: true }).fill("Clases <b>chicas</b>");
  await page.getByLabel("Color").fill("#f2c14e");
  await page.getByLabel(/Publicar/).check();
  await page.getByRole("button", { name: "Guardar página" }).click();
  await expect(page.getByText("Para publicarla, cargá el WhatsApp del estudio.")).toBeVisible();
  await page.getByLabel(/Publicar/).uncheck();
  await page.getByRole("button", { name: "Guardar página" }).click();
  await expect(page.getByText("Todavía no está publicada.")).toBeVisible();

  // Un logo grande se achica solo.
  const png = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = c.height = 1600;
    const x = c.getContext("2d")!;
    for (let i = 0; i < 40000; i++) {
      x.fillStyle = `hsl(${(i * 47) % 360} 80% ${30 + (i % 50)}%)`;
      x.fillRect((i * 97.3) % 1600, (i * 61.7) % 1600, 9, 7);
    }
    return c.toDataURL("image/png").split(",")[1];
  });
  const logo = Buffer.from(png, "base64");
  expect(logo.length).toBeGreaterThan(200 * 1024);
  await page.getByLabel(/Imagen PNG/).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logo });
  await page.getByRole("button", { name: "Subir logo" }).click();
  await expect(page.getByRole("img", { name: "Tu logo" })).toBeVisible();
  await page.getByLabel(/Imagen PNG/).setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("<svg onload=alert(1)>") });
  await page.getByRole("button", { name: "Cambiar logo" }).click();
  await expect(page.getByText("No pudimos abrir esa imagen.")).toBeVisible();

  // Adentro ya se ven su logo y su color, aunque la página no esté publicada.
  const arriba = page.locator(".riel img.logo-app");
  await expect.poll(() => arriba.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await page.mouse.move(0, 0);
  await expect(page.getByRole("button", { name: "Guardar página" })).toHaveCSS("background-color", "rgb(242, 193, 78)");
  await expect(page.getByRole("button", { name: "Guardar página" })).toHaveCSS("color", "rgb(0, 0, 0)");

  const visita = await (await browser.newContext()).newPage();
  expect((await visita.goto("/estudio-zaguan"))!.status()).toBe(404);
  await page.getByRole("link", { name: "Ver la página" }).click();
  await expect(page.getByText("solo la ves vos")).toBeVisible();
  await page.getByRole("link", { name: "Editar" }).click();
  await page.getByLabel("WhatsApp del estudio").fill("11 0000 8888");
  await page.getByLabel(/Publicar/).check();
  await page.getByRole("button", { name: "Guardar página" }).click();
  await expect(page.getByText("Guardamos la página. Está publicada.")).toBeVisible();

  expect((await visita.goto("/estudio-zaguan"))!.status()).toBe(200);
  // Lo escrito se muestra como texto, no como código. Y el amarillo lleva letra negra.
  await expect(visita.getByText("Clases <b>chicas</b>")).toBeVisible();
  await expect(visita.getByRole("heading", { level: 1 })).toHaveCSS("color", "rgb(0, 0, 0)");
  await expect(visita.getByRole("region", { name: "Precios por mes" })).toHaveCount(0);
  const src = (await visita.locator("img.logo").getAttribute("src"))!;
  const r = await visita.request.get(src);
  expect(r.headers()["content-type"]).toBe("image/webp");
  expect(r.headers()["x-content-type-options"]).toBe("nosniff");
  expect(r.headers()["cache-control"]).toContain("immutable");
  expect((await r.body()).length).toBeLessThanOrEqual(200 * 1024);
  for (const otra of ["/estudio-zaguan/logo?v=1", `${src}&x=1`]) expect((await visita.request.get(otra)).status(), otra).toBe(404);

  await page.getByLabel(/Publicar/).uncheck();
  await page.getByRole("button", { name: "Guardar página" }).click();
  await expect(page.getByText("Todavía no está publicada.")).toBeVisible();
  expect((await visita.goto("/estudio-zaguan"))!.status()).toBe(404);
  // La dueña de otro estudio tampoco ve una sin publicar.
  await entrar(visita);
  expect((await visita.goto("/estudio-zaguan"))!.status()).toBe(404);
});

test("la profe no puede entrar a editarla", async ({ page }) => {
  await entrar(page, "belen@aljibe.test");
  await page.goto("/panel/pagina");
  await expect(page.getByText("No encontramos esta página")).toBeVisible();
  await expect(page.getByLabel("Descripción", { exact: true })).toHaveCount(0);
});

test("la base rechaza logos pesados o que no son imágenes, aunque se saltee la pantalla", async () => {
  await db.query("begin");
  await db.query("select set_config('app.usuario', $1, true)", [ids["duena@aljibe.test"]]);
  const falla = async (logo: Buffer, mensaje: RegExp) => {
    await db.query("savepoint s");
    await expect(db.query("select guardar_logo($1)", [logo])).rejects.toThrow(mensaje);
    await db.query("rollback to s");
  };
  await falla(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>"), /PNG, JPG o WebP/);
  await falla(Buffer.from("<html>"), /PNG, JPG o WebP/);
  await falla(Buffer.alloc(200 * 1024 + 1), /200 KB/);
  for (const [bytes, tipo] of [[[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0], "image/png"], [[0xff, 0xd8, 0xff, 0xe0], "image/jpeg"]] as const) {
    await db.query("select guardar_logo($1)", [Buffer.from(bytes)]);
    expect((await db.query("select logo_tipo from paginas where estudio_id = mi_estudio()")).rows[0].logo_tipo).toBe(tipo);
  }
  await db.query("rollback");
});

test("las letras se leen sobre cualquier color", () => {
  const luz = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (let n = 0; n < 0xffffff; n += 4099) {
    const color = `#${n.toString(16).padStart(6, "0")}`;
    const [a, b] = [luz(color), luz(letraSobre(color))].sort((x, y) => y - x);
    expect((a + 0.05) / (b + 0.05), color).toBeGreaterThanOrEqual(4.5);
  }
});
