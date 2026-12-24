import { createHash } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";
import { irDe } from "../lib/formato";

// Lo que encontró la auditoría intensiva, la cuarta.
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
  test.beforeEach(async () => {
    await db.query("begin");
    duena = await uno(`select id from auth."user" where email = 'duena@aljibe.test'`);
    await soy(duena);
    await db.query("select exigir_pago(true)");
    belen = await uno(`select m.id from miembros m join auth."user" u on u.id = m.usuario_id where u.email = 'belen@aljibe.test'`);
    carla = await uno("select guardar_alumna(null, 'Carla Auditoría', null)");
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-aud', 'Carla', 'aud@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [carla, huella("a")]);
    await db.query("select aceptar_invitacion($1, 'u-aud')", [huella("a")]);
    await db.query("select asegurar_clases()");
    horario = await uno("select crear_horario(7, '05:15', $1, 1)", [belen]);
    clases = (await db.query("select id from clases where horario_id = $1 and inicio > now() + interval '1 day' order by inicio", [horario])).rows.map((r) => r.id);
  });
  test.afterEach(() => db.query("rollback"));

  test("la cama de una fija que se fue se puede dar aunque haya un feriado cancelado", async () => {
    await db.query("select poner_fija($1, 1, $2)", [horario, carla]);
    await db.query("select cancelar_clase($1, 'Feriado')", [clases[1]]);
    await db.query("select sacar_fija($1, $2)", [horario, carla]);
    const otra = await uno("select guardar_alumna(null, 'Otra Fija', null)");
    await db.query("select poner_fija($1, 1, $2)", [horario, otra]);
    await db.query("select reabrir_clase($1)", [clases[1]]);
    expect(await uno("select alumna_id from lugares where clase_id = $1 and falta_avisada is null", [clases[1]])).toBe(otra);
  });

  test("al reabrir con menos camas, nadie queda en una cama que no existe", async () => {
    await db.query("select cambiar_horario($1, 7, '05:15', $2, 3)", [horario, belen]);
    await db.query("select poner_plan($1, guardar_plan(null, 'Cuatro prueba', null, null, 40000, 4), 0)", [carla]);
    await db.query("select reservar_plan($1, c, 3) from clases c where id = $2", [carla, clases[0]]);
    await db.query("select cancelar_clase($1, 'Feriado')", [clases[0]]);
    await db.query("select cambiar_horario($1, 7, '05:15', $2, 2)", [horario, belen]);
    await db.query("select reabrir_clase($1)", [clases[0]]);
    expect(await uno("select max(cama) from lugares where clase_id = $1 and falta_avisada is null", [clases[0]])).toBeLessThanOrEqual(2);
  });

  test("al pasar a un plan más caro se suma la diferencia, y hasta pagarla no reserva más", async () => {
    const chico = await uno("select guardar_plan(null, 'Cuatro prueba', null, null, 40000, 4)");
    const libre = await uno("select guardar_plan(null, 'Libre prueba', null, null, 110000, 999)");
    await db.query("select poner_plan($1, $2, 40000)", [carla, chico]);
    const q = await uno("select id from cuotas where alumna_id = $1", [carla]);
    await db.query("select cargar_pago($1, 40000, hoy(), 'efectivo')", [q]);
    expect(await uno("select sin_pagar($1, null, hoy())", [carla])).toBeNull();

    const r = await uno("select plan_puesto($1, $2, null)", [carla, libre]);
    expect(r).toMatchObject({ exige: true, cuotas: [{ antes: 40000, monto: 110000, debe: 70000 }] });
    expect(await uno("select sin_pagar($1, null, hoy())", [carla])).not.toBeNull();
    expect((await db.query("select antes, despues, motivo from cambios_cuota where cuota_id = $1", [q])).rows).toEqual([{ antes: 40000, despues: 110000, motivo: "Cambió de plan" }]);
    // Si ya estaba paga, la diferencia no nace vencida: no le frena las recuperaciones.
    expect(await uno("select vence >= hoy() from cuotas where id = $1", [q])).toBe(true);
    await db.query("select cargar_pago($1, 70000, hoy(), 'efectivo')", [q]);
    expect(await uno("select sin_pagar($1, null, hoy())", [carla])).toBeNull();

    // A uno más barato no baja sola, y guardar el mismo plan no toca nada.
    for (const plan of [libre, chico]) await db.query("select plan_puesto($1, $2, null)", [carla, plan]);
    expect(await uno("select monto from cuotas where id = $1", [q])).toBe(110000);
    // Ni se vuelve a sumar al ir y venir.
    await db.query("select plan_puesto($1, $2, null)", [carla, libre]);
    expect(await uno("select monto from cuotas where id = $1", [q])).toBe(110000);
  });

  test("cambiar el horario avisa a la fija y a quien pierde su clase, y dice a quién escribirle", async () => {
    await db.query("select cambiar_horario($1, 7, '05:15', $2, 2)", [horario, belen]);
    await db.query("select poner_fija($1, 1, $2)", [horario, carla]);
    const suelta = await uno("select guardar_alumna(null, 'Suelta Auditoría', null)");
    await db.query("select poner_plan($1, guardar_plan(null, 'Cuatro prueba', null, null, 40000, 4), 0)", [suelta]);
    await db.query("select reservar_plan($1, c, null) from clases c where id = $2", [suelta, clases[0]]);
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-sue', 'Suelta', 'sue@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [suelta, huella("s")]);
    await db.query("select aceptar_invitacion($1, 'u-sue')", [huella("s")]);
    expect(await uno("select horario_cambiado($1, 7, '05:45', $2, 2)", [horario, belen])).toEqual({ fijas: ["Carla Auditoría"], sueltas: ["Suelta Auditoría"] });
    await soy("u-aud");
    expect((await uno("select mis_avisos()")).map((a: any) => a.tipo)).toEqual(["horario_cambio"]);
    await soy("u-sue");
    expect((await uno("select mis_avisos()")).map((a: any) => a.tipo)).toEqual(["horario_soltada"]);
    await soy(duena);
    // Cambiar solo las camas no molesta a nadie.
    expect(await uno("select horario_cambiado($1, 7, '05:45', $2, 3)", [horario, belen])).toEqual({ fijas: [], sueltas: [] });
  });

  test("lo que cambió en otra pantalla no se pisa", async () => {
    const plan = await uno("select guardar_plan(null, 'Cuatro prueba', null, null, 40000, 4)");
    const casos: [string, string | null, string, string][] = [
      ["alumna", carla, "Carla Auditoría|", "Carla|"],
      ["plan_alumna", carla, "", plan],
      ["vuelta", carla, "", "2020-01-01"],
      ["sueltas", carla, "0", "1"],
      ["baja", carla, "", "2020-01-01"],
      ["horario", horario, `7|05:15|${belen}|1`, `6|05:15|${belen}|1`],
      ["profe", clases[0], belen, carla],
    ];
    for (const [que, id, bien, vieja] of casos) {
      expect(await uno("select sin_cambios($1, $2, $3)", [que, id, bien]), que).toBe(true);
      await falla("select sin_cambios($1, $2, $3)", [que, id, vieja], que === "sueltas" ? /Fijate si ya está antes de venderla/ : /cambió en otra pantalla/);
    }
  });

  test("un pedido de baja resuelto saca su aviso, y no se cancela con el motivo reservado", async () => {
    await soy("u-aud");
    await db.query("select alumna_baja(true)");
    await soy(duena);
    const avisos = () => uno("select count(*)::int from avisos where tipo = 'baja' and sobre = $1", [carla]);
    expect(await avisos()).toBeGreaterThan(0);
    await db.query("select descartar_baja($1)", [carla]);
    expect(await avisos()).toBe(0);
    await falla("select cancelar_clase($1, 'Horario dado de baja')", [clases[0]], /otro motivo/);
  });

  test("al cambiar la contraseña dejan de servir los enlaces pedidos", async () => {
    await db.query(`insert into auth."verification" (id, identifier, value, "expiresAt") values ('v-aud', 'reset-password:x', $1, now() + interval '1 hour')`, [duena]);
    await db.query(`update auth."account" set password = 'otra' where "userId" = $1`, [duena]);
    expect(await uno(`select count(*)::int from auth."verification" where id = 'v-aud'`)).toBe(0);
  });
});

