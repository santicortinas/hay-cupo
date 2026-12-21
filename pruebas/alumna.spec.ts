import AxeBuilder from "@axe-core/playwright";
import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

const huella = (clave: string) => createHash("sha256").update(clave).digest();
const CARLA = huella("carla");

test.describe("reglas del panel de la alumna", () => {
  // Como administrador, y cada prueba se deshace al terminar.
  let db: Client;
  let duena: string;
  const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
  const falla = async (sql: string, datos: unknown[], mensaje: RegExp) => {
    await db.query("savepoint s");
    await expect(db.query(sql, datos)).rejects.toThrow(mensaje);
    await db.query("rollback to s");
  };
  const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
  const panel = (h = CARLA) => uno("select alumna_panel($1)", [h]);
  const alumna = (nombre: string) => uno("select id from alumnas where nombre = $1", [nombre]);
  /** Lunes 9:00, dentro de n semanas: Carla tiene cama fija y quedan dos libres. */
  const lunes9 = (n: number) => uno(
    `select c.id from clases c join horarios h on h.id = c.horario_id join estudios e on e.id = h.estudio_id
     where e.slug = 'estudio-aljibe' and h.dia = 1 and h.hora = '09:00' and dia_de(c.inicio) = date_trunc('week', hoy()::timestamp)::date + $1::int * 7`, [n]);
  const lugar = (clase: string, nombre: string) =>
    uno("select l.id from lugares l join alumnas a on a.id = l.alumna_id where l.clase_id = $1 and a.nombre = $2", [clase, nombre]);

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
    await db.query("select dar_acceso($1, $2)", [await alumna("Carla N."), CARLA]);
    await soy("");
  });
  test.afterEach(() => db.query("rollback"));

  test("a tiempo recupera, tarde no, y una falta no se carga dos veces", async () => {
    const [a, b] = [await lunes9(2), await lunes9(3)];
    const antes = (await panel()).recuperar.length;
    expect(await uno("select alumna_falta($1, $2)", [CARLA, await lugar(a, "Carla N.")])).toBe(true);
    expect((await panel()).recuperar).toHaveLength(antes + 1);
    await falla("select alumna_falta($1, $2)", [CARLA, await lugar(a, "Carla N.")], /Ya habías avisado/);
    await db.query("update clases set inicio = now() + interval '3 hours' where id = $1", [b]);
    expect(await uno("select alumna_falta($1, $2)", [CARLA, await lugar(b, "Carla N.")])).toBe(false);
    expect((await panel()).recuperar).toHaveLength(antes + 1);
    // Queda anotado que lo hizo ella.
    expect(await uno("select count(*)::int from cambios where clase_id = any($1) and miembro_id is null and que = 'Falta cargada'", [[a, b]])).toBe(2);
  });

  test("reserva solo si tiene una clase para recuperar, y avisar a tiempo se la devuelve", async () => {
    const libre = await uno(
      `select c.id from clases c join horarios h on h.id = c.horario_id where c.estudio_id = (select estudio_id from clases where id = $1)
       and h.dia = 3 and c.cancelada is null and c.inicio > now() + interval '8 days'
       and (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) < c.cupo
       and not exists (select from lugares l join alumnas a on a.id = l.alumna_id where l.clase_id = c.id and a.nombre = 'Carla N.') order by c.inicio limit 1`, [await lunes9(1)]);
    if ((await panel()).recuperar.length === 0) await falla("select alumna_reservar($1, $2)", [CARLA, libre], /No tenés clases para recuperar/);
    await db.query("select alumna_falta($1, $2)", [CARLA, await lugar(await lunes9(2), "Carla N.")]);
    const antes = (await panel()).recuperar.length;
    await db.query("select alumna_reservar($1, $2)", [CARLA, libre]);
    const p = await panel();
    expect(p.recuperar).toHaveLength(antes - 1);
    expect(p.clases.some((c: any) => c.recupera)).toBe(true);
    await falla("select alumna_reservar($1, $2)", [CARLA, libre], /./);
    expect(await uno("select alumna_falta($1, $2)", [CARLA, await lugar(libre, "Carla N.")])).toBe(true);
    expect((await panel()).recuperar).toHaveLength(antes);
  });

  test("la alerta va en clases completas y avisa cuando se libera un lugar", async () => {
    await db.query("select alumna_falta($1, $2)", [CARLA, await lugar(await lunes9(2), "Carla N.")]);
    const { opciones } = await panel();
    const llena = opciones.find((o: any) => !o.libre);
    const conLugar = opciones.find((o: any) => o.libre);
    await falla("select alumna_reservar($1, $2)", [CARLA, llena.clase], /No quedan camas libres/);
    await falla("select alumna_alerta($1, $2, true)", [CARLA, conLugar.clase], /Esa clase cambió/);
    await db.query("select alumna_alerta($1, $2, true)", [CARLA, llena.clase]);
    const mirar = async () => (await panel()).opciones.find((o: any) => o.clase === llena.clase);
    expect(await mirar()).toMatchObject({ alerta: true, libre: false });
    await soy(duena);
    await db.query("select cargar_falta((select id from lugares where clase_id = $1 and falta_avisada is null limit 1), null, false)", [llena.clase]);
    await soy("");
    expect(await mirar()).toMatchObject({ alerta: true, libre: true });
    await db.query("select alumna_reservar($1, $2)", [CARLA, llena.clase]);
    expect(await uno("select count(*)::int from alertas")).toBe(0);
  });

  test("con su enlace no toca lo de otra alumna ni lo de otro estudio", async () => {
    const clase = await lunes9(2);
    await falla("select alumna_falta($1, $2)", [CARLA, await lugar(clase, "Sol M.")], /No encontramos esa clase/);
    const ajena = await uno("select c.id from clases c join estudios e on e.id = c.estudio_id where e.slug <> 'estudio-aljibe' and c.inicio > now() limit 1");
    await falla("select alumna_reservar($1, $2)", [CARLA, ajena], /No encontramos esa clase/);
    await falla("select alumna_alerta($1, $2, true)", [CARLA, ajena], /Esa clase cambió/);
    // Lo que recibe no nombra a ninguna otra alumna.
    const texto = JSON.stringify(await panel());
    for (const { nombre } of (await db.query("select nombre from alumnas where nombre <> 'Carla N.'")).rows) expect(texto).not.toContain(nombre);
    // La dueña de un estudio no da acceso a la alumna de otro.
    await soy(await uno(`select id from auth."user" where email = 'duena@zaguan.test'`));
    await falla("select dar_acceso($1, $2)", [await alumna("Carla N."), huella("x")], /No encontramos a esa alumna/);
    await soy(await uno(`select id from auth."user" where email = 'belen@aljibe.test'`));
    await falla("select dar_acceso($1, $2)", [await alumna("Carla N."), huella("x")], /Solo la dueña/);
  });

  test("otro enlace, anularlo o borrar a la alumna deja afuera al anterior", async () => {
    const carla = await alumna("Carla N.");
    await soy(duena);
    await db.query("select dar_acceso($1, $2)", [carla, huella("nuevo")]);
    await falla("select alumna_panel($1)", [CARLA], /ya no funciona/);
    await falla("select alumna_panel($1)", [null], /ya no funciona/);
    expect((await panel(huella("nuevo"))).nombre).toBe("Carla N.");
    await db.query("savepoint b");
    await db.query("select borrar_alumna($1)", [carla]);
    await falla("select alumna_panel($1)", [huella("nuevo")], /ya no funciona/);
    await db.query("rollback to b");
    await db.query("select dar_acceso($1, null)", [carla]);
    await falla("select alumna_panel($1)", [huella("nuevo")], /ya no funciona/);
  });

  test("la app no lee huellas ni alertas, ni usa las piezas internas", async () => {
    await db.query("set local role hc_app");
    for (const sql of ["select huella from accesos", "select * from alertas", "select con_enlace('x')", "select asegurar(gen_random_uuid())",
      "select reservar(null, null, 1)", "insert into accesos default values"])
      await falla(sql, [], /permission denied/);
    expect(await uno("select count(alumna_id)::int from accesos")).toBe(0);
  });
});

