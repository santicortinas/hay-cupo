import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { leerFilas } from "../lib/leer-planilla";

// La alumna cambia una clase por otra sin arriesgar su lugar, y la dueña carga varias alumnas juntas.
const huella = (clave: string) => createHash("sha256").update(clave).digest();
let db: Client;
const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
const falla = async (sql: string, datos: unknown[]) => {
  await db.query("savepoint f");
  try {
    await db.query(sql, datos);
    return "";
  } catch (e) {
    await db.query("rollback to f");
    return (e as Error).message;
  }
};
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
  await db.query('delete from auth."rateLimit"');
});
test.afterAll(() => db.end());

test.describe("reglas", () => {
  let duena: string, belen: string, carla: string, fijo: string, otro: string, suyas: string[], otras: string[];
  const clasesDe = async (h: string) => (await db.query("select id from clases where horario_id = $1 and inicio > now() + interval '2 days' order by inicio", [h])).rows.map((r) => r.id);
  const lugar = (clase: string) => uno("select id from lugares where alumna_id = $1 and clase_id = $2 and falta_avisada is null", [carla, clase]);
  test.beforeEach(async () => {
    await db.query("begin");
    duena = await uno(`select id from auth."user" where email = 'duena@aljibe.test'`);
    belen = await uno("select m.id from miembros m join estudios e on e.id = m.estudio_id where e.slug = 'estudio-aljibe' and m.nombre = 'Belén'");
    await soy(duena);
    carla = await uno("select guardar_alumna(null, 'Carla Cambio', null)");
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-cam', 'Carla', 'cam@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [carla, huella("c")]);
    await db.query("select aceptar_invitacion($1, 'u-cam')", [huella("c")]);
    fijo = await uno("select crear_horario(7, '05:15', $1, 1)", [belen]);
    otro = await uno("select crear_horario(7, '06:15', $1, 1)", [belen]);
    // En una base recién creada, las clases se arman al abrir la app.
    await db.query("select asegurar(estudio_id) from alumnas where id = $1", [carla]);
    [suyas, otras] = [await clasesDe(fijo), await clasesDe(otro)];
  });
  test.afterEach(() => db.query("rollback"));

  test("cambia un día de su turno fijo; si la nueva está completa o es tarde, conserva su lugar", async () => {
    await db.query("select poner_fija($1, 1, $2)", [fijo, carla]);
    const otra = await uno("select guardar_alumna(null, 'Otra Cambio', null)");
    await db.query("select poner_plan($1, guardar_plan(null, 'Cuatro cambio', null, null, 40000, 4), 0)", [otra]);
    await db.query("select reservar_plan($1, c, 1) from clases c where id = $2", [otra, otras[1]]);
    await soy("u-cam");
    const l = await lugar(suyas[0]);
    const cambios = (await uno("select alumna_cambios($1)", [l])).map((o: { clase: string }) => o.clase);
    expect(cambios).toContain(otras[0]);
    expect(cambios).not.toContain(otras[1]);
    expect(cambios).not.toContain(suyas[0]);
    // Mirar no cambia nada.
    expect([await lugar(suyas[0]), await uno("select count(*)::int from recuperaciones where alumna_id = $1", [carla])]).toEqual([l, 0]);

    expect(await falla("select alumna_cambiar($1, $2)", [l, otras[1]])).toMatch(/No quedan camas libres/);
    expect(await lugar(suyas[0])).toBe(l);
    await db.query("select alumna_cambiar($1, $2)", [l, otras[0]]);
    expect(await lugar(suyas[0])).toBeUndefined();
    expect(await lugar(otras[0])).toBeTruthy();
    expect(await uno("select count(*)::int from recuperaciones where alumna_id = $1 and usada_en is null", [carla])).toBe(0);
    // El turno de las otras semanas sigue.
    expect(await lugar(suyas[1])).toBeTruthy();

    await db.query("update clases set inicio = now() + interval '1 hour' where id = $1", [suyas[1]]);
    const tarde = await lugar(suyas[1]);
    expect(await uno("select alumna_cambios($1)", [tarde])).toEqual([]);
    expect(await falla("select alumna_cambiar($1, $2)", [tarde, otras[2]])).toMatch(/Ya pasó el límite/);
    expect(await lugar(suyas[1])).toBe(tarde);
  });

  test("con el plan lleno la cambia dentro del mes, no pasa el tope, y no toca la de otra", async () => {
    await db.query("insert into cobros (estudio_id, exige_pago) select estudio_id, false from alumnas where id = $1 on conflict (estudio_id) do update set exige_pago = false", [carla]);
    await db.query("select poner_plan($1, guardar_plan(null, 'Una cambio', null, null, 40000, 1), 0)", [carla]);
    // Dos fechas del mes que viene y una del siguiente, para no depender del día en que corre la prueba.
    for (const [clase, meses, dia] of [[suyas[0], 1, 9], [otras[0], 1, 10], [otras[1], 2, 11]] as const)
      await db.query(`update clases set inicio = (date_trunc('month', hoy()::timestamp) + make_interval(months => $2, days => $3, hours => 3)) at time zone 'America/Argentina/Buenos_Aires' where id = $1`, [clase, meses, dia]);
    await soy("u-cam");
    await db.query("select alumna_reservar($1)", [suyas[0]]);
    const l = await lugar(suyas[0]);
    // Ya usó la única del mes: reservar otra no se puede, cambiarla sí.
    expect(await falla("select alumna_reservar($1)", [otras[0]])).toMatch(/ya usó las clases/);
    expect((await uno("select alumna_cambios($1)", [l])).map((o: { clase: string }) => o.clase)).toContain(otras[0]);
    expect(await falla("select alumna_cambiar($1, $2)", [l, otras[1]])).toMatch(/otra del mismo mes/);
    const ajeno = await uno("select l.id from lugares l join clases c on c.id = l.clase_id where l.alumna_id <> $1 and l.falta_avisada is null and c.inicio > now() limit 1", [carla]);
    expect(await falla("select alumna_cambiar($1, $2)", [ajeno, otras[0]])).toMatch(/No encontramos esa clase/);
    await db.query("select alumna_cambiar($1, $2)", [l, otras[0]]);
    expect([await lugar(suyas[0]), !!(await lugar(otras[0]))]).toEqual([undefined, true]);
    expect(await falla("select alumna_reservar($1)", [suyas[0]])).not.toBe("");
  });

  test("cargar varias es todo o nada, y otro estudio o la alumna no pueden", async () => {
    const plan = await uno("select guardar_plan(null, 'Carga plan', null, 1, 40000)");
    const cargar = (filas: object[]) => ["select cargar_alumnas($1::jsonb)", [JSON.stringify(filas)]] as [string, unknown[]];
    const hay = () => uno("select count(*)::int from alumnas where nombre like 'Lote %'");
    expect(await falla(...cargar([{ nombre: "Lote Uno", telefono: null, plan }, { nombre: "carla cambio", telefono: null, plan: null }]))).toMatch(/^carla cambio: Ya hay una alumna/);
    expect(await hay()).toBe(0);
    const ajeno = await uno("select p.id from planes p join estudios e on e.id = p.estudio_id where e.slug <> 'estudio-aljibe' limit 1");
    if (ajeno) expect(await falla(...cargar([{ nombre: "Lote Uno", telefono: null, plan: ajeno }]))).toMatch(/No encontramos ese plan/);
    expect(await uno(...cargar([{ nombre: "Lote Uno", telefono: "+5491155550101", plan }, { nombre: "Lote Dos", telefono: null, plan: null }]))).toBe(2);
    expect(await hay()).toBe(2);
    // El plan queda puesto y no se le crea la cuota de este mes.
    expect(await uno("select count(*)::int from planes_alumna x join alumnas a on a.id = x.alumna_id where a.nombre = 'Lote Uno'")).toBe(1);
    expect(await uno("select count(*)::int from cuotas q join alumnas a on a.id = q.alumna_id where a.nombre like 'Lote %'")).toBe(0);
    await soy("u-cam");
    expect(await falla(...cargar([{ nombre: "Lote Tres", telefono: null, plan: null }]))).toMatch(/Solo la dueña/);
  });
});