test("cada aviso lleva a su semana", () => {
  const aviso = (fecha: string) => ({ tipo: "cancelada" as const, cosas: [{ fecha, hora: "10:00", dia: null, nuevoDia: null, nuevaHora: null, alumna: null }] });
  // El 21/12/2026 es lunes.
  expect(irDe(aviso("2026-12-27"), false, "2026-12-21").ir).toBe("/panel/semana");
  expect(irDe(aviso("2026-12-28"), false, "2026-12-27").ir).toBe("/panel/semana?semana=1");
  expect(irDe(aviso("2026-12-20"), false, "2026-12-21").ir).toBe("/panel/semana?semana=-1");
  expect(irDe(aviso("2026-12-20"), true, "2026-12-21").ir).toBe("/mi/reservar");
});

test.describe("en pantalla", () => {
  test.beforeEach(() => db.query('delete from auth."rateLimit"'));
  const MAIL = "auditoria@prueba.test";
  let id = "";
  const comoDuena = async (sql: string, datos: unknown[]) => {
    await db.query("begin");
    await soy(await uno(`select id from auth."user" where email = 'duena@aljibe.test'`));
    const r = await uno(sql, datos);
    await db.query("commit");
    return r;
  };
  async function ingresar(page: Page) {
    await page.goto("/ingresar");
    await page.getByLabel("Mail").fill("duena@aljibe.test");
    await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
    await page.getByRole("button", { name: "Ingresar" }).click();
    await page.waitForURL(/panel\/hoy/);
  }
  const ficha = async (page: Page) => {
    await page.goto("/panel/alumnas");
    await page.getByLabel("Buscar por nombre").fill("Zulema");
    await page.getByRole("button", { name: /^Zulema/ }).click();
    return page.getByRole("dialog", { name: /Zulema/ });
  };
  async function conCuenta(browser: Browser) {
    const clave = `auditoria-${Date.now()}`;
    await comoDuena("select dar_acceso($1, $2)", [id, huella(clave)]);
    const ella = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await ella.goto(`/mi/entrar#${clave}`);
    await ella.getByLabel("Tu mail").fill(MAIL);
    await ella.getByLabel(/^Contraseña/).fill("una-clave-larga");
    await ella.getByRole("button", { name: "Crear mi cuenta" }).click();
    await ella.waitForURL(/\/mi$/);
    return ella;
  }
  test.beforeEach(async () => {
    id = await comoDuena("select guardar_alumna(null, 'Zulema Prueba', null)", []);
  });
  test.afterEach(async () => {
    await db.query("delete from alumnas where id = $1", [id]).catch(() => comoDuena("select borrar_alumna($1)", [id]).catch(() => {}));
    await db.query(`delete from auth."user" where email = $1`, [MAIL]);
  });

  test("la baja que ya retiró no la borra ni le saca la cuenta", async ({ page, browser }) => {
    const ella = await conCuenta(browser);
    await ella.goto("/mi/perfil");
    await ella.getByText("Quiero dejar el estudio").click();
    await ella.getByRole("button", { name: "Sí, pedir la baja" }).click();
    await expect(ella.getByRole("button", { name: "Al final me quedo" })).toBeVisible();
    await ingresar(page);
    await page.goto("/panel/alumnas?ver=baja");
    await expect(page.getByRole("button", { name: /^Piden la baja/ })).toHaveAttribute("aria-pressed", "true");
    const vieja = await ficha(page);
    await vieja.getByText("Confirmar la baja").click();
    await ella.getByRole("button", { name: "Al final me quedo" }).click();
    await expect(ella.getByText("Quiero dejar el estudio")).toBeVisible();
    await vieja.getByRole("button", { name: "Sí, darla de baja" }).click();
    await expect(vieja.getByText(/cambió en otra pantalla/)).toBeVisible();
    expect(await uno("select activa from alumnas where id = $1", [id])).toBe(true);
    expect(await uno(`select count(*)::int from auth."user" where email = $1`, [MAIL])).toBe(1);
    await ella.context().close();
  });

  test("una ficha vieja no pisa el teléfono, y al volver el foco queda en el botón", async ({ page }) => {
    await ingresar(page);
    const f = await ficha(page);
    await f.getByRole("button", { name: "Editar datos" }).click();
    await comoDuena("select guardar_alumna($1, 'Zulema Prueba', '+5491155550001')", [id]);
    await f.getByLabel("Nombre").fill("Zulema Otra");
    await f.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(f.getByText(/cambió en otra pantalla/)).toBeVisible();
    expect(await uno("select telefono from contactos where alumna_id = $1", [id])).toBe("+5491155550001");
    await expect(f.getByRole("button", { name: "Editar datos" })).toBeFocused();
    // Ahora sí, y aunque cambie de letra la ficha sigue abierta.
    await f.getByRole("button", { name: "Editar datos" }).click();
    await expect(f.getByLabel("Teléfono")).toHaveValue("+5491155550001");
    await f.getByLabel("Nombre").fill("Yolanda Zulema");
    await f.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByRole("dialog", { name: "Yolanda Zulema" })).toBeVisible();
  });

  test("avisar una falta no deja abierta la confirmación de la clase siguiente", async ({ browser }) => {
    const horario = await uno(`select h.id from horarios h join estudios e on e.id = h.estudio_id where e.slug = 'estudio-aljibe' and h.activo
      and not exists (select from fijas f where f.horario_id = h.id and f.cama = h.cupo) limit 1`);
    const libre = horario ? { horario, cama: await uno("select cupo from horarios where id = $1", [horario]) } : null;
    test.skip(!libre, "no hay camas fijas libres");
    await comoDuena("select poner_fija($1, $2, $3)", [libre!.horario, libre!.cama, id]);
    const ella = await conCuenta(browser);
    const mes = ella.getByRole("region", { name: "Tu próxima clase" });
    await mes.getByText(/^No puedo ir/).click();
    await mes.getByRole("button", { name: "Sí, avisar que no voy" }).click();
    await expect(ella.getByText(/Listo, avisaste que no vas/)).toBeVisible();
    await expect(mes.getByRole("button", { name: "Sí, avisar que no voy" })).toBeHidden();
    await expect(mes.getByText(/^No puedo ir/)).toBeVisible();
    await ella.context().close();
  });

  test("cambiar de plan suma la diferencia y lo dice", async ({ page }) => {
    const [chico, grande] = [await comoDuena("select guardar_plan(null, 'Chico auditoría', null, null, 40000, 4)", []), await comoDuena("select guardar_plan(null, 'Grande auditoría', null, null, 60000, 8)", [])];
    try {
      await comoDuena("select poner_plan($1, $2, 40000)", [id, chico]);
      await ingresar(page);
      const f = await ficha(page);
      await f.getByRole("button", { name: "Cambiar plan" }).click();
      await f.getByRole("combobox", { name: "Plan" }).selectOption(grande);
      await f.getByRole("button", { name: "Guardar plan" }).click();
      await expect(f.getByText(/Sumamos la diferencia a la cuota de .*: ahora debe \$\s60\.000/)).toBeVisible();
    } finally {
      await db.query("delete from planes_alumna where alumna_id = $1", [id]);
      await db.query("delete from cuotas where alumna_id = $1", [id]);
      await db.query("delete from planes where id = any($1)", [[chico, grande]]);
    }
  });
});
