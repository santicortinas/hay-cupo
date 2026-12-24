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
    await db.query("select asegurar_clases()");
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

  test("pedir la baja avisa una vez a la dueña, no cambia nada, y se puede arrepentir", async () => {
    await db.query("delete from avisos");
    const fijas = () => uno("select count(*)::int from fijas where alumna_id = $1", [carla]);
    await soy("u-carla");
    await db.query("select alumna_baja(true)");
    await db.query("select alumna_baja(true)");
    expect((await uno("select alumna_panel()")).baja).toBe(await uno("select hoy()::text"));
    expect(await celulares()).toEqual(["duena baja"]);
    expect(await tipos(ids.duena)).toEqual(["baja 1"]);
    expect(await tipos(ids.belen)).toEqual([]);
    expect(await fijas()).toBe(1);
    await soy("u-carla");
    await db.query("select alumna_baja(false)");
    expect((await uno("select alumna_panel()")).baja).toBeNull();
    expect(await tipos(ids.duena)).toEqual([]);
    // La dueña de otro estudio no lo puede descartar, y al confirmarla se va el pedido.
    await soy("u-carla");
    await db.query("select alumna_baja(true)");
    await soy(ids["duena-zaguan"]);
    await db.query("savepoint s");
    await expect(db.query("select descartar_baja($1)", [carla])).rejects.toThrow(/ya no está/);
    await db.query("rollback to s");
    await soy(ids.duena);
    await db.query("select borrar_alumna($1)", [carla]);
    expect(await uno("select count(*)::int from bajas")).toBe(0);
    expect(await fijas()).toBe(0);
  });

  test("el resumen sale una vez por día, cuenta solo lo de su estudio y reemplaza al anterior", async () => {
    const e = await uno("select mi_estudio()");
    const resumen = async (quien: string) => {
      await soy(quien);
      const r = ((await uno("select mis_avisos()")) as { tipo: string; cosas: { datos: any }[] }[]).filter((a) => a.tipo === "resumen");
      return r.map((a) => a.cosas[0].datos);
    };
    await soy("u-carla");
    await db.query("select alumna_baja(true)");
    await soy(ids["duena-zaguan"]);
    await db.query("update cuotas set vence = hoy() + 5 where estudio_id = $1", [e]);
    await db.query("update cuotas set vence = hoy() - 1 where id in (select q.id from cuotas q where q.estudio_id = $1 and pagado(q.id) < q.monto and q.monto > 0 order by q.alumna_id, q.id limit 1)", [e]);
    await db.query("delete from recuperaciones where estudio_id = $1 and usada_en is null", [e]);
    await db.query("insert into recuperaciones (estudio_id, alumna_id, vence) values ($1, $2, hoy() + 2), ($1, $2, hoy() + 60)", [e, carla]);
    // Mañana, una sola clase de 4 camas con 1 ocupada.
    await db.query("update clases set cancelada = 'Feriado' where estudio_id = $1 and dia_de(inicio) = hoy() + 1", [e]);
    const manana = await uno(`insert into clases (estudio_id, horario_id, inicio, profe_id, cupo) select estudio_id, id,
      (hoy() + 1 + time '23:45') at time zone 'America/Argentina/Buenos_Aires', profe_id, 4 from horarios where id = $1 returning id`, [horario]);
    await db.query("insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) values ($1, $2, $3, 1, 'fija')", [e, manana, carla]);
    const mandar = async () => (await db.query("select endpoint, datos from resumenes_pendientes()")).rows;
    const [r, ...mas] = await mandar();
    expect(mas).toEqual([]);
    expect(r.endpoint).toBe("https://fcm.googleapis.com/duena");
    expect(r.datos).toMatchObject({ vencidas: 1, recuperan: 1, libres: 3, bajas: 1 });
    // Carla tiene turno fijo y no tiene plan.
    expect(r.datos.sinPlan).toBeGreaterThanOrEqual(1);
    expect(await mandar()).toEqual([]);
    expect(await resumen(ids.duena)).toEqual([r.datos]);
    expect((await resumen(ids["duena-zaguan"]))[0]?.bajas ?? 0).toBe(0);
    expect(await resumen(ids.belen)).toEqual([]);
    await db.query("update avisos set creado = creado - interval '1 day' where tipo = 'resumen'");
    expect(await mandar()).toHaveLength(1);
    expect(await resumen(ids.duena)).toHaveLength(1);
    expect(textoAviso({ tipo: "resumen", cosas: [{ datos: { vencidas: 1, recuperan: 2, libres: 0, sinPlan: 0, bajas: 0 } } as any] }, false).texto)
      .toBe("1 alumna tiene la cuota vencida. 2 clases para recuperar vencen esta semana.");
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

test("la alumna pide la baja desde su app y la dueña la confirma en la ficha", async ({ page, browser, request }) => {
  const fotos = async (p: Page, n: string) => { if (process.env.FOTOS) await p.screenshot({ path: `${process.env.FOTOS}/${n}.png`, fullPage: true }); };
  await page.setViewportSize({ width: 390, height: 844 });
  await db.query('delete from auth."rateLimit"');
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill("duena@aljibe.test");
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/panel\/hoy/);
  const abrir = async () => {
    await page.goto("/panel/alumnas");
    await page.getByLabel(/Buscar/).first().fill("Olivia X.");
    await page.getByRole("button", { name: /^Olivia X\./ }).click();
    return page.getByRole("dialog", { name: "Olivia X." });
  };
  let ficha = await abrir();
  await ficha.getByRole("button", { name: "Darle acceso" }).click();
  await ficha.getByRole("button", { name: /Crear/ }).first().click();
  const enlace = await ficha.getByLabel(/^Invitación/).inputValue();
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ella = await contexto.newPage();
  await ella.goto(enlace);
  await ella.getByLabel("Mail").fill("olivia@prueba.test");
  await ella.getByLabel(/ontraseña/).first().fill("clave-de-olivia");
  await ella.getByRole("button", { name: "Crear mi cuenta" }).click();
  const pedir = async () => {
    await expect(ella.getByRole("link", { name: "Mi perfil" })).toBeVisible();
    await ella.goto("/mi/perfil");
    await ella.locator("summary", { hasText: "Quiero dejar el estudio" }).click();
    await fotos(ella, "pedir");
    await ella.getByRole("button", { name: "Sí, pedir la baja" }).click();
    await expect(ella.getByText("Listo, le avisamos a tu estudio.")).toBeVisible();
    await ella.goto("/mi");
    await expect(ella.getByText(/Pediste dejar el estudio el/)).toBeVisible();
  };
  await pedir();
  // Los colores de la barra del mes, explicados.
  await expect(ella.locator(".colores li").first()).toBeVisible();
  await fotos(ella, "pedida");
  await ella.getByRole("button", { name: "Al final me quedo" }).click();
  await expect(ella.getByText(/Pediste dejar el estudio el/)).toHaveCount(0);
  await pedir();

  const r = await request.get("/api/recordatorios", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(r.status()).toBe(200);
  await page.goto("/panel/avisos");
  await expect(page.getByText("Olivia X. lo pidió desde su app.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "1 alumna pidió la baja" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await fotos(page, "resumen");
  ficha = await abrir();
  await expect(ficha.getByText(/Pidió dejar el estudio el/)).toBeVisible();
  await page.waitForTimeout(400);
  if (process.env.FOTOS) await page.screenshot({ path: `${process.env.FOTOS}/baja.png` });
  await ficha.locator("summary", { hasText: "Confirmar la baja" }).click();
  await ficha.getByRole("button", { name: "Sí, darla de baja" }).click();
  await expect(page.getByText("Alumna borrada.").filter({ visible: true }).first()).toBeVisible();
  await expect.poll(() => uno("select activa from alumnas where nombre = 'Olivia X.' limit 1")).toBe(false);
  await contexto.close();
});
