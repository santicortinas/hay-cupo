import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

// Lo que encontró la segunda auditoría y se ve en pantalla. Las reglas están en cuotas.spec.ts y por-mes.spec.ts.
let db: Client;
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
});
test.afterAll(() => db.end());
test.beforeEach(async () => {
  await db.query('delete from auth."rateLimit"');
});

async function ingresar(page: Page, mail = "duena@aljibe.test") {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill(mail);
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/panel\/hoy/);
}

test("una pantalla vieja de Ajustes no pisa el precio ni las reglas, y muestra lo último", async ({ page, context }) => {
  await ingresar(page);
  await page.goto("/panel/cuenta");
  const vieja = await context.newPage();
  await vieja.goto("/panel/cuenta");
  const plan = async (p: Page) => {
    await p.getByRole("region", { name: "Planes" }).locator(".ajuste").click();
    const fila = p.locator(".plan").first();
    await fila.locator("summary").first().click();
    return fila;
  };
  const [nueva, atrasada] = [await plan(page), await plan(vieja)];
  const precio = await nueva.getByLabel("Precio por mes").inputValue();
  await nueva.getByLabel("Precio por mes").fill("81.000");
  await nueva.getByRole("button", { name: "Guardar plan" }).click();
  await expect(page.getByText(/Guardamos el plan/)).toBeVisible();
  await atrasada.getByLabel("Descripción (opcional)").fill("Otra cosa");
  await atrasada.getByRole("button", { name: "Guardar plan" }).click();
  await expect(vieja.getByText(/Esto cambió en otra pantalla/)).toBeVisible();
  await expect(atrasada.getByLabel("Precio por mes")).toHaveValue(/81\.000/);
  // Con lo último a la vista, ahora sí guarda.
  await atrasada.getByLabel("Precio por mes").fill(precio);
  await atrasada.getByRole("button", { name: "Guardar plan" }).click();
  await expect(vieja.getByText(/Guardamos el plan/)).toBeVisible();

  await page.reload();
  await page.getByRole("region", { name: "Reglas para recuperar" }).locator(".ajuste").click();
  await vieja.getByRole("region", { name: "Reglas para recuperar" }).locator(".ajuste").click();
  await page.getByLabel("Días para usar la recuperación").fill("1");
  await page.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(page.getByText(/Vence al día siguiente/)).toBeVisible();
  await vieja.getByLabel("Máximo de recuperaciones por mes").fill("9");
  await vieja.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(vieja.getByText(/Esto cambió en otra pantalla/)).toBeVisible();
  await expect(vieja.getByLabel("Días para usar la recuperación")).toHaveValue("1");
  await vieja.getByLabel("Días para usar la recuperación").fill("30");
  await vieja.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(vieja.getByText(/Guardamos las reglas/)).toBeVisible();
});

test("sin internet, Salir y Crear invitación avisan y no se pierde la pantalla", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ingresar(page);
  await page.goto("/panel/alumnas");
  await page.getByRole("searchbox").fill("Paula G");
  await page.getByRole("button", { name: /Paula G\./ }).click();
  await page.getByRole("button", { name: /Darle acceso|Cambiar o quitar/ }).click();
  await context.setOffline(true);
  await page.getByRole("button", { name: /Crear invitación|Hacer otra invitación/ }).click();
  await expect(page.getByText(/No pudimos crear la invitación/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page.getByText(/No pudimos cerrar la sesión/)).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/ingresar/);
});

test("la contraseña nueva no puede ser la misma, y con la sesión vencida manda a ingresar", async ({ page, context }) => {
  await ingresar(page, "romina@aljibe.test");
  await page.goto("/panel/cuenta");
  const cambiar = async (nueva: string) => {
    await page.getByLabel("Contraseña actual").fill(process.env.CLAVE_INVENTADA!);
    await page.getByLabel("Contraseña nueva").fill(nueva);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
  };
  await cambiar(process.env.CLAVE_INVENTADA!);
  await expect(page.getByText(/tiene que ser distinta/)).toBeVisible();
  await context.clearCookies();
  await cambiar("otra-clave-inventada");
  await expect(page).toHaveURL(/ingresar\?vencida/);
});

