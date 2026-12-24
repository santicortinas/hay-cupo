import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { arranque, enlaceRecordatorio, textoAviso, type Alumna, type Cuota, type Horario } from "../lib/formato";

// Lo que encontró la quinta auditoría, y las mejoras de la dueña y de la alumna.
const huella = (clave: string) => createHash("sha256").update(clave).digest();
let db: Client;
const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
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
  let duena: string, belen: string, horario: string, carla: string, clases: string[];
  const nueva = (nombre: string) => uno("select guardar_alumna(null, $1, null)", [nombre]);
  const plan = (nombre: string, precio: number, cuantas: number) => uno("select guardar_plan(null, $1, null, null, $2, $3)", [nombre, precio, cuantas]);
  const monto = (a: string) => uno("select monto from cuotas where alumna_id = $1 and not suelta order by mes desc limit 1", [a]);
  const cuota = (a: string) => uno("select id from cuotas where alumna_id = $1 and not suelta order by mes desc limit 1", [a]);
  const suelta = async (nombre: string, clase: string, cama: number | null = null) => {
    const a = await nueva(nombre);
    await db.query("select poner_plan($1, $2, 0)", [a, await plan(`Plan de ${nombre}`, 40000, 4)]);
    await db.query("select reservar_plan($1, c, $3) from clases c where id = $2", [a, clase, cama]);
    return a;
  };
  const enClase = (a: string, clase: string) => uno("select row_to_json(l) from lugares l where alumna_id = $1 and clase_id = $2", [a, clase]);
  const paraRecuperar = (a: string) => uno("select count(*)::int from recuperaciones where alumna_id = $1 and usada_en is null and cuota_id is null", [a]);

  test.beforeEach(async () => {
    await db.query("begin");
    duena = await uno(`select id from auth."user" where email = 'duena@aljibe.test'`);
    await soy(duena);
    belen = await uno(`select m.id from miembros m join auth."user" u on u.id = m.usuario_id where u.email = 'belen@aljibe.test'`);
    carla = await nueva("Carla Quinta");
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-qui', 'Carla', 'qui@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [carla, huella("q")]);
    await db.query("select aceptar_invitacion($1, 'u-qui')", [huella("q")]);
    await db.query("select asegurar_clases()");
    horario = await uno("select crear_horario(7, '05:15', $1, 2)", [belen]);
    clases = (await db.query("select id from clases where horario_id = $1 and inicio > now() + interval '1 day' order by inicio", [horario])).rows.map((r) => r.id);
  });
  test.afterEach(() => db.query("rollback"));

  test("un plan más caro siempre cobra la diferencia, aunque ya haya ido y vuelto, y nunca dos veces", async () => {
    const [chico, medio, grande] = [await plan("Q8", 78000, 8), await plan("Q12", 95000, 12), await plan("Q16", 110000, 16)];
    const pasar = (p: string) => db.query("select poner_plan($1, $2, null)", [carla, p]);
    await db.query("select poner_plan($1, $2, 78000)", [carla, chico]);
    await db.query("select cargar_pago($1, 78000, hoy(), 'efectivo')", [await cuota(carla)]);
    await pasar(grande);
    expect(await monto(carla)).toBe(110000);
    await pasar(chico);
    await pasar(grande);
    expect(await monto(carla)).toBe(110000);
    // La dueña corrige el monto al volver al plan chico: el próximo aumento se cobra de nuevo.
    await pasar(chico);
    await db.query("select cambiar_cuota($1, 78000, 'Volvió a su plan')", [await cuota(carla)]);
    await pasar(medio);
    expect(await monto(carla)).toBe(95000);
  });

  test("volver antes de una pausa vuelve a cobrar esos días aunque la cuota ya esté paga", async () => {
    await db.query("select cobrar_pausa(false)");
    // En el mes que viene, para que dé igual qué día corre la prueba.
    const dia = (n: number) => uno("select ((date_trunc('month', hoy()::timestamp) + interval '1 month')::date + $1::int)::text", [n]);
    await db.query("select poner_plan($1, $2, null)", [carla, await plan("Q12", 93000, 12)]);
    await db.query("select crear_cuotas($1)", [await dia(0)]);
    await db.query("select pausar_alumna($1, $2, $3)", [carla, await dia(5), await dia(20)]);
    const conPausa = await monto(carla);
    expect(conPausa).toBeLessThan(93000);
    await db.query("select cargar_pago($1, $2, hoy(), 'efectivo')", [await cuota(carla), conPausa]);
    await db.query("select cambiar_vuelta($1, $2)", [carla, await dia(10)]);
    expect(await monto(carla)).toBeGreaterThan(conPausa);
  });

  test("si se va quien cubría a una fija, ella recupera su lugar y se entera", async () => {
    // La clase completa: la fija nueva queda afuera ese día.
    const [ana, eva] = [await suelta("Ana Quinta", clases[1], 1), await suelta("Eva Quinta", clases[1], 2)];
    const r = await uno("select dar_fija($1, 1, $2)", [horario, carla]);
    expect(r).toMatchObject({ quedaron: 1 });
    expect(await enClase(carla, clases[1])).toMatchObject({ cubierta: true });
    expect(await paraRecuperar(carla)).toBe(1);
    // Se va la de la otra cama: la suya sigue ocupada.
    await db.query("select quitar_recuperacion($1)", [(await enClase(eva, clases[1])).id]);
    expect(await enClase(carla, clases[1])).toMatchObject({ cubierta: true });
    await db.query("select quitar_recuperacion($1)", [(await enClase(ana, clases[1])).id]);
    expect(await enClase(carla, clases[1])).toMatchObject({ cubierta: false, falta_avisada: null, cama: 1 });
    expect(await paraRecuperar(carla)).toBe(0);
    await soy("u-qui");
    expect((await uno("select mis_avisos()")).map((a: any) => a.tipo)).toContain("vuelve");
  });

  test("si ya usó la clase que le dieron a cambio, no vuelve a tener las dos", async () => {
    const ana = await suelta("Ana Quinta", clases[1], 1);
    await suelta("Eva Quinta", clases[1], 2);
    await db.query("select dar_fija($1, 1, $2)", [horario, carla]);
    const r = await uno("select id from recuperaciones where alumna_id = $1", [carla]);
    const otra = await uno("select c.id from clases c where c.horario_id <> $1 and c.estudio_id = mi_estudio() and c.inicio > now() + interval '1 day' and c.cancelada is null and cama_suelta(c) is not null order by c.inicio limit 1", [horario]);
    await db.query("select asignar($1, $2, null)", [r, otra]);
    await db.query("select quitar_recuperacion($1)", [(await enClase(ana, clases[1])).id]);
    expect(await enClase(carla, clases[1])).toMatchObject({ cubierta: true });
  });

  test("al reabrir una clase, la fija nueva tiene su cama; si está completa, una para acomodarla y el aviso", async () => {
    const ana = await suelta("Ana Quinta", clases[0], 1);
    await db.query("select cancelar_clase($1, 'Feriado')", [clases[0]]);
    await db.query("select poner_fija($1, 1, $2)", [horario, carla]);
    expect(await uno("select reabrir($1, null)", [clases[0]])).toEqual([]);
    expect(await enClase(carla, clases[0])).toMatchObject({ cama: 1, falta_avisada: null });
    expect(await enClase(ana, clases[0])).toMatchObject({ cama: 2, falta_avisada: null });

    // Ahora con la clase completa.
    await db.query("select sacar_fija($1, $2)", [horario, carla]);
    await suelta("Eva Quinta", clases[0]);
    await db.query("select cancelar_clase($1, 'Feriado')", [clases[0]]);
    await db.query("select poner_fija($1, 1, $2)", [horario, carla]);
    expect(await uno("select reabrir($1, null)", [clases[0]])).toEqual(["Carla Quinta"]);
    expect(await enClase(carla, clases[0])).toMatchObject({ cubierta: true });
    expect(await paraRecuperar(carla)).toBe(1);
  });

  test("si el estudio cancela una clase de un plan que ella ya no tiene, le queda para recuperar", async () => {
    const [ana, eva] = [await suelta("Ana Quinta", clases[0]), await suelta("Eva Quinta", clases[0])];
    await db.query("select poner_plan($1, null, null)", [ana]);
    expect(await uno("select cancelar_clase($1, 'Feriado')", [clases[0]])).toBe(1);
    expect([await paraRecuperar(ana), await paraRecuperar(eva)]).toEqual([1, 0]);
    await db.query("select reabrir($1, null)", [clases[0]]);
    expect(await paraRecuperar(ana)).toBe(0);
  });

  test("cerrar varios días dice antes cuántas son, y sin recuperar no promete nada", async () => {
    await db.query("select poner_fija($1, 1, $2)", [horario, carla]);
    const dia = (n: number) => uno("select dia_de(inicio)::text from clases where id = $1", [clases[n]]);
    const [desde, hasta] = [await dia(0), await dia(1)];
    const antes = await uno("select contar_cierre($1, $2)", [desde, hasta]);
    expect(antes.clases).toBeGreaterThanOrEqual(2);
    await db.query("savepoint x");
    expect(await uno("select cancelar_dias($1, $2, 'Vacaciones', true)", [desde, hasta])).toEqual({ clases: antes.clases, dadas: antes.recuperan });
    expect(await paraRecuperar(carla)).toBe(2);
    await db.query("rollback to x");

    expect(await uno("select cancelar_dias($1, $2, 'Vacaciones', false)", [desde, hasta])).toEqual({ clases: antes.clases, dadas: 0 });
    expect(await paraRecuperar(carla)).toBe(0);
    await soy("u-qui");
    const p = await uno("select alumna_panel()");
    expect(p.clases.filter((c: any) => c.cancelada).every((c: any) => c.pierde)).toBe(true);
    const aviso = (await uno("select mis_avisos()")).find((a: any) => a.tipo === "cancelada");
    expect(textoAviso(aviso, true).texto).toContain("no se recuperan");

    await falla("select cancelar_dias($1, $2, 'Vacaciones', false)", [desde, hasta], /dueña/);
    await falla("select contar_cierre($1, $2)", [desde, hasta], /dueña/);
    await soy(duena);
    await falla("select cancelar_dias($1, $2, 'Vacaciones', false)", [desde, hasta], /no quedan clases/);
    await falla("select cancelar_dias($1, $2, 'Vacaciones', false)", [hasta, desde], /Revisá las fechas/);
    await falla("select cancelar_dias(hoy(), hoy() + 200, 'Vacaciones', false)", [], /8 semanas/);
    // Al reabrir, la clase vuelve a ser como cualquiera.
    await db.query("select reabrir($1, null)", [clases[0]]);
    expect(await uno("select sin_recuperar from clases where id = $1", [clases[0]])).toBe(false);
  });

  test("dar de baja el horario se lleva las clases dadas por los días cubiertos", async () => {
    await suelta("Ana Quinta", clases[1], 1);
    await suelta("Eva Quinta", clases[1], 2);
    await db.query("select dar_fija($1, 1, $2)", [horario, carla]);
    expect(await paraRecuperar(carla)).toBe(1);
    await db.query("select terminar_horario($1)", [horario]);
    expect(await paraRecuperar(carla)).toBe(0);
  });

  test("si no se pueden sacar camas por una suelta, dice de quién y qué día", async () => {
    await suelta("Ana Quinta", clases[1], 2);
    await falla("select cambiar_horario($1, 7, '05:15', $2, 1)", [horario, belen], /La cama 2 la usa Ana Quinta el \d\d\/\d\d/);
  });

  test("un monto o un precio que cambió en otra pantalla no se pisa", async () => {
    const p = await plan("Q8", 78000, 8);
    await db.query("select poner_plan($1, $2, 78000)", [carla, p]);
    expect(await uno("select sin_cambios('cuota', $1, '78000')", [await cuota(carla)])).toBe(true);
    await falla("select sin_cambios('cuota', $1, '70000')", [await cuota(carla)], /otra pantalla/);
    expect(await uno("select sin_cambios('precio', $1, '78000')", [p])).toBe(true);
    await falla("select sin_cambios('precio', $1, '70000')", [p], /otra pantalla/);
  });

  test("cuando el pago está completo le llega el aviso, sin montos, y si se anula se va", async () => {
    await db.query("select poner_plan($1, $2, 78000)", [carla, await plan("Q8", 78000, 8)]);
    const q = await cuota(carla);
    const suyos = async () => {
      await soy("u-qui");
      const a = (await uno("select mis_avisos()")).filter((x: any) => x.tipo === "pago");
      await soy(duena);
      return a;
    };
    await db.query("select cargar_pago($1, 30000, hoy(), 'efectivo')", [q]);
    expect(await suyos()).toEqual([]);
    await db.query("select cargar_pago($1, 48000, hoy(), 'efectivo')", [q]);
    const [aviso] = await suyos();
    expect(textoAviso(aviso, true).texto).toMatch(/^Tu cuota de \w+ está paga\.$/);
    await db.query("select anular_pago((select id from pagos where cuota_id = $1 and monto = 48000), 'Error')", [q]);
    expect(await suyos()).toEqual([]);
    // Si el estudio no muestra las cuotas, tampoco avisa.
    await db.query("select guardar_plan_alumna(false, null)");
    await db.query("select cargar_pago($1, 48000, hoy(), 'efectivo')", [q]);
    expect(await suyos()).toEqual([]);
  });

  test("ella ve su turno fijo, si debe y las clases que canceló el estudio", async () => {
    await db.query("select poner_fija($1, 1, $2)", [horario, carla]);
    await soy("u-qui");
    let p = await uno("select alumna_panel()");
    expect(p.fijos).toEqual([{ dia: 7, hora: "05:15", profe: "Belén", semanas: null }]);
    expect(p.debeVencida).toBe(false);
    await soy(duena);
    await db.query("select poner_plan($1, $2, 78000)", [carla, await plan("Q8", 78000, 8)]);
    await db.query("update cuotas set vence = hoy() - 1 where alumna_id = $1", [carla]);
    await soy("u-qui");
    p = await uno("select alumna_panel()");
    expect(p.debeVencida).toBe(true);
    await soy(duena);
    await db.query("select guardar_plan_alumna(false, null)");
    await soy("u-qui");
    expect((await uno("select alumna_panel()")).debeVencida).toBe(false);
  });
});

