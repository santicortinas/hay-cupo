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
  // Una cuenta cualquiera hace de Carla: la prueba se deshace al terminar.
  let carla: string;
  const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
  const falla = async (sql: string, datos: unknown[], mensaje: RegExp) => {
    await db.query("savepoint s");
    await expect(db.query(sql, datos)).rejects.toThrow(mensaje);
    await db.query("rollback to s");
  };
  const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
  const panel = () => uno("select alumna_panel()");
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
    carla = "carla-de-prueba";
  });
  test.afterAll(() => db.end());
  test.beforeEach(async () => {
    await db.query("begin");
    await soy(duena);
    await db.query("select asegurar_clases()");
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ($1, 'Carla', 'carla@prueba.test', false)`, [carla]);
    await db.query("select dar_acceso($1, $2)", [await alumna("Carla N."), CARLA]);
    await db.query("select aceptar_invitacion($1, $2)", [CARLA, carla]);
    await soy(carla);
  });
  test.afterEach(() => db.query("rollback"));

  test("a tiempo recupera, tarde no, y una falta no se carga dos veces", async () => {
    const [a, b] = [await lunes9(2), await lunes9(3)];
    const antes = (await panel()).recuperar.length;
    expect(await uno("select alumna_falta($1)", [await lugar(a, "Carla N.")])).toBe(true);
    expect((await panel()).recuperar).toHaveLength(antes + 1);
    await falla("select alumna_falta($1)", [await lugar(a, "Carla N.")], /Ya habías avisado/);
    await db.query("update clases set inicio = now() + interval '3 hours' where id = $1", [b]);
    expect(await uno("select alumna_falta($1)", [await lugar(b, "Carla N.")])).toBe(false);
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
    if ((await panel()).recuperar.length === 0) await falla("select alumna_reservar($1)", [libre], /No tenés clases para recuperar/);
    await db.query("select alumna_falta($1)", [await lugar(await lunes9(2), "Carla N.")]);
    const antes = (await panel()).recuperar.length;
    await db.query("select alumna_reservar($1)", [libre]);
    const p = await panel();
    expect(p.recuperar).toHaveLength(antes - 1);
    expect(p.clases.some((c: any) => c.recupera)).toBe(true);
    await falla("select alumna_reservar($1)", [libre], /./);
    expect(await uno("select alumna_falta($1)", [await lugar(libre, "Carla N.")])).toBe(true);
    expect((await panel()).recuperar).toHaveLength(antes);
  });

  test("la alerta va en clases completas y avisa cuando se libera un lugar", async () => {
    await db.query("select alumna_falta($1)", [await lugar(await lunes9(2), "Carla N.")]);
    const { opciones } = await panel();
    const llena = opciones.find((o: any) => !o.libre);
    const conLugar = opciones.find((o: any) => o.libre);
    await falla("select alumna_reservar($1)", [llena.clase], /No quedan camas libres/);
    await falla("select alumna_alerta($1, true)", [conLugar.clase], /Esa clase cambió/);
    await db.query("select alumna_alerta($1, true)", [llena.clase]);
    const mirar = async () => (await panel()).opciones.find((o: any) => o.clase === llena.clase);
    expect(await mirar()).toMatchObject({ alerta: true, libre: false });
    await soy(duena);
    await db.query("select cargar_falta((select id from lugares where clase_id = $1 and falta_avisada is null limit 1), null, false)", [llena.clase]);
    await soy(carla);
    expect(await mirar()).toMatchObject({ alerta: true, libre: true });
    await db.query("select alumna_reservar($1)", [llena.clase]);
    expect(await uno("select count(*)::int from alertas")).toBe(0);
  });

  test("con su enlace no toca lo de otra alumna ni lo de otro estudio", async () => {
    const clase = await lunes9(2);
    await falla("select alumna_falta($1)", [await lugar(clase, "Sol M.")], /No encontramos esa clase/);
    const ajena = await uno("select c.id from clases c join estudios e on e.id = c.estudio_id where e.slug <> 'estudio-aljibe' and c.inicio > now() limit 1");
    await falla("select alumna_reservar($1)", [ajena], /No encontramos esa clase/);
    await falla("select alumna_alerta($1, true)", [ajena], /Esa clase cambió/);
    // Lo que recibe no nombra a ninguna otra alumna.
    const texto = JSON.stringify(await panel());
    for (const { nombre } of (await db.query("select nombre from alumnas where nombre <> 'Carla N.'")).rows) expect(texto).not.toContain(nombre);
    // La dueña de un estudio no da acceso a la alumna de otro.
    await soy(await uno(`select id from auth."user" where email = 'duena@zaguan.test'`));
    await falla("select dar_acceso($1, $2)", [await alumna("Carla N."), huella("x")], /No encontramos a esa alumna/);
    await soy(await uno(`select id from auth."user" where email = 'belen@aljibe.test'`));
    await falla("select dar_acceso($1, $2)", [await alumna("Carla N."), huella("x")], /Solo la dueña/);
  });

  test("ve el logo y el color de su estudio aunque la página no esté publicada, y no los de otro", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    const logos = [];
    for (const [mail, color] of [["duena@zaguan.test", "#111111"], ["duena@aljibe.test", "#aa3366"]]) {
      await soy(await uno("select id from auth.\"user\" where email = $1", [mail]));
      await db.query("select guardar_pagina(false, null, null, null, $1, false)", [color]);
      await db.query("select guardar_logo($1)", [png]);
      logos.push((await uno("select mi_marca()")).logo);
    }
    const lee = async (logo: string) => {
      const [, slug, v] = logo.match(/^\/(.+)\/logo\?v=(\d+)$/)!;
      return (await db.query("select tipo from logo_publico($1, $2)", [slug, v])).rowCount;
    };
    for (const id of [carla, await uno(`select id from auth."user" where email = 'belen@aljibe.test'`)]) {
      await soy(id);
      expect(await uno("select mi_marca()")).toMatchObject({ color: "#aa3366", logo: logos[1] });
      expect([await lee(logos[0]), await lee(logos[1])]).toEqual([0, 1]);
    }
    await soy("");
    expect(await uno("select mi_marca()")).toBeNull();
    expect(await lee(logos[1])).toBe(0);
  });

  test("la invitación sirve una vez, vence, y no une cuentas de otras personas", async () => {
    const [id, sol] = [await alumna("Carla N."), await alumna("Sol M.")];
    const usada = /ya se usó o venció/;
    await falla("select aceptar_invitacion($1, $2)", [CARLA, carla], usada);
    await falla("select invitacion(null)", [], usada);
    await soy(duena);
    await db.query("select dar_acceso($1, $2)", [sol, huella("vieja")]);
    await db.query("select dar_acceso($1, $2)", [sol, huella("sol")]);
    await falla("select invitacion($1)", [huella("vieja")], usada);
    expect(await uno("select invitacion($1)", [huella("sol")])).toMatchObject({ nombre: "Sol M.", usuario: null });
    // Ni con la cuenta de la dueña ni con la de otra alumna.
    await falla("select aceptar_invitacion($1, $2)", [huella("sol"), duena], /ya tiene una cuenta/);
    await falla("select aceptar_invitacion($1, $2)", [huella("sol"), carla], /duplicate key/);
    await db.query("update accesos set creado = now() - interval '31 days'");
    await falla("select invitacion($1)", [huella("sol")], usada);
    // Quien ya tiene cuenta recibe otra invitación para cambiar la contraseña.
    await db.query("select dar_acceso($1, $2)", [id, huella("otra")]);
    expect((await uno("select invitacion($1)", [huella("otra")])).usuario).toBe(carla);
  });

  test("quitarle el acceso o borrarla la deja afuera", async () => {
    const id = await alumna("Carla N.");
    for (const cambio of ["quitar_acceso", "borrar_alumna"]) {
      await db.query("savepoint b");
      await soy(duena);
      await db.query(`select ${cambio}($1)`, [id]);
      await soy(carla);
      await falla("select alumna_panel()", [], /ya no tiene acceso/);
      await db.query("rollback to b");
    }
    await falla("select quitar_acceso($1)", [id], /./);
    await soy("");
    await falla("select alumna_panel()", [], /ya no tiene acceso/);
  });

  test("la app no lee huellas ni alertas, ni usa las piezas internas", async () => {
    await db.query("set local role hc_app");
    for (const sql of ["select huella from accesos", "select * from alertas", "select con_enlace('x')", "select soy_alumna()", "insert into cuentas_alumna default values", "select asegurar(gen_random_uuid())",
      "select reservar(null, null, 1)", "insert into accesos default values"])
      await falla(sql, [], /permission denied/);
    // Ni siquiera la suya: lo que ve sale de las funciones.
    for (const t of ["accesos", "cuentas_alumna", "alumnas", "lugares", "clases"]) expect(await uno(`select count(estudio_id)::int from ${t}`), t).toBe(0);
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

test("la dueña la invita, y la alumna crea su cuenta, avisa que falta, reserva y pone una alerta", async ({ page, browser }) => {
  await ingresar(page, "duena@aljibe.test");
  const ficha = async () => {
    await page.goto("/panel/alumnas");
    await page.getByLabel("Buscar por nombre").fill("lucía b");
    await page.getByRole("button", { name: /Lucía B\./ }).click();
    return page.getByRole("dialog");
  };
  const dialogo = await ficha();
  await dialogo.getByRole("button", { name: "Darle acceso" }).click();
  await dialogo.getByRole("button", { name: "Crear invitación" }).click();
  const enlace = await dialogo.getByLabel("Invitación de Lucía B.").inputValue();
  expect(await dialogo.getByRole("link", { name: "Mandarla por WhatsApp" }).getAttribute("href")).toContain(encodeURIComponent(enlace));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await revisar(page, "enlace en la ficha");

  const contexto = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce", baseURL: process.env.BETTER_AUTH_URL });
  const ella = await contexto.newPage();
  const crear = async (mail: string | null, clave: string) => {
    if (mail) await ella.getByLabel("Tu mail").fill(mail);
    await ella.getByLabel("Contraseña, de 8").fill(clave);
    await ella.getByRole("button", { name: mail ? "Crear mi cuenta" : "Guardar y entrar" }).click();
  };
  await ella.goto("/mi");
  await expect(ella).toHaveURL(/ingresar/);
  await ella.goto(`/mi/entrar#${"a".repeat(43)}`);
  await expect(ella.getByText("Esta invitación ya se usó o venció.", { exact: false })).toBeVisible();
  await ella.goto("about:blank");
  await ella.goto(enlace);
  await expect(ella.getByRole("heading", { name: "Hola, Lucía. Creá tu cuenta" })).toBeVisible();
  await revisar(ella, "crear cuenta");
  await crear("duena@aljibe.test", "clave-de-lucia");
  await expect(ella.getByText("Ese mail ya tiene una cuenta.", { exact: false })).toBeVisible();
  await crear("lucia@prueba.test", "clave-de-lucia");
  await expect(ella.getByRole("heading", { name: "Hola, Lucía" })).toBeVisible();
  await expect(ella).toHaveURL(/\/mi$/);

  // La última de la lista: seguro que falta más de 12 horas.
  await ella.getByText(/^Ver \d+ clases? más$/).click();
  await ella.locator(".mis-clases summary").last().click();
  await expect(ella.getByText("Estás a tiempo").filter({ visible: true })).toHaveCount(1);
  await revisar(ella, "avisar que no va");
  await ella.getByRole("button", { name: "Sí, avisar que no voy" }).last().click();
  await expect(ella.getByText("Tenés una clase para recuperar.").first()).toBeVisible();
  // Queda aparte de las que tiene agendadas, y dice si la pierde.
  await expect(ella.locator(".estado", { hasText: "Avisaste que no vas" })).toBeHidden();
  await ella.getByRole("button", { name: "Canceladas 1" }).click();
  await expect(ella.locator(".estado", { hasText: "Avisaste que no vas" })).toBeVisible();
  await expect(ella.getByText("No la perdés.", { exact: false }).filter({ visible: true })).toHaveCount(1);
  await expect(ella.getByText(/^No puedo ir/).filter({ visible: true })).toHaveCount(1);
  await revisar(ella, "canceladas aparte");

  const poner = ella.getByRole("button", { name: /^Poner alerta/ });
  await ella.getByRole("link", { name: "Ver todos los horarios" }).click();
  await expect(ella.getByRole("heading", { name: "Reservar" })).toBeVisible();
  const dias = ella.getByRole("toolbar", { name: "Qué día" }).getByRole("button");
  for (let i = 0; !(await poner.count()); i++) await dias.nth(i).click();
  await poner.first().click();
  await expect(ella.getByText("Alerta puesta.", { exact: false })).toBeVisible();
  await expect(ella.getByRole("button", { name: /^Sacar alerta/ })).toHaveCount(1);
  await revisar(ella, "mis clases");
  // Un día que no sea hoy: según la hora, primero pregunta.
  await ella.getByRole("button", { name: /con lugar para vos$/ }).nth(2).click();
  await ella.getByRole("button", { name: /^Reservar/ }).first().click();
  await expect(ella.getByText(/Listo, el lugar es tuyo\. Te esperan el/)).toBeVisible();
  await expect(ella.getByText("Ya vas", { exact: false }).first()).toBeVisible();
  await ella.goto("/mi");
  await expect(ella.getByText("Recuperás una clase", { exact: false })).toBeVisible();
  // Según la hora, puede ser una clase que usan otras pruebas: se saca.
  const db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
  const { rows } = await db.query(`update recuperaciones r set usada_en = null from lugares l join alumnas a on a.id = l.alumna_id join clases c on c.id = l.clase_id
    where l.id = r.usada_en and a.nombre = 'Lucía B.' and c.inicio > now() returning l.id`);
  await db.query("delete from lugares where id = any($1)", [rows.map((r) => r.id)]);
  await db.query("delete from cambios k using alumnas a where a.id = k.alumna_id and a.nombre = 'Lucía B.' and k.que like 'Recuperación %'");
  await db.end();

  // Con la cuenta de alumna no se entra al panel del estudio.
  for (const ruta of ["hoy", "alumnas", "cuotas", "semana"]) {
    await ella.goto(`/panel/${ruta}`);
    await expect(ella).toHaveURL(/\/mi$/);
  }
  // Se olvidó la contraseña: otra invitación, y la de antes ya no sirve.
  const otra = await ficha();
  await otra.getByRole("button", { name: "Cambiar o quitar" }).click();
  await otra.getByRole("button", { name: "Hacer otra invitación" }).click();
  await ella.goto("about:blank");
  await ella.goto(await otra.getByLabel("Invitación de Lucía B.").inputValue());
  await expect(ella.getByText("lucia@prueba.test", { exact: false })).toBeVisible();
  await crear(null, "otra-clave-de-lucia");
  await expect(ella.getByRole("heading", { name: "Hola, Lucía" })).toBeVisible();
  await ella.getByRole("link", { name: "Mi perfil" }).click();
  await ella.getByRole("button", { name: "Salir" }).click();
  await expect(ella).toHaveURL(/ingresar/);
  const entrar = async (clave: string) => {
    await ella.getByLabel("Mail").fill("lucia@prueba.test");
    await ella.getByLabel("Contraseña").fill(clave);
    await ella.getByRole("button", { name: "Ingresar" }).click();
  };
  await entrar("clave-de-lucia");
  await expect(ella.getByText("no coinciden", { exact: false })).toBeVisible();
  await entrar("otra-clave-de-lucia");
  await expect(ella.getByRole("heading", { name: "Hola, Lucía" })).toBeVisible();
  // Al quitarle el acceso, queda afuera.
  const ultima = await ficha();
  await ultima.getByRole("button", { name: "Cambiar o quitar" }).click();
  await ultima.locator("summary", { hasText: "Quitarle el acceso" }).click();
  await ultima.getByRole("button", { name: "Sí, quitarle el acceso" }).click();
  await expect(page.getByText("Ya no puede entrar.").filter({ visible: true }).first()).toBeVisible();
  await ella.goto("/mi");
  await expect(ella).toHaveURL(/ingresar/);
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
  await expect(ficha.getByText("Libre solo ese día", { exact: false })).toBeVisible();
  await ficha.getByRole("button", { name: /fijos? libres?$/ }).last().click();
  await revisar(page, "calendario en la ficha");
  await ficha.locator(".turnos-fijos summary").last().click();
  await ficha.getByRole("button", { name: "Dar turno fijo" }).last().click();
  await expect(page.getByText("Ya tiene su cama fija.").filter({ visible: true }).first()).toBeVisible();
  await page.goto("/panel/alumnas");
  await page.getByLabel("Buscar por nombre").fill(nombre);
  await expect(page.locator(".fila").first()).toContainText(/(Lun|Mar|Mié|Jue|Vie|Sáb) \d\d:00/);
});