test("un estudio que trabaja solo por mes ve sus clases en Hoy, no la guía", async ({ page }) => {
  const zaguan = `(select m.estudio_id from miembros m join auth."user" u on u.id = m.usuario_id where u.email = 'duena@zaguan.test')`;
  const fijas = (await db.query(`delete from fijas where estudio_id = ${zaguan} returning *`)).rows;
  try {
    await ingresar(page, "duena@zaguan.test");
    await expect(page.getByText("Armá tu estudio en tres pasos")).toBeVisible();
    await db.query(`with p as (insert into planes (estudio_id, nombre, clases, precio) values (${zaguan}, 'Solo por mes', 8, 1000) returning id, estudio_id),
      a as (insert into alumnas (estudio_id, nombre) select estudio_id, 'Solo Por Mes' from p returning id)
      insert into planes_alumna (alumna_id, estudio_id, plan_id) select a.id, p.estudio_id, p.id from p, a`);
    await page.reload();
    await expect(page.getByText("Armá tu estudio en tres pasos")).toHaveCount(0);
  } finally {
    await db.query("delete from planes_alumna where plan_id in (select id from planes where nombre = 'Solo por mes')");
    await db.query("delete from alumnas where nombre = 'Solo Por Mes'");
    await db.query("delete from planes where nombre = 'Solo por mes'");
    for (const f of fijas) {
      const campos = Object.keys(f);
      await db.query(`insert into fijas (${campos.join(", ")}) values (${campos.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(f));
    }
  }
});

test("con tilde o minúscula, las alumnas van en su letra", async ({ page }) => {
  const { id, nombre } = (await db.query(
    "select a.id, a.nombre from alumnas a join estudios e on e.id = a.estudio_id where e.slug = 'estudio-aljibe' and a.activa order by a.nombre desc limit 1")).rows[0];
  await db.query("update alumnas set nombre = 'ágata Prueba' where id = $1", [id]);
  try {
    await ingresar(page);
    await page.goto("/panel/alumnas");
    await expect(page.getByRole("region", { name: "A", exact: true }).getByText("ágata Prueba").first()).toBeVisible();
  } finally {
    await db.query("update alumnas set nombre = $2 where id = $1", [id, nombre]);
  }
});

test("con la letra al doble, la cabecera y Semana no se van de ancho", async ({ page }) => {
  await ingresar(page);
  for (const [ancho, ruta] of [[390, "/panel/hoy"], [1440, "/panel/semana"], [390, "/panel/cuenta"]] as const) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.goto(ruta);
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${ruta} a ${ancho}`).toBeLessThanOrEqual(0);
    if (ancho === 390) expect((await page.locator(".estudio strong").boundingBox())!.width).toBeGreaterThan(100);
  }
});

test("se borra para siempre el nombre de una alumna que ya no está", async ({ page }) => {
  await db.query("insert into alumnas (estudio_id, nombre, activa) select id, 'Olvido Prueba', false from estudios where slug = 'estudio-aljibe'");
  await ingresar(page);
  await page.goto("/panel/cuenta");
  const borradas = page.getByRole("region", { name: "Alumnas borradas" });
  await borradas.locator(".ajuste").click();
  const fila = borradas.locator("li", { hasText: "Olvido Prueba" });
  await fila.locator("summary").click();
  await expect(fila.getByText("No se puede deshacer", { exact: false })).toBeVisible();
  await fila.getByRole("button", { name: "Sí, borrar para siempre" }).click();
  await expect(page.getByText("Borramos su nombre del historial.").first()).toBeVisible();
  await expect(page.getByText("Olvido Prueba")).toHaveCount(0);
});

test("los motivos piden no escribir datos de salud", async ({ page }) => {
  await ingresar(page);
  await page.goto("/panel/semana");
  await page.getByRole("button", { name: "Cancelar un día" }).click();
  await page.locator("summary", { hasText: "Cancelar el día" }).click();
  await expect(page.getByText("No escribas datos de salud", { exact: false }).filter({ visible: true })).toBeVisible();
});
