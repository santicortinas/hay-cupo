import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

const huella = (clave: string) => createHash("sha256").update(clave).digest();
let db: Client;
const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
const usuario = (mail: string) => uno(`select id from auth."user" where email = $1`, [mail]);
async function falla(sql: string, datos: unknown[], con: RegExp) {
  await db.query("savepoint f");
  await expect(db.query(sql, datos)).rejects.toThrow(con);
  await db.query("rollback to f");
}
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
});
test.afterAll(() => db.end());

test.describe("reglas", () => {
  let duena: string;
  let otra: string;
  let belen: string;
  let carla: string;
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  test.beforeEach(async () => {
    await db.query("begin");
    [duena, otra, belen] = [await usuario("duena@aljibe.test"), await usuario("duena@zaguan.test"), await usuario("belen@aljibe.test")];
    await soy(duena);
    await db.query("select asegurar_clases()");
    carla = await uno("select id from alumnas where nombre = 'Carla N.' and activa");
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-carla', 'Carla', 'carla@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [carla, huella("c")]);
    await db.query("select aceptar_invitacion($1, 'u-carla')", [huella("c")]);
  });
  test.afterEach(() => db.query("rollback"));

  test("ve todos los horarios aunque no pueda reservar, solo los de su estudio y sin nombres", async () => {
    await db.query("delete from recuperaciones where alumna_id = $1 and usada_en is null", [carla]);
    await soy("u-carla");
    expect((await uno("select alumna_panel()")).opciones).toEqual([]);
    const agenda = await uno("select alumna_agenda()");
    const e = await uno("select estudio_id from alumnas where id = $1", [carla]);
    expect(agenda.length).toBe(await uno("select count(*)::int from clases where estudio_id = $1 and inicio > now() and cancelada is null", [e]));
    expect(Object.keys(agenda[0]).sort()).toEqual(["clase", "fecha", "hora", "lugar", "profe", "va"]);
    expect(agenda.filter((c: any) => c.va).length).toBeGreaterThan(0);
    // Si avisa que falta, ya no va.
    const suya = agenda.filter((c: any) => c.va).at(-1).clase;
    await db.query("select alumna_falta((select id from lugares where clase_id = $1 and alumna_id = $2))", [suya, carla]);
    expect((await uno("select alumna_agenda()")).find((c: any) => c.clase === suya)).toMatchObject({ va: false, lugar: true });
  });

  test("las novedades las publica la dueña, las ve su estudio y se van solas", async () => {
    await db.query("delete from novedades");
    await db.query("select agregar_novedad('Cerramos el viernes', hoy())");
    await falla("select agregar_novedad('Cerramos el viernes', hoy())", [], /ya está publicada/);
    await falla("select agregar_novedad('  ', hoy())", [], /Escribí la novedad/);
    await falla("select agregar_novedad('Vieja', hoy() - 1)", [], /hasta qué día/);
    await soy("u-carla");
    expect((await uno("select alumna_estudio()")).novedades).toEqual(["Cerramos el viernes"]);
    await falla("select agregar_novedad('Yo', hoy())", [], /./);
    await db.query("update novedades set hasta = hoy() - 1");
    expect((await uno("select alumna_estudio()")).novedades).toEqual([]);
    const id = await uno("select id from novedades");
    await soy(otra);
    await falla("select quitar_novedad($1)", [id], /ya no está/);
    await soy(belen);
    await falla("select agregar_novedad('Yo', hoy())", [], /dueña/);
    await falla("select guardar_que_llevar('Yo')", [], /dueña/);
  });

  test("cada profe cambia solo su presentación, y la foto la ve solo su estudio", async () => {
    const miembro = (u: string) => uno("select id from miembros where usuario_id = $1", [u]);
    const [b, d] = [await miembro(belen), await miembro(duena)];
    await soy(belen);
    await db.query("select guardar_ficha_profe($1, 'Hola', $2, false)", [b, JPG]);
    await falla("select guardar_ficha_profe($1, 'No', null, false)", [d], /No encontramos/);
    await falla("select guardar_ficha_profe($1, 'Hola', $2, false)", [b, Buffer.from("<svg>")], /imagen/);
    await soy("u-carla");
    expect((await uno("select alumna_estudio()")).profes.find((p: any) => p.id === b)).toMatchObject({ frase: "Hola", foto: expect.any(Number) });
    expect(await uno("select foto_profe($1)", [b])).toEqual(JPG);
    await soy(otra);
    expect(await uno("select foto_profe($1)", [b])).toBeNull();
    await falla("select guardar_ficha_profe($1, 'No', null, false)", [b], /No encontramos/);
    await soy("");
    expect(await uno("select foto_profe($1)", [b])).toBeNull();
    // La dueña cambia la frase y la foto queda; después la quita.
    await soy(duena);
    await db.query("select guardar_ficha_profe($1, 'Otra', null, false)", [b]);
    expect(await uno("select foto_profe($1)", [b])).toEqual(JPG);
    await db.query("select guardar_ficha_profe($1, 'Otra', null, true)", [b]);
    expect(await uno("select foto_profe($1)", [b])).toBeNull();
  });

  test("opina una vez, de una clase suya a la que fue, y se borra con ella", async () => {
    const e = await uno("select estudio_id from alumnas where id = $1", [carla]);
    const pasada = async (dias: string, falto = false) => {
      const c = await uno(`insert into clases (estudio_id, horario_id, inicio, profe_id, cupo)
        select estudio_id, id, now() - $2::interval, profe_id, 30 from horarios where estudio_id = $1 limit 1 returning id`, [e, dias]);
      return uno(`insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, falta_avisada, a_tiempo) values ($1, $2, $3, 1, 'fija', $4, $5) returning id`,
        [e, c, carla, falto ? new Date() : null, falto ? false : null]);
    };
    const [reciente, vieja, falto] = [await pasada("3 hours"), await pasada("20 days"), await pasada("4 hours", true)];
    const ajeno = await uno("select l.id from lugares l join clases c on c.id = l.clase_id where l.estudio_id = $1 and l.alumna_id <> $2 and c.inicio < now() limit 1", [e, carla]);
    await soy("u-carla");
    expect((await uno("select alumna_estudio()")).opinar.lugar).toBe(reciente);
    for (const l of [vieja, falto, ajeno]) await falla("select alumna_opinar($1, 5, null)", [l], /No encontramos/);
    await falla("select alumna_opinar($1, 6, null)", [reciente], /Elegí/);
    await db.query("select alumna_opinar($1, 4, 'Muy bien')", [reciente]);
    await falla("select alumna_opinar($1, 1, 'Repetida')", [reciente], /Ya opinaste/);
    expect((await uno("select alumna_estudio()")).opinar).toBeNull();
    // La leen por los permisos de la base: solo la dueña de ese estudio.
    const leen = async (u: string) => {
      await soy(u);
      await db.query("set local role hc_app");
      const r = (await db.query("select puntaje, texto from opiniones")).rows;
      await db.query("reset role");
      return r;
    };
    expect(await leen(duena)).toEqual([{ puntaje: 4, texto: "Muy bien" }]);
    for (const u of [belen, otra, "u-carla"]) expect(await leen(u)).toEqual([]);
    await soy(duena);
    await db.query("select borrar_alumna($1)", [carla]);
    expect(await uno("select count(*)::int from opiniones")).toBe(0);
  });

  test("cambia su propio teléfono", async () => {
    await soy("u-carla");
    await falla("select alumna_telefono('123')", [], /teléfono/);
    await db.query("select alumna_telefono('+5491155550000')");
    expect(await uno("select telefono from contactos where alumna_id = $1", [carla])).toBe("+5491155550000");
    expect((await uno("select alumna_estudio()")).telefono).toBe("+5491155550000");
  });
});

