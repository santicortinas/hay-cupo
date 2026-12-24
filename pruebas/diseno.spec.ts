import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

// Lo que encontró la revisión de diseño.
const huella = (clave: string) => createHash("sha256").update(clave).digest();
let db: Client;
const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
});
test.afterAll(() => db.end());

test.describe("«Al final voy»", () => {
  let duena: string, belen: string, carla: string, horario: string, clases: string[];
  test.beforeEach(async () => {
    await db.query("begin");
    duena = await uno(`select id from auth."user" where email = 'duena@aljibe.test'`);
    await soy(duena);
    await db.query("select exigir_pago(false)");
    belen = await uno(`select m.id from miembros m join auth."user" u on u.id = m.usuario_id where u.email = 'belen@aljibe.test'`);
    carla = await uno("select guardar_alumna(null, 'Carla Diseño', null)");
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-dis', 'Carla', 'dis@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [carla, huella("d")]);
    await db.query("select aceptar_invitacion($1, 'u-dis')", [huella("d")]);
    horario = await uno("select crear_horario(7, '05:15', $1, 1)", [belen]);
    clases = (await db.query("select id from clases where horario_id = $1 and inicio > now() + interval '2 days' order by inicio", [horario])).rows.map((r) => r.id);
  });
  test.afterEach(() => db.query("rollback"));
  const lugarDe = (alumna: string, clase: string) => uno("select id from lugares where alumna_id = $1 and clase_id = $2", [alumna, clase]);
  const vuelve = async (lugar: string) => {
    await db.query("savepoint v");
    try {
      await db.query("select alumna_vuelve($1)", [lugar]);
      return "";
    } catch (e) {
      await db.query("rollback to v");
      return (e as Error).message;
    }
  };

  test("devuelve el turno fijo y saca la recuperación, salvo que otra ya lo tenga", async () => {
    await db.query("select poner_fija($1, 1, $2)", [horario, carla]);
    const l = await lugarDe(carla, clases[0]);
    await soy("u-dis");
    await db.query("select alumna_falta($1)", [l]);
    expect(await uno("select count(*)::int from recuperaciones where lugar_id = $1", [l])).toBe(1);
    const panel = await uno("select alumna_panel()");
    expect(panel.clases.find((c: { lugar: string }) => c.lugar === l)).toMatchObject({ falta: true, puedeVolver: true, sinPerder: true });
    const tarde = await lugarDe(carla, clases[1]);
    await db.query("update clases set inicio = now() + interval '1 hour' where id = $1", [clases[1]]);
    expect(await uno("select alumna_falta($1)", [tarde])).toBe(false);
    expect((await uno("select alumna_panel()")).clases.find((c: { lugar: string }) => c.lugar === tarde)).toMatchObject({ falta: true, sinPerder: false });
    expect(await vuelve(l)).toBe("");
    expect(await uno("select falta_avisada from lugares where id = $1", [l])).toBeNull();
    expect(await uno("select count(*)::int from recuperaciones where lugar_id = $1", [l])).toBe(0);

    // Otra ocupa su cama: no se la quita.
    await db.query("select alumna_falta($1)", [l]);
    await soy(duena);
    const otra = await uno("select guardar_alumna(null, 'Otra Diseño', null)");
    await db.query("select poner_plan($1, guardar_plan(null, 'Cuatro diseño', null, null, 40000, 4), 0)", [otra]);
    await db.query("select reservar_plan($1, c, 1) from clases c where id = $2", [otra, clases[0]]);
    await soy("u-dis");
    expect(await vuelve(l)).toMatch(/Otra ya tiene tu lugar/);
    expect(await uno("select count(*)::int from recuperaciones where lugar_id = $1", [l])).toBe(1);
  });

  test("con un plan por mes no pasa el tope, ni si está congelada, ni la de otra", async () => {
    await db.query("select cambiar_horario($1, 7, '05:15', $2, 3)", [horario, belen]);
    await db.query("select poner_plan($1, guardar_plan(null, 'Una diseño', null, null, 40000, 1), 0)", [carla]);
    await db.query("select reservar_plan($1, c, null) from clases c where id = $2", [carla, clases[0]]);
    const l = await lugarDe(carla, clases[0]);
    const mia = await uno("select l.id from lugares l where l.alumna_id <> $1 limit 1", [carla]);
    await soy("u-dis");
    expect(await vuelve(mia)).toMatch(/No encontramos esa clase/);
    await db.query("select alumna_falta($1)", [l]);
    await soy(duena);
    await db.query("insert into reservas_frenadas (alumna_id, estudio_id) select $1, estudio_id from alumnas where id = $1", [carla]);
    await soy("u-dis");
    expect(await vuelve(l)).toMatch(/congeló/);
    await db.query("delete from reservas_frenadas where alumna_id = $1", [carla]);
    // La dueña puede quitar la falta de una reserva del plan.
    await soy(duena);
    await db.query("select quitar_falta($1)", [l]);
    await soy("u-dis");
    await db.query("select alumna_falta($1)", [l]);
    expect(await vuelve(l)).toBe("");
    expect(await uno("select clases_usadas($1, dia_de(inicio)) from clases where id = $2", [carla, clases[0]])).toBe(1);
  });
});