test("«Arranca» tiene en cuenta su pausa y lo que ya reservó", () => {
  const h = { hora: "09:00", vienen: [{ fecha: "2026-12-28", llena: false }, { fecha: "2027-01-04", llena: true }, { fecha: "2027-01-11", llena: false }] } as Horario;
  expect(arranque(h, null)).toEqual({ arranca: "2026-12-28", llenas: ["2027-01-04"] });
  const a = { pausa: { desde: "2026-12-24", vuelve: "2027-01-02", empezo: false }, reservas: [] as Alumna["reservas"] } as Alumna;
  expect(arranque(h, null, a)).toEqual({ arranca: "2027-01-11", llenas: ["2027-01-04"] });
  expect(arranque(h, null, { ...a, reservas: [{ fecha: "2027-01-04", hora: "09:00", con: "plan" }] })).toEqual({ arranca: "2027-01-04", llenas: [] });
});

test("si debe dos cuotas, el recordatorio va en un solo mensaje", () => {
  const q = { nombre: "Ana P.", mes: "2026-12-01", suelta: false, plan: "Q", monto: 50000, pagado: 0, vence: "2026-12-10", vencida: true } as Cuota;
  const texto = (cs: Cuota[], alias: string | null) => decodeURIComponent(enlaceRecordatorio("+5491122334455", cs, alias)).replace(/\s/g, " ");
  expect(texto([q], null)).toContain("está pendiente la cuota de diciembre: $ 50.000. Venció el 10 de diciembre.");
  expect(texto([q, { ...q, mes: "2026-11-01", pagado: 10000 }], "mi.alias")).toContain("la cuota de diciembre, $ 50.000; la cuota de noviembre, $ 40.000. En total, $ 90.000. Podés transferir a mi.alias.");
});