test("lee una planilla guardada con Excel", () => {
  const filas = leerFilas(readFileSync("pruebas/plantilla-completa.xlsx")).filter((f) => f[0]?.startsWith("Carga"));
  expect(filas).toHaveLength(5);
  expect(filas[1][0]).toBe("Carga Dos & Hija");
  expect(filas[4][1]).toBe("1155550105");
  expect(() => leerFilas(Buffer.from("esto no es un excel"))).toThrow();
});

const sinFallas = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
async function entrar(page: Page, mail: string) {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill(mail);
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/hoy/);
}

test("la dueña sube la plantilla, corrige lo marcado y las carga juntas; la profe no entra", async ({ page }) => {
  await entrar(page, "duena@aljibe.test");
  await page.goto("/panel/alumnas");
  await page.getByRole("link", { name: "Cargar varias" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Cargar varias alumnas" })).toBeVisible();
  const plantilla = await (await page.request.get("/panel/plantilla")).body();
  const archivo = page.locator("input[type=file]");
  // Vacía no carga el ejemplo, y otro archivo no carga nada.
  await archivo.setInputFiles({ name: "p.xlsx", mimeType: "application/octet-stream", buffer: plantilla });
  await expect(page.getByText(/La plantilla está vacía/)).toBeVisible();
  await archivo.setInputFiles({ name: "foto.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("nada") });
  await expect(page.getByText(/no es nuestra plantilla/)).toBeVisible();

  await archivo.setInputFiles("pruebas/plantilla-completa.xlsx");
  await expect(page.getByText("Encontramos 5 alumnas")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Para revisar: 2" })).toBeVisible();
  await expect(page.getByText("Falta corregir 2")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Cargar \d/ })).toHaveCount(0);
  await sinFallas(page);
  const tres = page.locator(".por-cargar > li").nth(0), cuatro = page.locator(".por-cargar > li").nth(1);
  await expect(tres).toContainText("Revisá el teléfono");
  await tres.getByLabel("Teléfono").fill("11 5555 0103");
  await expect(cuatro).toContainText("No tenés un plan que se llame «Plan que no existe»");
  await cuatro.getByLabel("Plan").selectOption({ label: "1 vez por semana" });
  expect((await db.query("select from alumnas where nombre like 'Carga %'")).rowCount).toBe(0);
  try {
    await page.getByRole("button", { name: "Cargar 5 alumnas" }).click();
    await expect(page.getByRole("heading", { name: "Listo, cargamos 5 alumnas" })).toBeVisible();
    const { rows } = await db.query("select a.nombre, t.telefono, p.nombre as plan from alumnas a left join contactos t on t.alumna_id = a.id left join planes_alumna x on x.alumna_id = a.id left join planes p on p.id = x.plan_id where a.nombre like 'Carga %' order by a.nombre");
    expect(rows.map((r) => Object.values(r))).toEqual([
      ["Carga Cinco", "+5491155550105", null], ["Carga Cuatro", "+5491155550104", "1 vez por semana"], ["Carga Dos & Hija", null, null],
      ["Carga Tres", "+5491155550103", "2 veces por semana"], ["Carga Uno", "+5491155550101", "1 vez por semana"],
    ]);
    // Subirla otra vez no duplica a nadie.
    await page.goto("/panel/cargar", { waitUntil: "networkidle" });
    await archivo.setInputFiles("pruebas/plantilla-completa.xlsx");
    await expect(page.getByRole("heading", { name: "Ya las tenés: 5" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Cargar \d/ })).toHaveCount(0);
  } finally {
    await db.query("delete from alumnas where nombre like 'Carga %'");
  }
  await page.context().clearCookies();
  await entrar(page, "belen@aljibe.test");
  expect((await page.request.get("/panel/plantilla")).status()).toBe(404);
});

test("la alumna cambia su clase desde «No puedo ir»", async ({ page }) => {
  const comoDuena = async (sql: string, datos: unknown[] = []) => {
    await db.query("begin");
    await soy(await uno(`select id from auth."user" where email = 'duena@aljibe.test'`));
    const r = await uno(sql, datos);
    await db.query("commit");
    return r;
  };
  const id = await comoDuena("select guardar_alumna(null, 'Tina Cambio', null)");
  const antes = await uno("select exige_pago(estudio_id) from alumnas where id = $1", [id]);
  try {
    await comoDuena("select exigir_pago(false)");
    await comoDuena("select poner_plan($1, (select p.id from planes p join alumnas a on a.estudio_id = p.estudio_id where a.id = $1 and p.nombre = 'Pase libre'), 0)", [id]);
    await comoDuena("select dar_acceso($1, $2)", [id, huella("tina-cambio")]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/mi/entrar#tina-cambio");
    await page.getByLabel("Tu mail").fill("tina@prueba.test");
    await page.getByLabel(/^Contraseña/).fill("una-clave-larga");
    await page.getByRole("button", { name: "Crear mi cuenta" }).click();
    await page.waitForURL(/\/mi$/);
    // Una clase con tiempo de sobra.
    const clase = await uno(`select c.id from clases c join alumnas a on a.estudio_id = c.estudio_id where a.id = $1 and c.cancelada is null
      and c.inicio > now() + interval '3 days' and (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) < c.cupo order by c.inicio limit 1`, [id]);
    await db.query("begin");
    await soy(await uno("select usuario_id from cuentas_alumna where alumna_id = $1", [id]));
    await db.query("select alumna_reservar($1)", [clase]);
    await db.query("commit");
    await page.goto("/mi");
    await page.getByText(/^No puedo ir/).first().click();
    await page.getByRole("link", { name: "Cambiarla por otra clase" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Cambiar clase" })).toBeVisible();
    await expect(page.getByText(/Tu lugar se suelta recién cuando la nueva queda confirmada/)).toBeVisible();
    await sinFallas(page);
    await page.locator(".por-dia").nth(3).getByRole("button", { name: /^Cambiar por la del/ }).first().click();
    await expect(page.getByText(/Listo, cambiaste tu clase/)).toBeVisible();
    const { rows } = await db.query("select clase_id = $2 as vieja, falta_avisada is not null as falta from lugares where alumna_id = $1", [id, clase]);
    expect(rows.sort((a, b) => Number(b.vieja) - Number(a.vieja))).toEqual([{ vieja: true, falta: true }, { vieja: false, falta: false }]);
  } finally {
    await comoDuena("select exigir_pago($1)", [antes]);
    await db.query("delete from alumnas where id = $1", [id]);
    await db.query(`delete from auth."user" where email = 'tina@prueba.test'`);
  }
});
