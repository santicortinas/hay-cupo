import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { textoAviso } from "../lib/formato";

const huella = (clave: string) => createHash("sha256").update(clave).digest();
let db: Client;
const ids: Record<string, string> = {};
const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
  for (const { id, email } of (await db.query(`select id, email from auth."user"`)).rows) ids[email.split("@")[0] + (email.includes("zaguan") ? "-zaguan" : "")] = id;
});
test.afterAll(() => db.end());

test.describe("a quién le llega cada aviso", () => {
  const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
  const tipos = async (quien: string) => {
    await soy(quien);
    const lista = (await uno("select mis_avisos()")) as { tipo: string; cosas: unknown[] }[];
    await soy(ids.duena);
    return lista.map((a) => `${a.tipo} ${a.cosas.length}`).sort();
  };
  const celulares = async () => (await db.query("select endpoint, tipo from avisos_sin_mandar()")).rows.map((r) => `${r.endpoint.split("/").pop()} ${r.tipo}`).sort();
  let horario: string;
  let clases: string[];
  let belen: string;
  let romina: string;
  let carla: string;

  // Un horario nuevo de Belén, con Carla fija y con cuenta. Todo se deshace al terminar.
  test.beforeEach(async () => {
    await db.query("begin");
    await db.query("delete from avisos");
    await soy(ids.duena);
    [belen, romina] = [await uno("select id from miembros where usuario_id = $1", [ids.belen]), await uno("select id from miembros where usuario_id = $1", [ids.romina])];
    carla = await uno("select guardar_alumna(null, 'Carla Campana', null)");
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-carla', 'Carla', 'carla@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [carla, huella("c")]);
    await db.query("select aceptar_invitacion($1, 'u-carla')", [huella("c")]);
    horario = await uno("select crear_horario(7, '05:15', $1, 4)", [belen]);
    await db.query("select poner_fija($1, 1, $2)", [horario, carla]);
    clases = (await db.query("select id from clases where horario_id = $1 and inicio > now() + interval '1 day' order by inicio", [horario])).rows.map((r) => r.id);
    for (const [u, f] of [["u-carla", "alumna_avisos"], [ids.belen, "panel_avisos"], [ids.romina, "panel_avisos"], [ids.duena, "panel_avisos"]]) {
      await soy(u);
      await db.query(`select ${f}($1, 'p', 'a')`, [`https://fcm.googleapis.com/${{ "u-carla": "carla", [ids.belen]: "belen", [ids.romina]: "romina" }[u] ?? "duena"}`]);
    }
    await soy(ids.duena);
  });
  test.afterEach(() => db.query("rollback"));

  test("una clase cancelada avisa a la profe y a la alumna, una sola vez, y también si se vuelve a abrir", async () => {
    expect(await tipos(ids.belen)).toEqual(["horario_nuevo 1"]);
    await db.query("delete from avisos");
    await db.query("select cancelar_clase($1, 'Motivo reservado')", [clases[0]]);
    expect(await tipos(ids.belen)).toEqual(["cancelada 1"]);
    expect(await tipos("u-carla")).toEqual(["cancelada 1"]);
    expect(await tipos(ids.romina)).toEqual([]);
    expect(await tipos(ids.duena)).toEqual([]);
    expect(await celulares()).toEqual(["belen cancelada", "carla cancelada"]);
    expect(await celulares()).toEqual([]);
    await soy("u-carla");
    expect(JSON.stringify(await uno("select mis_avisos()"))).not.toContain("Motivo reservado");
    await soy(ids.duena);
    await db.query("select reabrir_clase($1)", [clases[0]]);
    expect(await tipos("u-carla")).toContain("reabierta 1");
    expect(await tipos(ids.belen)).toContain("reabierta 1");
  });

  test("pasar una clase, un horario o moverlo avisa a cada profe sin repetir por cada semana", async () => {
    await db.query("delete from avisos");
    await db.query("select cambiar_profe($1, $2)", [clases[0], romina]);
    expect(await tipos(ids.belen)).toEqual(["sacada 1"]);
    expect(await tipos(ids.romina)).toEqual(["asignada 1"]);
    await db.query("rollback; begin; delete from avisos");
    await soy(ids.duena);
    const h = await uno("select id from horarios where profe_id = $1 and activo order by dia, hora limit 1", [belen]);
    const { dia, hora, cupo } = (await db.query("select * from horarios where id = $1", [h])).rows[0];
    const firma = await uno("select oidvectortypes(proargtypes) from pg_proc where proname = 'cambiar_horario'");
    expect(firma).toBe("uuid, integer, time without time zone, uuid, integer");
    await db.query("select cambiar_horario($1, $2, $3, $4, $5)", [h, dia, hora, romina, cupo]);
    expect(await tipos(ids.belen)).toEqual(["horario_sacado 1"]);
    expect(await tipos(ids.romina)).toEqual(["horario_nuevo 1"]);
    await db.query("delete from avisos");
    // En otra transacción sería otro momento; acá alcanza con borrar los de antes.
    await db.query("select cambiar_horario($1, 7, '05:45', $2, $3)", [h, romina, cupo]);
    expect(await tipos(ids.romina)).toEqual(["horario_cambio 1"]);
  });

  test("dar de baja un horario avisa a la profe y a sus fijas con cuenta", async () => {
    await db.query("delete from avisos");
    await db.query("select terminar_horario($1)", [horario]);
    expect(await tipos(ids.belen)).toEqual(["horario_baja 1"]);
    expect(await tipos("u-carla")).toEqual(["horario_baja 1"]);
  });

  test("la profe se entera de las faltas de hoy y la dueña de las tardías; quitar la falta saca el aviso", async () => {
    // Una clase de hoy que todavía no empezó no existe a cualquier hora: se arma una dentro de un minuto.
    const hoy = await uno(`insert into clases (estudio_id, horario_id, inicio, profe_id, cupo) select estudio_id, id, now() + interval '1 minute', profe_id, 4 from horarios where id = $1 returning id`, [horario]);
    const esHoy = await uno("select dia_de(inicio) = hoy() from clases where id = $1", [hoy]);
    test.skip(!esHoy, "Justo a medianoche.");
    const lugar = await uno("insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) select estudio_id, id, $2, 1, 'fija' from clases where id = $1 returning id", [hoy, carla]);
    await db.query("delete from avisos");
    await soy("u-carla");
    await db.query("select alumna_falta($1)", [lugar]);
    expect(await tipos(ids.belen)).toEqual(["falta 1"]);
    expect(await tipos(ids.duena)).toEqual(["falta_tarde 1"]);
    expect(await tipos(ids.romina)).toEqual([]);
    expect(await celulares()).toEqual(["belen falta", "duena falta_tarde"]);
    await db.query("update lugares set falta_avisada = null, a_tiempo = null where id = $1", [lugar]);
    expect(await tipos(ids.belen)).toEqual([]);
    // Con tiempo y para otro día, a nadie: se ve en la clase.
    await db.query("update lugares set falta_avisada = now(), a_tiempo = true where clase_id = $1", [clases[1]]);
    expect([await tipos(ids.belen), await tipos(ids.duena)]).toEqual([[], []]);
  });

  test("cada una ve y marca solo los suyos, y quien deja el estudio no recibe más", async () => {
    await db.query("select cancelar_clase($1, 'Prueba')", [clases[0]]);
    await soy("u-carla");
    await db.query("select avisos_vistos(now())");
    expect(await uno("select avisos_sin_ver()")).toBe(0);
    await soy(ids.belen);
    expect(await uno("select avisos_sin_ver()")).toBeGreaterThan(0);
    await soy(ids["duena-zaguan"]);
    expect(await uno("select mis_avisos()")).toEqual([]);
    expect(await celulares()).toEqual([]);
    await db.query("update miembros set activo = false where id = $1", [belen]);
    expect(await uno("select count(*)::int from suscripciones where miembro_id = $1", [belen])).toBe(0);
    await soy(ids.duena);
    await db.query("select quitar_acceso($1)", [carla]);
    expect(await uno("select count(*)::int from avisos where alumna_id = $1", [carla])).toBe(0);
    await db.query("set local role hc_app");
    await expect(db.query("select * from avisos")).rejects.toThrow(/permission denied/);
  });
});