test.describe("en pantalla", () => {
  const NOMBRE = "Zoe Quinta", MAIL = "zoe@prueba.test";
  async function ingresar(page: Page) {
    await page.goto("/ingresar");
    await page.getByLabel("Mail").fill("duena@aljibe.test");
    await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
    await page.getByRole("button", { name: "Ingresar" }).click();
    await page.waitForURL(/panel\/hoy/);
  }
  const revisar = async (page: Page, donde: string) =>
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0].html}`), donde).toEqual([]);
  test.afterEach(async () => {
    const a = await uno("select id from alumnas where nombre = $1", [NOMBRE]);
    await db.query("delete from pagos where cuota_id in (select id from cuotas where alumna_id = $1)", [a]);
    await db.query("delete from cuotas where alumna_id = $1", [a]);
    await db.query("delete from alumnas where id = $1", [a]);
    await db.query(`delete from auth."user" where email = $1`, [MAIL]);
  });

  test("alta de corrido: plan, turno, pago e invitación, y ella avisa que pagó", async ({ page, browser }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ingresar(page);
    await page.goto("/panel/alumnas");
    await page.getByRole("button", { name: "Agregar alumna" }).click();
    const alta = page.getByRole("dialog", { name: "Agregar alumna" });
    await alta.getByLabel("Nombre").fill(NOMBRE);
    await alta.getByRole("button", { name: "Guardar alumna" }).click();
    const pasos = alta.getByRole("list", { name: "Lo que falta" });
    await expect(pasos.locator("[aria-current]")).toContainText("Elegí su plan");
    await revisar(page, "alta");
    await pasos.getByRole("button", { name: "Elegir plan" }).click();
    const planes = alta.getByRole("combobox", { name: "Plan" });
    await planes.selectOption(await planes.locator("option", { hasText: /por semana/ }).first().getAttribute("value"));
    await alta.getByRole("button", { name: "Guardar plan" }).click();
    await expect(pasos.locator("[aria-current]")).toContainText("Dale su turno fijo");
    await pasos.getByRole("link", { name: "Ir a Cuotas" }).click();
    // Llega con su cuota abierta, y después vuelve a la ficha.
    const cobro = page.getByRole("dialog", { name: NOMBRE });
    await expect(cobro.getByRole("button", { name: "Cargar pago" })).toBeVisible();
    await cobro.getByRole("button", { name: "Cerrar" }).click();
    await page.getByRole("link", { name: `Volver a la ficha de ${NOMBRE}` }).click();
    const ficha = page.getByRole("dialog", { name: NOMBRE });
    await ficha.getByRole("button", { name: "Crear invitación" }).click();
    await ficha.getByRole("button", { name: "Crear invitación" }).click();
    const enlace = await ficha.getByLabel(`Invitación de ${NOMBRE}`).inputValue();

    const ella = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await ella.goto(enlace);
    await ella.getByLabel("Tu mail").fill(MAIL);
    await ella.getByLabel(/^Contraseña/).fill("una-clave-larga");
    await ella.getByRole("button", { name: "Crear mi cuenta" }).click();
    await ella.waitForURL(/\/mi$/);
    await db.query("update cuotas set vence = hoy() - 1 where alumna_id = (select id from alumnas where nombre = $1)", [NOMBRE]);
    await ella.reload();
    await expect(ella.getByText("Tenés una cuota vencida", { exact: false })).toBeVisible();
    await ella.getByRole("link", { name: "Ver cuánto debo y cómo pagar" }).click();
    await expect(ella.getByRole("link", { name: "Avisar que ya pagué" })).toHaveAttribute("href", /wa\.me\/549\d+\?text=.*Ya%20pagu/);
    await revisar(ella, "mi plan");
    await ella.goto("/mi/perfil");
    await ella.getByText("Pedir una pausa").click();
    const manana = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    await ella.getByLabel("¿Desde cuándo no venís?").fill(manana(3));
    await ella.getByLabel("¿Qué día volvés?").fill(manana(10));
    await expect(ella.getByRole("link", { name: "Pedirla por WhatsApp" })).toHaveAttribute("href", /pausa/);
    await revisar(ella, "perfil");
  });

  test("Hoy avisa qué cuotas faltan, y Cuotas deja recordarles a todas", async ({ page }) => {
    await ingresar(page);
    await page.goto("/panel/cuotas");
    await page.getByRole("button", { name: "Recordarles a todas" }).click();
    const lista = page.getByRole("dialog", { name: "Recordarles a todas" });
    expect(await lista.locator("li").count()).toBeGreaterThan(1);
    await expect(lista.getByRole("link", { name: /^Recordarle/ }).first()).toHaveAttribute("href", /wa\.me/);
    await revisar(page, "recordarles a todas");
    await page.goto("/panel/turnos");
    await expect(page.getByRole("button", { name: "Copiar la lista" })).toBeVisible();
    await page.goto("/panel/semana?semana=1");
    await expect(page.getByRole("button", { name: "Copiar los lugares libres de la semana" })).toBeVisible();
    await page.getByRole("button", { name: "Cancelar un día" }).click();
    const panel = page.getByRole("dialog");
    await panel.getByText("Cerrar varios días seguidos").click();
    const dia = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    await panel.getByLabel("Desde").fill(dia(7));
    await panel.getByLabel("Hasta").fill(dia(13));
    await expect(panel.getByText(/Se cancelan \d+ clases\. Si se recuperan/)).toBeVisible();
    await revisar(page, "cerrar varios días");
  });
});
