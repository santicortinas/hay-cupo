import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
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
  let ella: string;
  test.beforeEach(async () => {
    await db.query("begin");
    duena = await usuario("duena@aljibe.test");
    await soy(duena);
    await db.query("select asegurar_clases()");
    // Horario inventado con lugar de sobra, este mes o el que viene.
    ella = await uno("insert into alumnas (estudio_id, nombre) select id, 'Paga Prueba' from estudios where slug = 'estudio-aljibe' returning id");
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-paga', 'Paga', 'paga@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [ella, huella("p")]);
    await db.query("select aceptar_invitacion($1, 'u-paga')", [huella("p")]);
    await soy(duena);
  });
  test.afterEach(() => db.query("rollback"));

  const panel = async () => {
    await soy("u-paga");
    const p = await uno("select alumna_panel()");
    await soy(duena);
    return p;
  };
  const pagar = (cuota: string, monto?: number) => db.query("select cargar_pago(id, coalesce($2, monto - pagado(id)), hoy(), 'efectivo') from cuotas where id = $1", [cuota, monto]);
  const cuota = (mes: number, suelta = false) => uno(
    "select id from cuotas where alumna_id = $1 and suelta = $3 and mes = (date_trunc('month', hoy()::timestamp) + make_interval(months => $2))::date", [ella, mes, suelta]);
  const libre = (mes: number) => uno(
    `select c.id from clases c join alumnas a on a.estudio_id = c.estudio_id where a.id = $1 and c.cancelada is null and c.inicio > now()
       and date_trunc('month', dia_de(c.inicio)::timestamp) = date_trunc('month', hoy()::timestamp) + make_interval(months => $2)
       and (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) < c.cupo order by c.inicio limit 1`, [ella, mes]);
  const reservar = async (clase: string) => {
    await soy("u-paga");
    await db.query("select alumna_reservar($1)", [clase]);
    await soy(duena);
  };
  const noReserva = async (clase: string, por: RegExp) => {
    await soy("u-paga");
    await falla("select alumna_reservar($1)", [clase], por);
    await falla("select alumna_alerta($1, true)", [clase], /./);
    await soy(duena);
  };

  test("el plan por mes se habilita mes por mes, con el pago completo", async () => {
    const plan = await uno("select guardar_plan(null, 'Cuatro prueba', null, null, 40000, 4)");
    await db.query("select poner_plan($1, $2, 40000)", [ella, plan]);
    const [este, proximo] = [await libre(0) ?? null, await libre(1)];
    expect(await panel()).toMatchObject({ opciones: [], impago: { vencida: false, este: true, proximo: true } });
    await noReserva(proximo, /todavía no está pago/);
    // Un pago parcial no alcanza.
    await pagar(await cuota(0), 10000);
    expect((await panel()).opciones).toEqual([]);
    await pagar(await cuota(0));
    let p = await panel();
    expect(p.impago).toMatchObject({ este: false, proximo: true });
    expect(new Set(p.opciones.map((o: any) => o.fecha.slice(0, 7))).size).toBeLessThanOrEqual(1);
    if (este) await reservar(este);
    await noReserva(proximo, /todavía no está pago/);
    await db.query("select crear_cuotas((date_trunc('month', hoy()::timestamp) + interval '1 month')::date)");
    await noReserva(proximo, /todavía no está pago/);
    await pagar(await cuota(1));
    p = await panel();
    expect(p.impago).toMatchObject({ este: false, proximo: false });
    await reservar(proximo);
    // Si se anula el pago, lo reservado queda y no se suma nada más.
    await db.query("select anular_pago(id, 'error') from pagos where cuota_id = $1 and anulado is null", [await cuota(1)]);
    expect((await panel()).clases.some((c: any) => c.delPlan)).toBe(true);
    await noReserva((await libre(1)), /todavía no está pago/);
  });

  test("las clases sueltas sin pagar no se usan, y no frenan lo que ya pagó", async () => {
    const [plan, pack] = [await uno("select guardar_plan(null, 'Cuatro prueba', null, null, 40000, 4)"), await uno("select guardar_plan(null, 'Dos prueba', null, null, 9000, null, 2, 40)")];
    await db.query("select vender_sueltas($1, $2)", [ella, pack]);
    const clase = await libre(1);
    expect(await panel()).toMatchObject({ sueltas: [], opciones: [], impago: { vencida: false, sueltas: 2 } });
    await noReserva(clase, /sueltas todavía no están pagas/);
    // Aunque pase el día, la deuda del paquete no frena el plan pago.
    await db.query("update cuotas set vence = hoy() - 5 where alumna_id = $1", [ella]);
    await db.query("select poner_plan($1, $2, 40000)", [ella, plan]);
    await db.query("select crear_cuotas((date_trunc('month', hoy()::timestamp) + interval '1 month')::date)");
    await pagar(await cuota(0));
    await pagar(await cuota(1));
    await reservar(clase);
    expect(await uno("select tipo from lugares where clase_id = $1 and alumna_id = $2", [clase, ella])).toBe("plan");
    await db.query("select poner_plan($1, null, null)", [ella]);
    await pagar(await cuota(0, true));
    expect(await panel()).toMatchObject({ impago: { sueltas: 0 }, sueltas: [expect.any(String), expect.any(String)] });
    await reservar(await libre(1));
  });

  test("con una cuota vencida no recupera, la dueña la anota igual, y el interruptor lo apaga", async () => {
    const r = await uno("insert into recuperaciones (estudio_id, alumna_id, vence, sin_tope, lugar_id) select l.estudio_id, $1, hoy() + 40, true, l.id from lugares l join alumnas a on a.id = $1 and a.estudio_id = l.estudio_id where not exists (select from recuperaciones x where x.lugar_id = l.id) limit 1 returning id", [ella]);
    const q = await uno("insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence) select estudio_id, id, date_trunc('month', hoy()::timestamp)::date, 5000, 5000, hoy() from alumnas where id = $1 returning id", [ella]);
    // Todavía no venció: puede recuperar.
    expect((await panel()).opciones.length).toBeGreaterThan(0);
    await db.query("update cuotas set vence = hoy() - 1 where id = $1", [q]);
    expect(await panel()).toMatchObject({ opciones: [], impago: { vencida: true } });
    const clase = await libre(1);
    await noReserva(clase, /cuota vencida/);
    await db.query("savepoint a");
    await db.query("select asignar($1, $2, null)", [r, clase]);
    await db.query("rollback to a");
    // Solo la dueña lo cambia, y solo en su estudio.
    for (const u of [await usuario("belen@aljibe.test"), "u-paga"]) {
      await soy(u);
      await falla("select exigir_pago(false)", [], /./);
    }
    await soy(await usuario("duena@zaguan.test"));
    await db.query("select exigir_pago(false)");
    expect((await panel()).opciones).toEqual([]);
    await db.query("select exigir_pago(false)");
    const p = await panel();
    expect(p.impago).toBeNull();
    expect(p.opciones.length).toBeGreaterThan(0);
    await reservar(clase);
  });

  test("la alerta avisa recién cuando puede reservar", async () => {
    const plan = await uno("select guardar_plan(null, 'Cuatro prueba', null, null, 40000, 4)");
    await db.query("select poner_plan($1, $2, 40000)", [ella, plan]);
    const clase = await libre(1);
    await db.query("insert into alertas (alumna_id, clase_id, estudio_id) select $1, id, estudio_id from clases where id = $2", [ella, clase]);
    await db.query("select avisos_pendientes()");
    expect(await uno("select avisada from alertas where alumna_id = $1", [ella])).toBeNull();
    await db.query("select crear_cuotas((date_trunc('month', hoy()::timestamp) + interval '1 month')::date)");
    await pagar(await cuota(0));
    await pagar(await cuota(1));
    await db.query("select avisos_pendientes()");
    expect(await uno("select avisada from alertas where alumna_id = $1", [ella])).not.toBeNull();
  });
});