test("los textos juntan las clases de un mismo cambio", () => {
  const c = (fecha: string) => ({ fecha, hora: "18:00", dia: null, nuevoDia: null, nuevaHora: null, alumna: null });
  expect(textoAviso({ tipo: "cancelada", cosas: [c("2026-12-28")] }, true)).toEqual({ titulo: "Se canceló tu clase", texto: "Lunes 28 de diciembre, 18:00. No la perdés: la podés tomar otro día." });
  expect(textoAviso({ tipo: "cancelada", cosas: ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"].map(c) }, false).texto).toMatch(/^Lunes 28 .+; .+; .+ y 1 más\.$/);
  expect(textoAviso({ tipo: "horario_cambio", cosas: [{ ...c(""), fecha: null, dia: 1, nuevoDia: 2, nuevaHora: "19:00" }] }, false).texto).toBe("Antes: Lunes a las 18:00. Ahora: Martes a las 19:00.");
});

test("la profe ve el número en la campanita, abre sus avisos y quedan vistos", async ({ page, request }) => {
  expect((await request.get("/api/avisos")).status()).toBe(401);
  await db.query('delete from auth."rateLimit"');
  const m = await uno("select id from miembros where usuario_id = $1", [ids.belen]);
  await db.query("delete from avisos where miembro_id = $1", [m]);
  await db.query("insert into avisos (estudio_id, miembro_id, tipo, clase_id) select estudio_id, profe_id, 'cancelada', id from clases where profe_id = $1 and inicio > now() order by inicio limit 1", [m]);
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/ingresar");
    await page.getByLabel("Mail").fill("belen@aljibe.test");
    await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
    await page.getByRole("button", { name: "Ingresar" }).click();
    await page.getByRole("link", { name: "Avisos, 1 sin ver" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Avisos" })).toBeVisible();
    const aviso = page.locator(".lista-avisos li");
    await expect(aviso).toContainText("Se canceló tu clase");
    await expect(aviso).toContainText("Nuevo");
    await expect(page.getByRole("link", { name: "Avisos", exact: true })).toBeVisible();
    const { violations } = await new AxeBuilder({ page: page as Page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    // Que la pantalla se actualice sola no borra la marca.
    await page.evaluate(() => dispatchEvent(new Event("avisos-vistos")));
    await expect(aviso).toContainText("Nuevo");
    await page.reload();
    await expect(aviso).not.toContainText("Nuevo");
  } finally {
    await db.query("delete from avisos where miembro_id = $1", [m]);
  }
});