const ingresar = async (page: Page, mail: string) => {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill(mail);
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/panel\/hoy/);
};
const revisar = async (page: Page, donde: string) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`), donde).toEqual([]);
};

test("la dueña le da el enlace, y la alumna avisa que falta, reserva y pone una alerta", async ({ page, browser }) => {
  await ingresar(page, "duena@aljibe.test");
  const ficha = async () => {
    await page.goto("/panel/alumnas");
    await page.getByLabel("Buscar por nombre").fill("lucía b");
    await page.getByRole("button", { name: /Lucía B\./ }).click();
    return page.getByRole("dialog");
  };
  const dialogo = await ficha();
  await dialogo.getByRole("button", { name: "Darle acceso" }).click();
  await dialogo.getByRole("button", { name: "Crear enlace" }).click();
  const enlace = await dialogo.getByLabel("Enlace de Lucía B.").inputValue();
  expect(await dialogo.getByRole("link", { name: "Mandarlo por WhatsApp" }).getAttribute("href")).toContain(encodeURIComponent(enlace));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await revisar(page, "enlace en la ficha");

  const contexto = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce", baseURL: process.env.BETTER_AUTH_URL });
  const ella = await contexto.newPage();
  await ella.goto("/mi");
  await expect(ella.getByRole("heading", { name: "Entrá con tu enlace" })).toBeVisible();
  await ella.goto(`/mi/entrar#${"a".repeat(43)}`);
  await ella.getByRole("button", { name: "Entrar" }).click();
  await expect(ella.getByText("Este enlace no funciona.", { exact: false })).toBeVisible();
  await ella.goto("about:blank");
  await ella.goto(enlace);
  await revisar(ella, "entrar");
  await ella.getByRole("button", { name: "Entrar" }).click();
  await expect(ella.getByRole("heading", { name: "Hola, Lucía" })).toBeVisible();
  const [cookie] = await contexto.cookies(`${process.env.BETTER_AUTH_URL}/mi`);
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/mi" });

  // La última de la lista: seguro que falta más de 12 horas.
  await ella.getByText(/^Ver \d+ clases? más$/).click();
  await ella.locator(".mis-clases summary").last().click();
  await expect(ella.getByText("Estás a tiempo").filter({ visible: true })).toHaveCount(1);
  await revisar(ella, "avisar que no va");
  await ella.getByRole("button", { name: "Sí, avisar que no voy" }).last().click();
  await expect(ella.getByText("Tenés una clase para recuperar.").first()).toBeVisible();
  await expect(ella.getByText("Avisaste que no vas")).toBeVisible();

  const poner = ella.getByRole("button", { name: /^Poner alerta/ });
  while (!(await poner.count())) await ella.getByRole("button", { name: "Ver más" }).click();
  await poner.first().click();
  await expect(ella.getByText("Alerta puesta.", { exact: false })).toBeVisible();
  await expect(ella.getByRole("button", { name: /^Sacar alerta/ })).toHaveCount(1);
  await revisar(ella, "mis clases");
  await ella.getByRole("button", { name: /^Reservar/ }).first().click();
  await expect(ella.getByText("Listo, el lugar es tuyo.")).toBeVisible();
  await expect(ella.getByText("Recuperás una clase", { exact: false })).toBeVisible();

  // Con el enlace de alumna no se entra al panel del estudio.
  await ella.goto("/panel/hoy");
  await expect(ella).toHaveURL(/ingresar/);
  // Al anularlo, queda afuera.
  const otra = await ficha();
  await otra.getByRole("button", { name: "Cambiar o anular" }).click();
  await otra.locator("summary", { hasText: "Anular enlace" }).click();
  await otra.getByRole("button", { name: "Sí, anular" }).click();
  await expect(page.getByText("Anulamos su enlace.", { exact: false }).filter({ visible: true }).first()).toBeVisible();
  await ella.goto("/mi");
  await expect(ella.getByRole("heading", { name: "Entrá con tu enlace" })).toBeVisible();
  await contexto.close();
});

test("la dueña le da un lugar fijo desde la ficha", async ({ page }) => {
  await ingresar(page, "duena@aljibe.test");
  await page.goto("/panel/alumnas");
  await page.getByRole("button", { name: /^Sin horario/ }).click();
  const fila = page.locator(".fila").first();
  const nombre = await fila.locator("strong").innerText();
  await fila.click();
  const ficha = page.getByRole("dialog");
  await ficha.getByRole("button", { name: "Dar lugar fijo" }).click();
  // El último: el lunes a las 9 lo usan otras pruebas.
  await ficha.getByRole("button", { name: /^Dar lugar (Lunes|Martes|Miércoles|Jueves|Viernes|Sábado)/ }).last().click();
  await expect(page.getByText("Ya tiene su cama fija.").filter({ visible: true }).first()).toBeVisible();
  await page.goto("/panel/alumnas");
  await page.getByLabel("Buscar por nombre").fill(nombre);
  await expect(page.locator(".fila").first()).toContainText(/(Lun|Mar|Mié|Jue|Vie|Sáb) \d\d:00/);
});
