import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

const huella = createHash("sha256").update("por-mes").digest();

test.describe("planes por mes y reservas congeladas", () => {
  let db: Client;
  let duena: string;
  let id: string;
  const ella = "ella-por-mes";
  const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
  const falla = async (sql: string, datos: unknown[], mensaje: RegExp) => {
    await db.query("savepoint s");
    await expect(db.query(sql, datos)).rejects.toThrow(mensaje);
    await db.query("rollback to s");
  };
  const soy = (u: string) => db.query("select set_config('app.usuario', $1, true)", [u]);
  /** Una clase a las 5:00 de tal día del mes que viene: así no importa en qué día se corre. Con camas de sobra, porque la app suma sola a las fijas. */
  const clase = (dia: number, cupo = 30, meses = 1) => uno(
    `insert into clases (estudio_id, horario_id, inicio, profe_id, cupo)
     select h.estudio_id, h.id, (date_trunc('month', hoy()::timestamp) + make_interval(months => $3, days => $1 - 1, hours => 5)) at time zone 'America/Argentina/Buenos_Aires', h.profe_id, $2
     from horarios h join estudios e on e.id = h.estudio_id where e.slug = 'estudio-aljibe' order by h.id limit 1 returning id`, [dia, cupo, meses]);
  const usadas = () => uno("select clases_usadas($1, (date_trunc('month', hoy()::timestamp) + interval '1 month')::date)", [id]);
  const lugar = (c: string) => uno("select id from lugares where clase_id = $1 and alumna_id = $2 and falta_avisada is null", [c, id]);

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
    id = await uno("select guardar_alumna(null, 'Ana Mes', null)");
    await db.query("select poner_plan($1, guardar_plan(null, 'Dos al mes', null, null, 20000, 2), null)", [id]);
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ($1, 'Ana', 'ana@prueba.test', false)`, [ella]);
    await db.query("select dar_acceso($1, $2)", [id, huella]);
    await db.query("select aceptar_invitacion($1, $2)", [huella, ella]);
    await soy(ella);
  });
  test.afterEach(() => db.query("rollback"));

  test("una clase reservada para dentro de más de 28 días se ve en su panel", async () => {
    const c = await clase(28);
    await db.query("update clases set inicio = now() + interval '40 days' where id = $1", [c]);
    await db.query("insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) select estudio_id, id, $2, 30, 'plan' from clases where id = $1", [c, id]);
    const l = await lugar(c);
    expect((await uno("select alumna_panel()")).clases.map((x: { lugar: string }) => x.lugar)).toContain(l);
  });

  test("las clases de su lugar fijo cuentan en el plan, y una cancelada con recuperación también", async () => {
    const c = await clase(5);
    await db.query("insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) select estudio_id, id, $2, 30, 'fija' from clases where id = $1", [c, id]);
    expect(await usadas()).toBe(1);
    await soy(duena);
    await db.query("select cancelar_clase($1, 'Feriado')", [c]);
    expect(await usadas()).toBe(1);
    await soy(ella);
    await db.query("select alumna_reservar($1)", [await clase(6)]);
    // Usó primero la recuperación: el plan sigue en 1.
    expect(await usadas()).toBe(1);
  });

  test("al achicar o sacar el plan conserva lo reservado y le avisa a la dueña", async () => {
    await db.query("select alumna_reservar($1)", [await clase(5)]);
    await db.query("select alumna_reservar($1)", [await clase(6)]);
    await soy(duena);
    const chico = await uno("select con_pasadas(to_json(poner_plan($1, guardar_plan(null, 'Una al mes', null, null, 12000, 1), null)::text), $1)", [id]);
    expect(chico.pasadas).toMatchObject([{ nombre: "Ana Mes", tiene: 2, plan: 1 }]);
    const sin = await uno("select con_pasadas(to_json(poner_plan($1, null, null)::text), $1)", [id]);
    expect(sin.pasadas).toMatchObject([{ nombre: "Ana Mes", mes: null, tiene: 2, plan: null }]);
    expect(await uno("select count(*)::int from lugares where alumna_id = $1", [id])).toBe(2);
    // A quien no es la dueña no le dice nada de los planes.
    await soy(ella);
    expect((await uno("select con_pasadas(null, $1)", [id])).pasadas).toEqual([]);
  });

  test("la falta de una clase del plan dice si fue a tiempo", async () => {
    const c = await clase(5);
    await db.query("select alumna_reservar($1)", [c]);
    await soy(duena);
    const l = await lugar(c);
    expect(await uno("select falta_cargada(cargar_falta($1, null, false, false), $1)", [l])).toEqual({ tipo: "plan", aTiempo: true });
  });

  test("un plan es por semana o por mes, nunca las dos", async () => {
    await soy(duena);
    await falla("select guardar_plan(null, 'x', null, 2, 1000, 8)", [], /por semana o cuántas clases por mes/);
    await falla("select guardar_plan(null, 'x', null, null, 1000)", [], /por semana o cuántas clases por mes/);
    await falla("select guardar_plan(null, 'x', null, null, 1000, 61)", [], /de 1 a 60/);
  });

  test("reserva hasta su cantidad; a tiempo la devuelve y tarde cuenta", async () => {
    const [a, b, c] = [await clase(10), await clase(11), await clase(12)];
    await db.query("select alumna_reservar($1)", [a]);
    await falla("select alumna_reservar($1)", [a], /ya está anotada/);
    await db.query("select alumna_reservar($1)", [b]);
    expect(await usadas()).toBe(2);
    await falla("select alumna_reservar($1)", [c], /ya usó las clases de su plan/);
    expect((await uno("select alumna_panel()")).plan).toMatchObject({ clases: 2, proximo: 2 });
    // A tiempo: vuelve al plan y no genera una recuperación.
    expect(await uno("select alumna_falta($1)", [await lugar(a)])).toBe(true);
    expect(await usadas()).toBe(1);
    expect(await uno("select count(*)::int from recuperaciones where alumna_id = $1", [id])).toBe(0);
    await db.query("select alumna_reservar($1)", [c]);
    // Tarde: cuenta como usada.
    await db.query("update clases set inicio = now() + interval '1 hour' where id = $1", [b]);
    expect(await uno("select alumna_falta($1)", [await lugar(b)])).toBe(false);
    expect(await uno("select clases_usadas($1, dia_de(inicio)) from clases where id = $2", [id, b])).toBe(1);
    // Si el estudio cancela, no cuenta.
    await soy(duena);
    await db.query("select cancelar_clase($1, 'Corte de luz')", [c]);
    expect(await usadas()).toBe(0);
    expect(await uno("select count(*)::int from recuperaciones where alumna_id = $1", [id])).toBe(0);
    // Al volver a abrirla, sigue anotada.
    await db.query("select reabrir_clase($1)", [c]);
    expect(await usadas()).toBe(1);
  });

  test("lo que no usó no pasa al mes siguiente, y no reserva más allá del mes que viene", async () => {
    for (const dia of [10, 11]) await db.query("select alumna_reservar($1)", [await clase(dia)]);
    await falla("select alumna_reservar($1)", [await clase(12)], /ya usó las clases/);
    await falla("select alumna_reservar($1)", [await clase(10, 30, 2)], /Todavía no se puede/);
  });

  test("reserva aunque deba, y en pausa no", async () => {
    await soy(duena);
    await db.query("select crear_cuotas((date_trunc('month', hoy()::timestamp))::date)");
    expect(await uno("select count(*)::int from cuotas where alumna_id = $1 and pagado(id) < monto", [id])).toBe(1);
    await soy(ella);
    await db.query("select alumna_reservar($1)", [await clase(10)]);
    await soy(duena);
    const [d, h] = ["10 days", "20 days"];
    await db.query(`select pausar_alumna($1, (date_trunc('month', hoy()::timestamp) + interval '1 month')::date, ((date_trunc('month', hoy()::timestamp) + interval '1 month') + $2::interval + $3::interval)::date)`, [id, d, h]);
    // La pausa suelta lo que tenía reservado en esos días.
    expect(await usadas()).toBe(0);
    await soy(ella);
    await falla("select alumna_reservar($1)", [await clase(12)], /en pausa/);
  });

  test("congelada no reserva ni pone alertas; avisa faltas, y la dueña la anota igual", async () => {
    const [a, b, llena] = [await clase(10), await clase(11), await clase(12, 1)];
    await db.query("select alumna_reservar($1)", [a]);
    await soy(duena);
    await db.query("insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) select estudio_id, $1, id, 1, 'fija' from alumnas where nombre = 'Carla N.'", [llena]);
    await db.query("select frenar_reservas($1, true)", [id]);
    await soy(ella);
    const panel = await uno("select alumna_panel()");
    expect(panel.frenada).toBe(true);
    expect(panel.opciones).toEqual([]);
    await falla("select alumna_reservar($1)", [b], /congeló tus reservas/);
    await falla("select alumna_alerta($1, true)", [llena], /congeló tus reservas/);
    expect(await uno("select alumna_falta($1)", [await lugar(a)])).toBe(true);
    await soy(duena);
    expect(await uno("select asignar_plan($1, $2, 29)", [id, b])).toBe(29);
    await db.query("select frenar_reservas($1, false)", [id]);
    await soy(ella);
    await db.query("select alumna_alerta($1, true)", [llena]);
    expect(await uno("select count(*)::int from alertas where alumna_id = $1", [id])).toBe(1);
  });

  test("solo la dueña de ese estudio congela, anota y ve quién puede venir", async () => {
    const c = await clase(10);
    await soy(duena);
    expect(await uno("select nombre from candidatas_plan($1) where alumna = $2", [c, id])).toBe("Ana Mes");
    for (const mail of ["belen@aljibe.test", "duena@zaguan.test"]) {
      await soy(await uno(`select id from auth."user" where email = $1`, [mail]));
      await falla("select frenar_reservas($1, true)", [id], /./);
      await falla("select asignar_plan($1, $2, null)", [id, c], /./);
      expect(await uno("select count(*)::int from candidatas_plan($1)", [c])).toBe(0);
    }
    await soy(ella);
    await falla("select frenar_reservas($1, false)", [id], /./);
  });

  test("la barra del mes cuenta sobre las clases del plan", async () => {
    expect((await uno("select alumna_progreso()")).mes).toEqual({ total: 2, anotadas: 0, hechas: 0 });
  });
});

const ingresar = async (page: Page) => {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill("duena@aljibe.test");
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/panel\/hoy/);
};

test("la dueña invita a una con plan por mes, ella reserva, y al congelarla no puede más", async ({ page, browser }) => {
  await ingresar(page);
  await page.goto("/panel/alumnas");
  const abrir = async () => {
    await page.goto("/panel/alumnas");
    await page.getByLabel("Buscar por nombre").fill("Renata G");
    await page.locator(".fila").first().click();
    return page.getByRole("dialog");
  };
  let ficha = await abrir();
  await expect(ficha).toContainText("Usó o reservó 0 de 8 clases este mes.");
  await ficha.getByRole("button", { name: "Darle acceso" }).click();
  await ficha.getByRole("button", { name: /invitación/i }).first().click();
  const enlace = await ficha.getByLabel(/^Invitación de Renata/).inputValue();
  const contexto = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ella = await contexto.newPage();
  await ella.goto(enlace);
  await ella.getByLabel("Mail").fill("renata@prueba.test");
  await ella.getByLabel(/ontraseña/).first().fill("clave-de-renata");
  await ella.getByRole("button", { name: "Crear mi cuenta" }).click();
  await expect(ella.getByText("Tu plan es de 8 clases por mes.", { exact: false })).toBeVisible();
  await ella.getByRole("button", { name: /^Reservar/ }).last().click();
  await expect(ella.getByText(/Listo, el lugar es tuyo\. Te esperan el/)).toBeVisible();
  await expect(ella.getByText("De tu plan del mes", { exact: false })).toBeVisible();
  if (process.env.FOTOS) await ella.screenshot({ path: `${process.env.FOTOS}/ella.png`, fullPage: true });

  ficha = await abrir();
  if (process.env.FOTOS) await page.screenshot({ path: `${process.env.FOTOS}/ficha.png` });
  await ficha.getByRole("button", { name: "Congelar" }).click();
  await ficha.getByRole("button", { name: "Congelar", exact: true }).click();
  await expect(page.getByText("Congelamos sus reservas.").filter({ visible: true }).first()).toBeVisible();
  await expect(ficha).toContainText("Congeladas: no puede reservar");
  await ella.reload();
  await expect(ella.getByText("Tu estudio congeló tus reservas.", { exact: false })).toBeVisible();
  await expect(ella.getByRole("button", { name: /^Reservar/ })).toHaveCount(0);
  await contexto.close();
});

test("Ajustes: se arma un plan por mes y cada renglón muestra cómo está", async ({ page }) => {
  await ingresar(page);
  await page.goto("/panel/cuenta");
  if (process.env.FOTOS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.FOTOS}/ajustes.png`, fullPage: true });
  }
  await expect(page.getByRole("region", { name: "Reglas para recuperar" })).toContainText("Avisar 12 horas antes.");
  const planes = page.getByRole("region", { name: "Planes" });
  await planes.locator(".ajuste").click();
  if (process.env.FOTOS) await page.screenshot({ path: `${process.env.FOTOS}/planes.png`, fullPage: true });
  await planes.locator("summary", { hasText: "Agregar plan" }).click();
  const campo = (n: string) => planes.getByLabel(n).filter({ visible: true });
  await campo("Nombre").fill("4 clases por mes");
  await campo("Cuántas clases").fill("4");
  await campo("Cada cuánto").selectOption("mes");
  await campo("Precio por mes").fill("45.000");
  await planes.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(planes.locator(".plan > summary", { hasText: "4 clases por mes" })).toContainText("45.000");
});
