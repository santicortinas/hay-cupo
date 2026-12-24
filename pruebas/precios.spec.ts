import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { mensajePrecio, textoAviso } from "../lib/formato";

// Un precio nuevo nunca toca el mes que corre, dice desde cuándo rige, y cada alumna se entera.
const huella = (clave: string) => createHash("sha256").update(clave).digest();
let db: Client;
const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
const MES = "date_trunc('month', hoy()::timestamp)::date";
const mas = (n: number) => `(${MES} + interval '${n} month')::date`;
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
});
test.afterAll(() => db.end());

test.describe("reglas", () => {
  let duena: string, plan: string, ana: string, bea: string;
  const guardar = (precio: number, desde: string | null = null) => db.query(`select guardar_plan($1, 'Precio prueba', null, 1, $2, null, null, null, ${desde ?? "null"})`, [plan, precio]);
  const crear = async (n: number) => { await db.query(`delete from cuotas where mes = ${mas(n)}`); await db.query(`select cuotas_que_faltan(estudio_id, ${mas(n)}) from alumnas where id = $1`, [ana]); };
  const cuota = (a: string, n: number) => uno(`select monto from cuotas where alumna_id = $1 and mes = ${mas(n)}`, [a]);
  const avisos = async () => (await db.query("select datos from avisos where alumna_id = $1 and tipo = 'precio'", [ana])).rows.map((r) => r.datos);
  const suPlan = async () => { await soy("u-pre"); const p = await uno("select alumna_plan()"); await soy(duena); return p; };
  test.beforeEach(async () => {
    await db.query("begin");
    duena = await uno(`select id from auth."user" where email = 'duena@aljibe.test'`);
    await soy(duena);
    plan = await uno("select guardar_plan(null, 'Precio prueba', null, 1, 48000)");
    [ana, bea] = [await uno("select guardar_alumna(null, 'Ana Precio', null)"), await uno("select guardar_alumna(null, 'Bea Precio', null)")];
    for (const a of [ana, bea]) await db.query("select poner_plan($1, $2, 48000)", [a, plan]);
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-pre', 'Ana', 'pre@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [ana, huella("p")]);
    await db.query("select aceptar_invitacion($1, 'u-pre')", [huella("p")]);
  });
  test.afterEach(() => db.query("rollback"));

  test("sin alumnas el precio cambia ya; con alumnas, desde el mes que viene, y la cuota de este no se toca", async () => {
    const vacio = await uno("select guardar_plan(null, 'Sin nadie', null, 2, 1000)");
    await db.query("select guardar_plan($1, 'Sin nadie', null, 2, 2000)", [vacio]);
    expect(await uno("select precio_en(p, hoy()) from planes p where id = $1", [vacio])).toBe(2000);
    await guardar(55000);
    expect(await uno("select precio_en(p, hoy()) from planes p where id = $1", [plan])).toBe(48000);
    expect(await cuota(ana, 0)).toBe(48000);
    await crear(1);
    expect(await cuota(ana, 1)).toBe(55000);
    // Quien toma el plan este mes, paga este mes el precio de este mes.
    const nueva = await uno("select guardar_alumna(null, 'Nueva Precio', null)");
    await db.query("select poner_plan($1, $2, 48000)", [nueva, plan]);
    expect(await uno("select desde from cuotas where alumna_id = $1", [nueva])).toBeNull();
  });

  test("si rige desde el otro mes, el que viene sigue igual, y se puede dar marcha atrás", async () => {
    await crear(1);
    await guardar(55000);
    expect(await cuota(ana, 1)).toBe(55000);
    await guardar(55000, mas(2));
    expect([await cuota(ana, 1), (await avisos()).length]).toEqual([48000, 1]);
    await crear(2);
    expect(await cuota(ana, 2)).toBe(55000);
    await guardar(48000);
    expect([await cuota(ana, 1), await cuota(ana, 2)]).toEqual([48000, 48000]);
    const [a] = await avisos();
    expect(a).toMatchObject({ desde: null, ahora: 48000 });
    expect(textoAviso({ tipo: "precio", cosas: [{ datos: a } as never] }, true).titulo).toBe("Tu plan no cambia de precio");
    await db.query("savepoint f");
    await expect(guardar(60000, mas(3))).rejects.toThrow(/Elegí uno/);
    await db.query("rollback to f");
    await expect(guardar(60000, MES)).rejects.toThrow(/Elegí uno/);
  });

  test("ella ve lo mismo que le van a cobrar, y si ya pagó el mes que viene le rige desde el siguiente", async () => {
    await crear(1);
    await db.query(`select cargar_pago(id, 48000, hoy(), 'efectivo') from cuotas where alumna_id = $1 and mes = ${mas(1)}`, [ana]);
    await guardar(55000);
    const [m1, m2] = [await uno(`select ${mas(1)}::text`), await uno(`select ${mas(2)}::text`)];
    expect([await cuota(ana, 1), await cuota(bea, 1)]).toEqual([48000, 55000]);
    expect(await avisos()).toEqual([expect.objectContaining({ antes: 48000, ahora: 55000, desde: m2 })]);
    const suyo = (await suPlan()).planes.find((x: any) => x.suyo);
    expect(suyo).toMatchObject({ precio: 48000, nuevo: { precio: 55000, desde: m2 } });
    expect(await uno("select precio_rige($1, p)::text from planes p where id = $2", [bea, plan])).toBe(m1);
    // Cambiar solo el nombre no avisa de nuevo.
    const antes = await uno("select max(id) from avisos where alumna_id = $1", [ana]);
    await db.query("select guardar_plan($1, 'Otro nombre', null, 1, 55000)", [plan]);
    expect(await uno("select max(id) from avisos where alumna_id = $1", [ana])).toBe(antes);
  });

  test("si el estudio no muestra los precios, el aviso no lleva montos", async () => {
    await db.query("select guardar_plan_alumna(false, null)");
    await guardar(55000);
    const [a] = await avisos();
    expect(a).toMatchObject({ antes: null, ahora: null });
    expect(textoAviso({ tipo: "precio", cosas: [{ datos: a } as never] }, true).texto).not.toMatch(/\$/);
  });

  test("dice por qué una cuota no es el precio del plan", async () => {
    await db.query("select cambiar_cuota(id, 30000, 'Beca') from cuotas where alumna_id = $1", [ana]);
    const [q] = (await suPlan()).cuotas;
    expect(q).toMatchObject({ monto: 30000, porque: "mano" });
    expect(JSON.stringify(q)).not.toContain("Beca");
    await db.query("update cuotas set a_mano = false, monto = 48000 where alumna_id = $1", [ana]);
    expect((await suPlan()).cuotas[0].porque).toBeNull();
    // Pasa a uno más barato: la cuota que ya estaba no baja.
    await db.query("select poner_plan($1, guardar_plan(null, 'Más chico', null, 2, 30000), null)", [ana]);
    expect((await suPlan()).cuotas[0]).toMatchObject({ monto: 48000, porque: "antes" });
  });
});