test("la dueña prende y apaga el pago antes de reservar, y ella ve por qué no puede", async ({ page, browser }) => {
  await db.query('delete from auth."rateLimit"');
  await page.setViewportSize({ width: 360, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill("duena@aljibe.test");
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/panel\/hoy/);
  await page.goto("/panel/cuenta");
  await page.locator("summary", { hasText: "Pagar antes de reservar" }).click();
  const llave = page.getByRole("switch", { name: "Pedir el pago antes de reservar" });
  await expect(llave).toHaveAttribute("aria-checked", "true");
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  if (process.env.FOTOS) await page.screenshot({ path: `${process.env.FOTOS}/p-ajuste.png` });

  // Una con plan por mes sin pagar, con cuenta.
  const clave = "enlace-paga-prueba";
  await db.query("begin");
  await soy(await usuario("duena@aljibe.test"));
  const id = await uno("insert into alumnas (estudio_id, nombre) select id, 'Paga Prueba' from estudios where slug = 'estudio-aljibe' returning id");
  await db.query("select poner_plan($1, guardar_plan(null, 'Cuatro prueba', null, null, 40000, 4), 40000)", [id]);
  await db.query("select dar_acceso($1, $2)", [id, huella(clave)]);
  await db.query("commit");
  const contexto = await browser.newContext({ viewport: { width: 360, height: 780 }, reducedMotion: "reduce" });
  const ella = await contexto.newPage();
  await ella.goto(`/mi/entrar#${clave}`);
  await ella.getByLabel("Tu mail").fill("paga@prueba.test");
  await ella.getByLabel(/Contraseña/).fill("clave-de-paga");
  await ella.getByRole("button", { name: "Crear mi cuenta" }).click();
  await expect(ella.getByText(/todavía no está pago/)).toBeVisible();
  await ella.goto("/mi/reservar");
  await expect(ella.getByText(/todavía no está pago/)).toBeVisible();
  await expect(ella.getByRole("link", { name: "Ver cuánto debo y cómo pagar" })).toBeVisible();
  await expect(ella.getByRole("button", { name: /^(Reservar|Poner alerta)/ })).toHaveCount(0);
  await expect(ella.getByText("Hay lugar")).toHaveCount(0);
  expect((await new AxeBuilder({ page: ella }).analyze()).violations.map((v) => v.id)).toEqual([]);
  if (process.env.FOTOS) await ella.screenshot({ path: `${process.env.FOTOS}/p-reservar.png` });
  await llave.click();
  await expect(page.getByText("Ahora pueden reservar aunque deban.")).toBeVisible();
  await expect(llave).toHaveAttribute("aria-checked", "false");
  await ella.reload();
  await expect(ella.getByText(/todavía no está pago/)).toHaveCount(0);
  await expect(ella.getByRole("button", { name: /^Reservar/ }).first()).toBeVisible();
  await llave.click();
  await expect(page.getByText("Ahora reservan solo lo que ya pagaron.")).toBeVisible();
  await contexto.close();
});