test("solo la dueña anota un recordatorio, y solo en su estudio", async () => {
  await db.query("begin");
  const cuota = await uno("select q.id from cuotas q join estudios e on e.id = q.estudio_id where e.slug = 'estudio-aljibe' limit 1");
  for (const [mail, error] of [["belen@aljibe.test", /Solo la dueña/], ["duena@zaguan.test", /No encontramos esa cuota/]] as const) {
    await soy(await uno(`select id from auth."user" where email = $1`, [mail]));
    await db.query("savepoint s");
    await expect(db.query("select marcar_recordada($1)", [cuota])).rejects.toThrow(error);
    await db.query("rollback to s");
  }
  await soy(await uno(`select id from auth."user" where email = 'duena@aljibe.test'`));
  await db.query("select marcar_recordada($1)", [cuota]);
  expect(await uno("select recordada = hoy() from cuotas where id = $1", [cuota])).toBe(true);
  await db.query("rollback");
});

test.describe("pantallas de la dueña", () => {
  const entrar = async (page: Page) => {
    await page.goto("/ingresar");
    await page.getByLabel("Mail").fill("duena@aljibe.test");
    await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
    await page.getByRole("button", { name: "Ingresar" }).click();
    await expect(page).toHaveURL(/hoy/);
  };

  test("«atrás» cierra la ficha sin salir, y Cerrar no deja pasos de más", async ({ page }) => {
    await entrar(page);
    await page.getByRole("link", { name: "Alumnas" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Alumnas" })).toBeVisible();
    const fila = page.locator(".alumnas .fila").first();
    const ventana = page.getByRole("dialog");
    await fila.click();
    await expect(ventana).toBeVisible();
    await page.goBack();
    await expect(ventana).toBeHidden();
    await expect(page).toHaveURL(/alumnas/);
    await expect(fila).toBeFocused();
    for (const cerrar of [() => ventana.getByRole("button", { name: "Cerrar" }).click(), () => page.keyboard.press("Escape")]) {
      await fila.click();
      await expect(ventana).toBeVisible();
      await cerrar();
      await expect(ventana).toBeHidden();
    }
    await page.goBack();
    await expect(page).toHaveURL(/hoy/);
  });

  test("desde la ficha se llega a cobrar, y el recordatorio queda anotado", async ({ page }) => {
    const q = (await db.query(`select q.id, a.nombre from cuotas q join alumnas a on a.id = q.alumna_id join contactos t on t.alumna_id = a.id join estudios e on e.id = a.estudio_id
      where e.slug = 'estudio-aljibe' and a.activa and q.vence < hoy() and pagado(q.id) < q.monto and not q.suelta order by q.vence, a.nombre limit 1`)).rows[0];
    await db.query("update cuotas set recordada = null where id = $1", [q.id]);
    await entrar(page);
    await page.goto("/panel/alumnas");
    await page.getByLabel("Buscar por nombre").fill(q.nombre);
    await page.locator(".alumnas .fila").first().click();
    const ficha = page.getByRole("dialog");
    await expect(ficha.getByRole("link", { name: "Escribirle por WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+$/);
    await ficha.getByRole("link", { name: "Cargar pago" }).click();
    await expect(page).toHaveURL(/cuotas\?alumna=/);
    const cuota = page.getByRole("region", { name: q.nombre });
    await expect(cuota.getByLabel("Cuánto pagó").first()).toBeVisible();
    // Sin abrir WhatsApp de verdad.
    await cuota.getByRole("link", { name: "Recordarle por WhatsApp" }).evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
    await cuota.getByRole("link", { name: "Recordarle por WhatsApp" }).click();
    await expect(cuota.getByText(/^Último recordatorio:/)).toBeVisible();
    await db.query("update cuotas set recordada = null where alumna_id = (select alumna_id from cuotas where id = $1)", [q.id]);
  });

  test("una búsqueda sin resultados ofrece agregarla o borrar lo escrito", async ({ page }) => {
    await entrar(page);
    await page.goto("/panel/alumnas");
    const buscar = page.getByLabel("Buscar por nombre");
    await buscar.fill("Zzz Nadie");
    await page.getByRole("button", { name: "Agregar a «Zzz Nadie»" }).click();
    await expect(page.getByRole("dialog").getByLabel("Nombre")).toHaveValue("Zzz Nadie");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Borrar la búsqueda" }).click();
    await expect(buscar).toHaveValue("");
    await expect(buscar).toBeFocused();
  });
});