test("el mensaje para la que no tiene cuenta dice hasta cuándo paga lo de antes", () => {
  expect(mensajePrecio("Vera T.", "1 vez por semana", 48000, 55000, "2027-01-01").replace(/\u00a0/g, " "))
    .toBe("Hola Vera! Te aviso con tiempo: desde enero, tu plan «1 vez por semana» pasa de $ 48.000 a $ 55.000 por mes. Hasta diciembre seguís pagando $ 48.000.");
});

async function entrar(page: Page) {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill("duena@aljibe.test");
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/hoy/);
}
const sinFallas = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);

test("en Planes elige el mes, ve quiénes pagan qué y avisa a las que no tienen cuenta", async ({ page }) => {
  await entrar(page);
  await page.goto("/panel/planes");
  const fila = page.locator(".planes > li").first();
  await fila.locator("summary").first().click();
  const precio = fila.getByLabel("Precio por mes");
  const antes = await precio.inputValue();
  await expect(fila.getByRole("radio")).toHaveCount(0);
  await precio.fill("59.900");
  await expect(fila.getByRole("radio")).toHaveCount(2);
  await fila.getByRole("radio").nth(1).check();
  await expect(fila.locator(".que-pasa")).toContainText(/59\.900/);
  await sinFallas(page);
  await fila.getByRole("button", { name: "Guardar plan" }).click();
  await expect(page.getByText(/El precio nuevo rige desde/)).toBeVisible();
  await expect(fila.locator("summary").first()).toContainText(/Desde .*59\.900/);
  await fila.getByRole("button", { name: /^Avisarles a/ }).click();
  const link = page.getByRole("dialog").getByRole("link", { name: /^Avisarle a/ }).first();
  expect(decodeURIComponent((await link.getAttribute("href"))!)).toMatch(/pasa de .*59\.900/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await precio.fill(antes);
  await expect(fila.getByText(/el precio no cambia/)).toBeVisible();
  await fila.getByRole("button", { name: "Guardar plan" }).click();
  await expect(fila.locator("summary").first()).not.toContainText(/59\.900/);
});

test("invita de a una, con el nombre en grande y un enlace distinto para cada una", async ({ page }) => {
  await entrar(page);
  await page.goto("/panel/alumnas");
  await page.getByRole("link", { name: "Invitarlas una por una" }).click();
  const titulo = page.locator("#invitada");
  const enlaces: string[] = [];
  for (let i = 0; i < 2; i++) {
    const nombre = await titulo.innerText();
    await page.getByRole("button", { name: "Crear invitación" }).click();
    const campo = page.getByLabel(`Invitación de ${nombre}`);
    await expect(campo).toBeVisible();
    await expect(page.getByText(`Es solo para ${nombre}`)).toBeVisible();
    enlaces.push(await campo.inputValue());
    await sinFallas(page);
    await page.getByRole("button", { name: "Siguiente alumna" }).click();
    await expect(titulo).not.toHaveText(nombre);
    await expect(page.getByRole("button", { name: "Crear invitación" })).toBeVisible();
  }
  expect(enlaces[0]).not.toBe(enlaces[1]);
  await page.goto(enlaces[0]);
  await expect(page.getByText(/No crees la cuenta: pedile tu enlace/)).toBeVisible();
});