test("la dueña publica una novedad y la alumna usa Inicio, Reservar y Perfil", async ({ page, browser }) => {
  const foto = async (p: Page, n: string, full = true) => { if (process.env.FOTOS) await p.screenshot({ path: `${process.env.FOTOS}/n-${n}.png`, fullPage: full }); };
  const revisar = async (p: Page, donde: string) => {
    expect((await new AxeBuilder({ page: p }).analyze()).violations.map((v) => `${v.id} ${v.nodes[0].target}`), donde).toEqual([]);
    expect(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), `${donde} desborda`).toBe(false);
  };
  await db.query('delete from auth."rateLimit"');
  await page.setViewportSize({ width: 360, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill("duena@aljibe.test");
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/panel\/hoy/);
  await page.goto("/panel/novedades");
  await page.getByLabel("Novedad", { exact: true }).fill("El viernes cerramos a las 18.");
  await page.getByRole("button", { name: "Publicar novedad" }).click();
  await expect(page.getByText("Publicamos la novedad.")).toBeVisible();
  await page.getByLabel("Lo ven en el detalle").fill("Medias y agua");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Guardamos qué llevar.")).toBeVisible();
  await page.goto("/panel/cuenta");
  await page.locator("summary", { hasText: "Cómo se presentan" }).click();
  const presentacion = page.getByRole("region", { name: "Presentación de Belén" });
  await presentacion.getByLabel("Una frase").fill("Doy clases tranquilas");
  await presentacion.getByLabel("Foto").setInputFiles("app/ingresar/estudio.jpg");
  await presentacion.getByRole("button", { name: "Guardar presentación" }).click();
  await expect(presentacion.getByAltText("Foto de Belén")).toBeVisible();
  await revisar(page, "ajustes");

  await page.goto("/panel/alumnas");
  await page.getByLabel("Buscar por nombre").fill("Flor A.");
  await page.getByRole("button", { name: /^Flor A\./ }).click();
  const ficha = page.getByRole("dialog");
  await ficha.getByRole("button", { name: "Darle acceso" }).click();
  await ficha.getByRole("button", { name: "Crear invitación" }).click();
  const enlace = await ficha.getByLabel(/^Invitación/).inputValue();
  const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, reducedMotion: "reduce" });
  const ella = await contexto.newPage();
  await ella.goto(enlace);
  await ella.getByLabel("Mail").fill("flor@prueba.test");
  await ella.getByLabel(/ontraseña/).first().fill("clave-de-flor");
  await ella.getByRole("button", { name: "Crear mi cuenta" }).click();
  await expect(ella.getByText("El viernes cerramos a las 18.")).toBeVisible();
  await revisar(ella, "inicio");
  await foto(ella, "inicio");
  await ella.getByRole("button", { name: "Ver la clase", exact: true }).click();
  const ics = await ella.request.get((await ella.getByRole("link", { name: "Agregar al calendario" }).getAttribute("href"))!);
  expect(ics.headers()["content-type"]).toContain("text/calendar");
  expect(await ics.text()).toMatch(/BEGIN:VEVENT[\s\S]*DTSTART:\d{8}T\d{6}Z/);
  expect((await ella.request.get("/mi/calendario/00000000-0000-0000-0000-000000000000")).status()).toBe(404);

  await ella.getByRole("button", { name: "Cerrar" }).filter({ visible: true }).click();
  await ella.getByRole("link", { name: "Reservar", exact: true }).click();
  await expect(ella.getByRole("heading", { name: "Reservar" })).toBeVisible();
  await ella.getByLabel("Profe").selectOption({ label: "Belén" });
  await revisar(ella, "reservar");
  await foto(ella, "reservar");
  await ella.getByRole("button", { name: /Ver la clase$/ }).first().click();
  const detalle = ella.getByRole("dialog").filter({ visible: true });
  await expect(detalle).toContainText("Doy clases tranquilas");
  await expect(detalle).toContainText("Medias y agua");
  await expect.poll(() => detalle.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await revisar(ella, "detalle");
  await foto(ella, "detalle", false);
  await ella.goto("/mi/reservar?dia=Lunes&hora=18:00");
  await expect(ella.getByText("Mostramos solo lunes a las 18:00.", { exact: false })).toBeVisible();
  // El color dice el momento del día.
  await expect(ella.locator(".ventanita").first()).toHaveClass(/luz-tarde/);

  await ella.goto("/mi/perfil");
  await ella.locator("summary", { hasText: "Teléfono" }).click();
  await ella.getByLabel("Tu celular").fill("11 5555 1234");
  await ella.getByRole("button", { name: "Guardar teléfono" }).click();
  await expect(ella.getByText("Guardamos tu teléfono.")).toBeVisible();
  await ella.locator("summary", { hasText: "Contraseña" }).click();
  await ella.getByLabel("Contraseña actual").fill("clave-de-flor");
  await ella.getByLabel("Contraseña nueva").fill("otra-clave-flor");
  await ella.getByRole("button", { name: "Cambiar contraseña" }).click();
  await expect(ella.getByText("Cambiaste la contraseña.")).toBeVisible();
  await expect(ella).toHaveURL(/perfil/);
  await revisar(ella, "perfil");
  await foto(ella, "perfil");
  for (const [ruta, n] of [["/mi/plan", "plan"], ["/mi/progreso", "progreso"]]) {
    await ella.goto(ruta);
    await revisar(ella, n);
    await foto(ella, n);
  }
  // Opina de una clase a la que fue.
  await db.query(`with c as (insert into clases (estudio_id, horario_id, inicio, profe_id, cupo) select h.estudio_id, h.id, now() - interval '2 hours', h.profe_id, 6
    from horarios h join miembros m on m.id = h.profe_id and m.nombre = 'Belén' limit 1 returning *)
    insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) select c.estudio_id, c.id, a.id, 1, 'fija' from c join alumnas a on a.nombre = 'Flor A.' and a.estudio_id = c.estudio_id`);
  await ella.goto("/mi/perfil");
  await ella.locator("summary", { hasText: "¿Cómo estuvo tu última clase?" }).click();
  await ella.getByLabel("Muy buena").check();
  await ella.getByLabel(/contar algo más/).fill("Me gustó");
  await revisar(ella, "opinar");
  await foto(ella, "opinar");
  await ella.getByRole("button", { name: "Mandar opinión" }).click();
  await expect(ella.getByText("Gracias. Lo va a leer la dueña del estudio.")).toBeVisible();
  await page.goto("/panel/novedades");
  await expect(page.getByText("Me gustó")).toBeVisible();
  await revisar(page, "novedades");
  await foto(page, "novedades");
  await contexto.close();
});
