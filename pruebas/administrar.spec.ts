import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { alta, claveNueva, copiar, recuperar } from "../scripts/admin.mjs";
import { migrar } from "../scripts/migrar.mjs";

const conectar = async (base = "postgres", url = process.env.BASE_ADMIN_URL!) => {
  const u = new URL(url);
  u.pathname = `/${base}`;
  const c = new Client({ connectionString: u.href });
  await c.connect();
  return c;
};
let db: Client;
test.beforeAll(async () => {
  db = await conectar();
  await db.query('delete from auth."rateLimit"');
});
test.afterAll(() => db.end());

async function ingresar(page: Page, mail: string, clave: string) {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill(mail);
  await page.getByLabel("Contraseña").fill(clave);
  await page.getByRole("button", { name: "Ingresar" }).click();
}

test("se da de alta un estudio: la dueña entra, está vacío, y una clave nueva cierra la anterior", async ({ page }) => {
  const mail = "nueva@prueba.test";
  try {
    const r = await alta(db, "  Estudio   Ñandú ", "Rosa", "Nueva@Prueba.test");
    expect(r).toMatchObject({ slug: "estudio-nandu", mail });
    await ingresar(page, mail, r.clave);
    await expect(page).toHaveURL(/panel\/hoy/);
    await expect(page.getByText("Estudio Ñandú").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Armá tu estudio en tres pasos" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    await page.setViewportSize({ width: 390, height: 700 });
    await page.getByRole("link", { name: "Ir a Horarios" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Horarios" })).toBeVisible();
    for (const s of ["semana", "horarios", "alumnas", "cuotas", "cuenta", "pagina"]) {
      expect((await page.goto(`/panel/${s}`))!.status(), s).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
    await expect(page.getByText("Mora K.")).toHaveCount(0);

    await expect(alta(db, "Estudio Ñandú", "Otra", "otra@prueba.test")).rejects.toThrow(/Ya hay un estudio/);
    await expect(alta(db, "Otro", "Otra", mail)).rejects.toThrow(/ya tiene una cuenta/);
    await expect(alta(db, "Panel", "Otra", "otra@prueba.test")).rejects.toThrow(/no se puede usar/);
    await expect(alta(db, "Otro", "Otra", "sin-arroba")).rejects.toThrow(/mail/);

    const nueva = await claveNueva(db, mail);
    await page.goto("/panel/hoy");
    await expect(page).toHaveURL(/ingresar/);
    await ingresar(page, mail, r.clave);
    await expect(page.getByText("no coinciden")).toBeVisible();
    await ingresar(page, mail, nueva.clave);
    await expect(page).toHaveURL(/panel\/hoy/);
    await expect(claveNueva(db, "nadie@prueba.test")).rejects.toThrow(/No hay una cuenta/);
  } finally {
    await db.query("delete from estudios where slug = 'estudio-nandu'");
    await db.query('delete from auth."user" where "email" = $1', [mail]);
  }
});

test("una copia se recupera entera en otra base, y no pisa una que ya tiene datos", async () => {
  const copia = await copiar(db);
  expect(copia).not.toContain('"token"');
  await db.query("drop database if exists recuperada");
  await db.query("create database recuperada");
  const otra = await conectar("recuperada");
  const relaciones = (c: Client) => c.query("select conrelid::regclass::text, conname, pg_get_constraintdef(oid) from pg_constraint where contype = 'f' order by 1, 2");
  try {
    // Los usuarios son de todo el servidor: se repiten las mismas contraseñas.
    await migrar(otra, { usuarios: [process.env.BASE_APP_URL, process.env.BASE_AUTH_URL] });
    await recuperar(otra, copia);
    expect(JSON.parse(await copiar(otra))).toEqual(JSON.parse(copia));
    expect((await relaciones(otra)).rows).toEqual((await relaciones(db)).rows);
    // Sigue numerando y calculando donde había quedado.
    await otra.query("select set_config('app.usuario', (select id from auth.\"user\" where email = 'duena@aljibe.test'), false)");
    await otra.query("select cambiar_cuota((select id from cuotas where estudio_id = mi_estudio() and pagado(id) = 0 limit 1), 50000, 'Prueba')");
    expect((await otra.query("select from pg_trigger where not tgisinternal and tgenabled = 'D'")).rowCount).toBe(0);
    await expect(recuperar(otra, copia)).rejects.toThrow(/ya tiene datos/);
  } finally {
    await otra.end();
    await db.query("drop database recuperada");
  }
  await expect(recuperar(db, copia)).rejects.toThrow(/ya tiene datos/);
});

test("el instalador de la app real no toca la base de la demo", async () => {
  const demo = await conectar("postgres", process.env.DEMO_ADMIN_URL!);
  await expect(migrar(demo, { usuarios: [] })).rejects.toThrow(/es la de la demo/);
  await demo.end();
});

test("la dueña descarga sus datos; la profe y un visitante no", async ({ page, request }) => {
  expect((await request.get("/panel/exportar?que=alumnas")).url()).toContain("/ingresar");
  await ingresar(page, "duena@aljibe.test", process.env.CLAVE_INVENTADA!);
  await expect(page).toHaveURL(/panel\/hoy/);
  const id = (await db.query("select a.id, a.nombre from alumnas a join estudios e on e.id = a.estudio_id where e.slug = 'estudio-aljibe' limit 1")).rows[0];
  await db.query("update alumnas set nombre = '=1+1;\"x\"' where id = $1", [id.id]);
  try {
    await page.goto("/panel/cuenta");
    await page.locator(".ajuste", { hasText: "Descargar datos" }).click();
    const [bajada] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Descargar alumnas" }).click()]);
    expect(bajada.suggestedFilename()).toMatch(/^alumnas-\d{4}-\d\d-\d\d\.xlsx$/);
    // El zip va sin comprimir, así que el contenido se lee directo. El nombre queda como texto, no como fórmula.
    const alumnas = (await (await page.request.get("/panel/exportar?que=alumnas")).body()).toString();
    expect(alumnas).toContain('t="inlineStr"><is><t xml:space="preserve">=1+1;&quot;x&quot;</t>');
    expect(alumnas).not.toContain("<f>");
    expect(alumnas).toMatch(/>54 9110000\d{4}</);
    const ajenas = await db.query("select a.nombre from alumnas a join estudios e on e.id = a.estudio_id where e.slug <> 'estudio-aljibe' and a.nombre not in (select b.nombre from alumnas b join estudios f on f.id = b.estudio_id where f.slug = 'estudio-aljibe')");
    expect(ajenas.rowCount).toBeGreaterThan(0);
    for (const { nombre } of ajenas.rows) expect(alumnas).not.toContain(nombre);
    const { n } = (await db.query("select count(*)::int as n from cuotas q join estudios e on e.id = q.estudio_id where e.slug = 'estudio-aljibe'")).rows[0];
    const cuotas = (await (await page.request.get("/panel/exportar?que=cuotas")).body()).toString();
    // Título, nota, encabezado y total, además de una fila por cuota.
    expect(cuotas.match(/<row /g)).toHaveLength(n + 4);
    const { total } = (await db.query("select sum(monto)::int as total from cuotas q join estudios e on e.id = q.estudio_id where e.slug = 'estudio-aljibe'")).rows[0];
    expect(cuotas).toContain(`<f>SUBTOTAL(109,D5:D${n + 4})</f><v>${total}</v>`);
  } finally {
    await db.query("update alumnas set nombre = $2 where id = $1", [id.id, id.nombre]);
  }
  await page.context().clearCookies();
  await ingresar(page, "belen@aljibe.test", process.env.CLAVE_INVENTADA!);
  await expect(page).toHaveURL(/panel\/hoy/);
  for (const que of ["alumnas", "cuotas"]) expect((await page.request.get(`/panel/exportar?que=${que}`)).status()).toBe(404);
});
