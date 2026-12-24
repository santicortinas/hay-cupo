import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { leerMonto, proporcional } from "../lib/formato";

// Como administrador para mover fechas, pero las funciones miran quién es por app.usuario. Cada prueba se deshace.
let db: Client;
const ids: Record<string, string> = {};
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
  for (const { id, email } of (await db.query(`select id, email from auth."user"`)).rows) ids[email] = id;
  await db.query('delete from auth."rateLimit"');
});
test.afterAll(() => db.end());

const soy = (mail: string, con = db) => con.query("select set_config('app.usuario', $1, true)", [ids[mail]]);
const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
const falla = async (sql: string, datos: unknown[], mensaje: RegExp) => {
  await db.query("savepoint s");
  await expect(db.query(sql, datos)).rejects.toThrow(mensaje);
  await db.query("rollback to s");
};
const MES = "date_trunc('month', hoy()::timestamp)::date";
const QUE_VIENE = "(date_trunc('month', hoy()::timestamp) + interval '1 month')::date";
const cuota = (nombre: string, mes = MES) =>
  uno(`select q.id from cuotas q join alumnas a on a.id = q.alumna_id where a.nombre = $1 and q.mes = ${mes}`, [nombre]);
/** Los tres planes que trae el estudio inventado. */
const precios = async (una: number, dos: number, tres: number, pausa: boolean) => {
  await db.query("select guardar_plan(id, nombre, null, veces, ($1::int[])[veces]) from planes where veces is not null and estudio_id = mi_estudio()", [[una, dos, tres]]);
  await db.query("select cobrar_pausa($1)", [pausa]);
};
const monto = (id: string) => uno("select monto from cuotas where id = $1", [id]);

test.describe("reglas de cuotas", () => {
  test.beforeEach(async () => {
    await db.query("begin");
    // A fin de mes el reloj de la mañana ya las pudo haber creado.
    await db.query(`delete from cuotas where mes = ${QUE_VIENE}`);
    await soy("duena@aljibe.test");
  });
  test.afterEach(() => db.query("rollback"));

  test("cada cuota sale del plan de la alumna, vence el 10 y no se duplica", async () => {
    await precios(50000, 70000, 95000, true);
    expect(await uno(`select crear_cuotas(${QUE_VIENE})`)).toBeGreaterThan(50);
    // Ema viene 3 veces, Paula 2 y Fede 1.
    for (const [nombre, precio] of [["Ema L.", 95000], ["Paula G.", 70000], ["Fede R.", 50000]] as const)
      expect(await monto(await cuota(nombre, QUE_VIENE)), nombre).toBe(precio);
    expect(await uno(`select bool_and(extract(day from vence) = 10) from cuotas where estudio_id = mi_estudio() and mes = ${QUE_VIENE}`)).toBe(true);
    expect(await uno(`select crear_cuotas(${QUE_VIENE})`)).toBe(0);
    // Un aumento llega a las del mes que viene, salvo a la que ya pagó algo o tiene el monto puesto a mano. La de este mes no cambia.
    const [paula, ema, fede, deEste] = [await cuota("Paula G.", QUE_VIENE), await cuota("Ema L.", QUE_VIENE), await cuota("Fede R.", QUE_VIENE), await cuota("Paula G.")];
    const antes = await monto(deEste);
    await db.query("select cargar_pago($1, 1000, hoy(), 'efectivo')", [ema]);
    await db.query("select cambiar_cuota($1, 45000, 'Descuento')", [fede]);
    await precios(60000, 80000, 99000, true);
    expect([await monto(paula), await monto(ema), await monto(fede), await monto(deEste)]).toEqual([80000, 95000, 45000, antes]);
    expect(await uno("select motivo from cambios_cuota where cuota_id = $1", [paula])).toBe("Cambió el precio del plan");
    await falla(`select crear_cuotas((${MES} + interval '2 months')::date)`, [], /este mes o del que viene/);
  });

  test("las del mes que viene se crean solas una semana antes, una sola vez", async () => {
    const adelantar = (dias: number) => uno(`select cuotas_adelantadas(${QUE_VIENE} - ${dias})`);
    expect(await adelantar(8)).toBe(0);
    expect(await adelantar(7)).toBeGreaterThan(50);
    expect(await adelantar(1)).toBe(0);
    expect(await monto(await cuota("Paula G.", QUE_VIENE))).toBe(await uno("select precio from planes where veces = 2 and estudio_id = mi_estudio()"));
    // La dueña se entera una vez, y las profes no.
    expect(await uno("select count(*)::int from avisos v join miembros m on m.id = v.miembro_id where v.tipo = 'cuotas' and m.estudio_id = mi_estudio()")).toBe(1);
    expect(await uno("select count(*)::int from avisos v join miembros m on m.id = v.miembro_id where v.tipo = 'cuotas' and m.rol <> 'duena'")).toBe(0);
    // A quien recibe su plan después se le crea al día siguiente.
    const nueva = await uno("select guardar_alumna(null, 'Alma Nueva', null)");
    await db.query("select poner_plan($1, (select id from planes where veces = 2 and estudio_id = mi_estudio()), null)", [nueva]);
    expect(await adelantar(3)).toBe(1);
    // La app solo puede pedir las que tocan hoy.
    expect(await uno("select has_function_privilege('hc_app', 'cuotas_adelantadas(date)', 'execute')")).toBe(false);
    expect(await uno("select has_function_privilege('hc_app', 'cuotas_del_mes_que_viene()', 'execute')")).toBe(true);
  });

  test("sin plan no se crea la cuota, y quien empieza tarde no nace vencida", async () => {
    const nueva = await uno("select guardar_alumna(null, 'Alma Nueva', null)");
    const h = await uno("select id from horarios where dia = 1 and hora = '09:00' and estudio_id = mi_estudio()");
    await db.query("select poner_fija($1, 5, $2)", [h, nueva]);
    expect(await uno(`select crear_cuotas(${MES})`)).toBe(0);
    await db.query("select poner_plan($1, (select id from planes where veces = 2 and estudio_id = mi_estudio()), null)", [nueva]);
    expect(await uno(`select crear_cuotas(${MES})`)).toBe(1);
    // Paga su plan, aunque tenga un solo lugar fijo.
    expect(await uno("select plan || ' ' || monto from cuotas where alumna_id = $1", [nueva])).toBe("2 veces por semana 72000");
    expect(await uno("select vence >= hoy() from cuotas where alumna_id = $1", [nueva])).toBe(true);
  });

  test("se paga en partes, nunca de más, y la deuda es lo que falta", async () => {
    const q = await cuota("Nora V.");
    const total = await monto(q);
    expect(await uno("select cargar_pago($1, 20000, hoy(), 'efectivo')", [q])).toBe(total - 20000);
    await falla("select cargar_pago($1, $2, hoy(), 'efectivo')", [q, total], /le quedan \$\d+\.000 por pagar/);
    expect(await uno("select cargar_pago($1, $2, hoy() - 1, 'transferencia')", [q, total - 20000])).toBe(0);
    await falla("select cargar_pago($1, 1, hoy(), 'efectivo')", [q], /ya está paga/);
  });

  test("un pago pide monto, fecha y medio válidos", async () => {
    const q = await cuota("Nora V.");
    await falla("select cargar_pago($1, -5, hoy(), 'efectivo')", [q], /cuánto pagó/);
    await falla("select cargar_pago($1, 5, hoy() + 1, 'efectivo')", [q], /fecha/);
    await falla("select cargar_pago($1, 5, hoy(), 'cheque')", [q], /cómo pagó/);
  });

  test("un pago se anula con motivo y queda registrado quién y cuándo", async () => {
    const q = await cuota("Nora V.");
    await db.query("select cargar_pago($1, 20000, hoy(), 'efectivo')", [q]);
    const p = await uno("select id from pagos where cuota_id = $1", [q]);
    await falla("select anular_pago($1, ' ')", [p], /motivo/);
    await db.query("select anular_pago($1, 'Era de otra alumna')", [p]);
    expect(await uno("select pagado($1)", [q])).toBe(0);
    const { rows } = await db.query(
      "select monto, motivo, anulado_por = mi_id() as yo, anulado is not null as cuando from pagos where cuota_id = $1", [q]);
    expect(rows).toEqual([{ monto: 20000, motivo: "Era de otra alumna", yo: true, cuando: true }]);
    await falla("select anular_pago($1, 'Otra vez')", [p], /ya estaba anulado/);
  });

  test("cambiar el monto deja registro y no puede quedar debajo de lo pagado", async () => {
    const q = await cuota("Nora V.");
    const antes = await monto(q);
    await db.query("select cargar_pago($1, 20000, hoy(), 'efectivo')", [q]);
    await falla("select cambiar_cuota($1, 19999, 'Descuento')", [q], /Ya pagó más/);
    await db.query("select cambiar_cuota($1, 20000, 'Descuento')", [q]);
    expect((await db.query("select antes, despues, motivo from cambios_cuota where cuota_id = $1", [q])).rows)
      .toEqual([{ antes, despues: 20000, motivo: "Descuento" }]);
  });

  test("un plan nuevo se da con la cuota de este mes proporcional, y dejar de ofrecerlo no toca a quien lo tiene", async () => {
    const plan = await uno("select guardar_plan(null, ' Dúo ', '', 2, 60000)");
    await falla("select guardar_plan(null, 'dúo', null, 1, 1000)", [], /Ya tenés un plan con ese nombre/);
    await falla("select guardar_plan(null, 'Otro', null, 8, 1000)", [], /de 1 a 7/);
    await falla("select guardar_plan(null, 'Otro', null, 1, 0)", [], /El precio puede ser/);
    const [ana, bea] = [await uno("select guardar_alumna(null, 'Ana Nueva', null)"), await uno("select guardar_alumna(null, 'Bea Nueva', null)")];
    await db.query("select poner_plan($1, $2, 25000)", [ana, plan]);
    expect(await uno("select monto || ' ' || (vence >= hoy()) from cuotas where alumna_id = $1", [ana])).toBe("25000 true");
    await falla("select poner_plan($1, $2, 25000)", [ana, plan], /Ya tiene la cuota de este mes/);
    await db.query("select activar_plan($1, false)", [plan]);
    await falla("select poner_plan($1, $2, null)", [bea, plan], /ya no se ofrece/);
    await db.query(`select crear_cuotas(${QUE_VIENE})`);
    expect(await uno(`select monto from cuotas where alumna_id = $1 and mes = ${QUE_VIENE}`, [ana])).toBe(60000);
    // Otro estudio no lo ve ni lo toca, y la profe tampoco.
    await soy("duena@zaguan.test");
    await falla("select guardar_plan($1, 'Mío', null, 1, 1000)", [plan], /No encontramos ese plan/);
    await falla("select activar_plan($1, true)", [plan], /No encontramos ese plan/);
    await falla("select poner_plan($1, $2, null)", [ana, plan], /No encontramos a esa alumna/);
    const suya = await uno("select id from alumnas where estudio_id = mi_estudio() limit 1");
    await falla("select poner_plan($1, $2, null)", [suya, plan], /No encontramos ese plan/);
    await soy("belen@aljibe.test");
    for (const sql of ["select guardar_plan(null, 'x', null, 1, 1000)", "select activar_plan($1, true)", "select poner_plan($1, null, null)", "select cobrar_pausa(true)"])
      await falla(sql, sql.includes("$1") ? [plan] : [], /Solo la dueña/);
  });

  test("una pausa sigue con la regla del día en que se cargó", async () => {
    const id = await uno("select id from alumnas where nombre = 'Nora V.' and estudio_id = mi_estudio()");
    await db.query("select cobrar_pausa(true)");
    const q = await cuota("Nora V.");
    const antes = await monto(q);
    await db.query("select pausar_alumna($1, hoy(), hoy() + 40)", [id]);
    await db.query("select cobrar_pausa(false)");
    await db.query("select cambiar_vuelta($1, hoy() + 41)", [id]);
    expect(await monto(q)).toBe(antes);
    // Y la cuota que se crea después también respeta esa pausa.
    await db.query(`delete from cuotas where alumna_id = $1 and mes = ${QUE_VIENE}`, [id]);
    await db.query(`select crear_cuotas(${QUE_VIENE})`);
    expect(await monto(await cuota("Nora V.", QUE_VIENE))).toBe(await uno("select p.precio from planes p join planes_alumna x on x.plan_id = p.id where x.alumna_id = $1", [id]));
  });

  test("la pausa descuenta también la cuota creada al dar el plan, sobre los días que cubre", async () => {
    await db.query("select cobrar_pausa(false)");
    const plan = await uno("select guardar_plan(null, 'Con pausa', null, 1, 60000)");
    const dar = async (nombre: string, plata: number) => {
      const id = await uno("select guardar_alumna(null, $1, null)", [nombre]);
      await db.query("select poner_plan($1, $2, $3)", [id, plan, plata]);
      return id;
    };
    const [entera, parte] = [await dar("Ana Entera", 60000), await dar("Bea Parte", 25000)];
    // En pausa desde hoy hasta pasado el fin de mes.
    for (const id of [entera, parte]) await db.query("select pausar_alumna($1, hoy(), hoy() + 45)", [id]);
    const de = (id: string) => uno(`select monto from cuotas where alumna_id = $1 and mes = ${MES}`, [id]);
    // La que cubría solo lo que quedaba del mes, no paga nada. La del mes completo paga los días que ya pasaron.
    expect(await de(parte)).toBe(0);
    expect(await de(entera)).toBe(await uno(`select round(60000 * (hoy() - ${MES})::numeric / ((${MES} + interval '1 month')::date - ${MES}))::int`));
  });

  test("una alumna borrada no queda debiendo el mes que viene aunque haya adelantado una parte", async () => {
    await db.query(`select crear_cuotas(${QUE_VIENE})`);
    const q = await cuota("Nora V.", QUE_VIENE);
    const pago = await uno("insert into pagos (estudio_id, cuota_id, monto, fecha, medio, cargado_por) values (mi_estudio(), $1, 10000, hoy(), 'efectivo', mi_id()) returning id", [q]);
    await db.query("select borrar_alumna((select alumna_id from cuotas where id = $1))", [q]);
    expect(await monto(q)).toBe(10000);
    await db.query("select anular_pago($1, 'Se lo devolví')", [pago]);
    expect(await monto(q)).toBe(0);
  });

  test("un formulario viejo de Ajustes no pisa lo que cambió", async () => {
    const plan = await uno("select guardar_plan(null, 'Viejo', null, 2, 70000)");
    const antes = "Viejo||2||70000||";
    expect(await uno("select sin_cambios('plan', $1, $2)", [plan, antes])).toBe(true);
    await db.query("select guardar_plan($1, 'Viejo', null, 2, 80000)", [plan]);
    await falla("select sin_cambios('plan', $1, $2)", [plan, antes], /cambió en otra pantalla/);
    await falla("select sin_cambios('reglas', null, '1|1|1')", [], /cambió en otra pantalla/);
  });

  test("si el estudio cobra la pausa, la cuota no cambia", async () => {
    const q = await cuota("Nora V.");
    const antes = await monto(q);
    await db.query("select pausar_alumna($1, hoy(), hoy() + 10)", [await uno("select id from alumnas where nombre = 'Nora V.'")]);
    expect(await monto(q)).toBe(antes);
  });

  test("si no la cobra, descuenta los días, sigue los cambios de vuelta y respeta lo pagado y lo puesto a mano", async () => {
    await precios(30000, 60000, 90000, false);
    await db.query(`select crear_cuotas(${QUE_VIENE})`);
    const dias = await uno(`select (${QUE_VIENE} + interval '1 month')::date - ${QUE_VIENE}`);
    const id = (n: string) => uno("select id from alumnas where nombre = $1", [n]);
    const pausar = async (n: string) => db.query(`select pausar_alumna($1, ${QUE_VIENE}, ${QUE_VIENE} + 10)`, [await id(n)]);
    const [nora, paula, ines] = [await cuota("Nora V.", QUE_VIENE), await cuota("Paula G.", QUE_VIENE), await cuota("Inés R.", QUE_VIENE)];
    await db.query("select cargar_pago($1, 60000, hoy(), 'efectivo')", [paula]);
    await db.query("select cambiar_cuota($1, 55000, 'Descuento')", [ines]);
    for (const n of ["Nora V.", "Paula G.", "Inés R."]) await pausar(n);
    expect(await monto(nora)).toBe(Math.round(60000 * (1 - 10 / dias)));
    expect(await monto(paula)).toBe(60000);
    expect(await monto(ines)).toBe(55000);
    // Si el pago se anula, ahora sí vale la pausa.
    await db.query("select anular_pago(id, 'Error') from pagos where cuota_id = $1", [paula]);
    expect(await monto(paula)).toBe(await monto(nora));
    // Todo el mes: no paga. Si al final no para, vuelve a la cuota completa.
    await db.query(`select cambiar_vuelta($1, ${QUE_VIENE} + 40)`, [await id("Nora V.")]);
    expect(await monto(nora)).toBe(0);
    await db.query("select cambiar_vuelta($1, hoy())", [await id("Nora V.")]);
    expect(await monto(nora)).toBe(60000);
    expect(await uno("select count(*)::int from cambios_cuota where cuota_id = $1", [nora])).toBe(3);
  });

  test("si ya pagó más de lo que queda con la pausa, no debe nada, y al sacar la pausa vuelve a deber", async () => {
    await precios(30000, 60000, 90000, false);
    await db.query(`select crear_cuotas(${QUE_VIENE})`);
    const q = await cuota("Paula G.", QUE_VIENE);
    const id = await uno("select id from alumnas where nombre = 'Paula G.'");
    await db.query("select cargar_pago($1, 50000, hoy(), 'efectivo')", [q]);
    await db.query(`select pausar_alumna($1, ${QUE_VIENE}, ${QUE_VIENE} + 11)`, [id]);
    expect(await monto(q)).toBe(50000);
    await db.query("delete from pausas where alumna_id = $1", [id]);
    expect(await monto(q)).toBe(60000);
  });

  test("un pago cargado desde una pantalla vieja no entra dos veces", async () => {
    const q = await cuota("Nora V.");
    const total = await monto(q);
    await db.query("select cargar_pago($1, 10000, hoy(), 'efectivo', $2)", [q, total]);
    await falla("select cargar_pago($1, 10000, hoy(), 'efectivo', $2)", [q, total], /Esta cuota cambió y no cargamos el pago/);
    expect(await uno("select pagado($1)", [q])).toBe(10000);
    await db.query("select cargar_pago($1, 10000, hoy(), 'efectivo', $2)", [q, total - 10000]);
    expect(await uno("select pagado($1)", [q])).toBe(20000);
  });

  test("con la pausa ya cargada, la cuota nace con el descuento", async () => {
    await precios(30000, 60000, 90000, false);
    const nora = await uno("select id from alumnas where nombre = 'Nora V.'");
    await db.query(`select pausar_alumna($1, ${QUE_VIENE}, ${QUE_VIENE} + 40)`, [nora]);
    await db.query(`select crear_cuotas(${QUE_VIENE})`);
    expect(await monto(await cuota("Nora V.", QUE_VIENE))).toBe(0);
    // Las demás no tienen descuento.
    expect(await monto(await cuota("Paula G.", QUE_VIENE))).toBe(60000);
  });

  test("una alumna borrada no debe el mes que viene, pero sí lo que ya debía", async () => {
    await precios(30000, 60000, 90000, true);
    await db.query(`select crear_cuotas(${QUE_VIENE})`);
    const [este, viene] = [await cuota("Nora V."), await cuota("Nora V.", QUE_VIENE)];
    const antes = await monto(este);
    await db.query("select borrar_alumna(alumna_id) from cuotas where id = $1", [este]);
    expect(await monto(este)).toBe(antes);
    expect(await monto(viene)).toBe(0);
  });

  test("borrar a una alumna en pausa no le sube la cuota", async () => {
    await precios(30000, 60000, 90000, false);
    const nora = await uno("select id from alumnas where nombre = 'Nora V.'");
    await db.query(`select pausar_alumna($1, ${QUE_VIENE}, ${QUE_VIENE} + 40)`, [nora]);
    await db.query(`select crear_cuotas(${QUE_VIENE})`);
    await db.query("select borrar_alumna($1)", [nora]);
    expect(await monto(await cuota("Nora V.", QUE_VIENE))).toBe(0);
  });
});

test("dos pagos de la misma cuota a la vez: entra uno solo", async () => {
  await db.query("begin");
  const q = await cuota("Nora V.");
  await db.query("commit");
  const total = await monto(q);
  try {
    const r = await Promise.all([1, 2, 3, 4].map(async () => {
      const con = new Client({ connectionString: process.env.BASE_APP_URL });
      await con.connect();
      try {
        await con.query("begin");
        await soy("duena@aljibe.test", con);
        await con.query("select cargar_pago($1, $2, hoy(), 'efectivo')", [q, total]);
        await con.query("commit");
        return "entró";
      } catch (e) {
        return (e as Error).message;
      } finally {
        await con.end();
      }
    }));
    expect(r.filter((x) => x === "entró")).toHaveLength(1);
    expect(r.filter((x) => /ya está paga/.test(x))).toHaveLength(3);
  } finally {
    await db.query("delete from pagos where cuota_id = $1", [q]);
  }
});

test("los montos se leen como se escriben acá, y lo dudoso no se adivina", () => {
  expect(["48000", "48.000", "$ 1.250.000", "0"].map(leerMonto)).toEqual([48000, 48000, 1250000, 0]);
  expect(["48.5", "48,50", "4.80", "-5", "mil", "", "999999999"].map(leerMonto)).toEqual(Array(7).fill(null));
});

async function entrar(page: Page) {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill("duena@aljibe.test");
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/panel\/hoy/);
}

test("si se corta la conexión después de guardar un pago, queda lo escrito y repetirlo no lo carga de nuevo", async ({ page }) => {
  const { id, nombre } = (await db.query(`select q.id, a.nombre from cuotas q join alumnas a on a.id = q.alumna_id
    where a.activa and a.estudio_id = (select estudio_id from miembros where usuario_id = $1) and q.mes = ${MES} and q.monto > 20000 and pagado(q.id) = 0 and a.nombre <> 'Nora V.'
      and not exists (select from cuotas o where o.alumna_id = a.id and o.id <> q.id) order by a.nombre limit 1`, [ids["duena@aljibe.test"]])).rows[0];
  try {
    await entrar(page);
    await page.goto("/panel/cuotas");
    await page.getByLabel("Buscar por nombre").fill(nombre);
    await page.getByRole("region", { name: "Deben", exact: true }).getByRole("button", { name: nombre }).click();
    const panel = page.locator(".cobro");
    await panel.getByLabel("Cuánto pagó").fill("10.000");
    await panel.getByText("Efectivo", { exact: true }).click();
    await page.route("**/panel/cuotas**", async (r) => {
      if (r.request().method() !== "POST") return r.fallback();
      await r.fetch();
      await r.abort();
    });
    await panel.getByRole("button", { name: /^Cobrar/ }).click();
    await expect(panel.getByText(/No pudimos confirmar si se guardó/)).toBeVisible();
    await expect(panel.getByLabel("Cuánto pagó")).toHaveValue("10.000");
    await page.unrouteAll();
    await panel.getByRole("button", { name: /^Cobrar/ }).click();
    await expect(page.getByText(/Esta cuota cambió y no cargamos el pago/)).toBeVisible();
    await expect(panel.getByLabel("Cuánto pagó")).not.toHaveValue("10.000");
    expect(await uno("select pagado($1)", [id])).toBe(10000);
  } finally {
    await db.query("delete from pagos where cuota_id = $1", [id]);
  }
});

test("en computadora se cobra al costado de la lista, y pasa a la que sigue", async ({ page }) => {
  await entrar(page);
  await page.goto("/panel/cuotas");
  const cobro = page.locator(".cobro");
  const filas = page.getByRole("region", { name: "Deben", exact: true }).locator(".fila");
  await expect(cobro).toBeVisible();
  // Una cualquiera que no sea la última.
  const i = (await filas.locator("strong:first-child").allInnerTexts()).findIndex((n, k, t) => n !== "Nora V." && t[k + 1] !== undefined && t[k + 1] !== "Nora V.");
  const [nombre, sigue] = [await filas.nth(i).locator("strong").first().innerText(), await filas.nth(i + 1).locator("strong").first().innerText()];
  await filas.nth(i).click();
  await expect(cobro.getByRole("heading", { name: nombre })).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(filas.nth(i)).toBeFocused();
  // Sin elegir cómo pagó no se carga nada.
  await cobro.getByRole("button", { name: new RegExp(`^Cobrar .* y pasar a ${sigue}$`) }).click();
  await expect(cobro.getByRole("heading", { name: nombre })).toBeVisible();
  await cobro.getByLabel("Cuánto pagó").fill("1.000");
  await cobro.getByText("Tarjeta", { exact: true }).click();
  await cobro.getByRole("button", { name: `Cobrar $ 1.000 y pasar a ${sigue}` }).click();
  await expect(cobro.getByRole("heading", { name: sigue })).toBeFocused();
  await expect(page.getByText(`Pago de ${nombre} cargado. Le quedan`, { exact: false })).toBeVisible();
  const { rowCount } = await db.query("delete from pagos where medio = 'tarjeta' and monto = 1000 and fecha = hoy() returning id");
  expect(rowCount).toBe(1);
});

test("en el celular carga una parte, el resto, y anula un pago", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await entrar(page);
  await page.getByRole("link", { name: "Cuotas" }).click();
  const deben = page.getByRole("region", { name: "Deben", exact: true });
  // Debe dos meses: es una sola fila, la primera, con el total. Se cobra primero lo más viejo.
  await expect(deben.locator(".fila").first()).toContainText(/Nora V\..*Debe .+ y .+/s);
  await expect(deben.getByRole("button", { name: /^Nora V\./ })).toHaveCount(1);
  await deben.getByRole("button", { name: /^Nora V\./ }).click();
  const nora = page.getByRole("region", { name: "Nora V." });
  await expect(nora.getByRole("button", { name: /^Cobrar/ })).toHaveCount(2);
  const panel = nora.locator(".acciones-clase > .acciones-clase").nth(1);
  await panel.getByText("Pagó otra cantidad u otro día").click();
  await panel.getByLabel("Cuánto pagó").fill("20.000");
  await panel.getByText("Efectivo", { exact: true }).click();
  await panel.getByRole("button", { name: "Cobrar $ 20.000" }).click();
  await expect(page.getByText(/Pago cargado\. Le quedan \$/).filter({ visible: true }).first()).toBeVisible();
  // El monto sugerido ya es lo que falta.
  await expect(panel.getByLabel("Cuánto pagó")).toHaveValue("52.000");
  await panel.getByText("Transferencia", { exact: true }).click();
  await panel.getByRole("button", { name: "Cobrar $ 52.000" }).click();
  await expect(page.getByText("Pago cargado. La cuota está paga.").filter({ visible: true }).first()).toBeVisible();
  // Le queda la otra. Los pagos de la que ya está están abajo.
  await expect(nora.getByRole("button", { name: /^Cobrar/ })).toHaveCount(1);
  await nora.locator("summary", { hasText: "pagos y monto" }).last().click();
  await nora.locator("summary", { hasText: "el pago de $ 20.000" }).click();
  await nora.getByLabel("Motivo").filter({ visible: true }).first().fill("Lo cargué dos veces");
  await nora.getByRole("button", { name: "Sí, anular el pago" }).filter({ visible: true }).first().click();
  await expect(page.getByText("Pago anulado. Queda en el registro.").filter({ visible: true }).first()).toBeVisible();
  await expect(nora.getByText("Anulado: Lo cargué dos veces.")).toBeVisible();
  await expect(nora.getByRole("button", { name: /^Cobrar/ })).toHaveCount(2);
  // El total de arriba suma también lo de los meses anteriores.
  const total = (await page.getByText(/^Te deben/).innerText()).match(/[\d.]+\d/)![0];
  await page.getByRole("button", { name: /^Al día \d+$/ }).click();
  await expect(page.getByRole("region", { name: "Al día" }).locator(".fila").first()).toContainText(/Pagó|No paga|Sin cargo|anulada/);
  const suma = await uno(`select sum(q.monto - pagado(q.id))::int from cuotas q where q.estudio_id = (select estudio_id from miembros where usuario_id = $1) and q.mes <= ${MES} and pagado(q.id) < q.monto`, [ids["duena@aljibe.test"]]);
  expect(Number(total.replaceAll(".", ""))).toBe(suma);
});

test("cambia los precios en Ajustes y crea las cuotas del mes que viene", async ({ page }) => {
  await entrar(page);
  await page.goto("/panel/planes");
  const planes = page.getByRole("region", { name: "Por semana" });
  const una = planes.locator(".planes > li", { hasText: "1 vez por semana" });
  await una.locator("summary").first().click();
  const precio = planes.getByLabel("Precio por mes").filter({ visible: true });
  const guardar = planes.getByRole("button", { name: "Guardar plan" }).filter({ visible: true });
  await precio.fill("55.5");
  await guardar.click();
  await expect(page.getByText(/Escribí el monto en pesos/)).toBeVisible();
  await expect(planes.getByText(/Si cambiás el precio, le cambia a \d+ alumnas/).filter({ visible: true })).toBeVisible();
  await precio.fill("55.000");
  await guardar.click();
  await expect(page.getByText(/Guardamos el plan/)).toBeVisible();
  await page.reload();
  await expect(una).toContainText("$ 55.000");
  await page.goto("/panel/cuenta");
  const cuotas = page.getByRole("region", { name: "Cuotas" });
  await cuotas.locator(".ajuste").click();
  await cuotas.getByLabel("No paga los días en pausa").check();
  await cuotas.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText(/^Guardado\./)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("No paga los días en pausa")).toBeChecked();
  await db.query(`delete from cuotas where mes = ${QUE_VIENE}`);
  await page.goto("/panel/cuotas?mes=1");
  await expect(page.getByText(/Se crean solas una semana antes/)).toBeVisible();
  await page.getByRole("button", { name: /^Crear cuotas de / }).click();
  await expect(page.getByText(/Creamos \d+ cuotas\./)).toBeVisible();
  await expect(page.getByRole("region", { name: "Deben", exact: true })).toContainText("55.000");
});

test("arma un plan, se lo da a una alumna nueva con la parte del mes y avisa que no coincide", async ({ page }) => {
  await entrar(page);
  await page.goto("/panel/planes");
  const planes = page.getByRole("region", { name: "Por semana" });
  await planes.locator("summary", { hasText: "Agregar" }).click();
  const campo = (n: string) => planes.getByLabel(n).filter({ visible: true });
  await campo("Nombre (opcional)").fill("Mañanas");
  await campo("Veces por semana").fill("2");
  await campo("Precio por mes").fill("31.000");
  await planes.getByRole("button", { name: "Agregar plan" }).click();
  await expect(planes.locator(".planes > li", { hasText: "Mañanas" })).toContainText("0 alumnas");
  await page.goto("/panel/alumnas");
  await page.getByRole("button", { name: "Agregar alumna" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Zoe Prueba");
  await page.getByRole("button", { name: "Guardar alumna" }).click();
  await expect(page.getByText("Alumna agregada.").filter({ visible: true }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Sin plan/ }).click();
  await page.getByRole("button", { name: /^Zoe Prueba/ }).click();
  const ficha = page.getByRole("dialog", { name: "Zoe Prueba" });
  await expect(ficha).toContainText("Sin plan: no se le crea la cuota");
  await ficha.getByRole("button", { name: "Elegir plan" }).click();
  await ficha.getByRole("combobox", { name: "Plan" }).selectOption({ label: "Mañanas, $ 31.000" });
  const hoy = await uno("select hoy()::text");
  await expect(ficha.getByLabel(/^Cuota de/)).toHaveValue(proporcional(31000, hoy).toLocaleString("es-AR"));
  await ficha.getByLabel(/^Cuota de/).fill("9.000");
  await ficha.getByRole("button", { name: "Guardar plan" }).click();
  await expect(page.getByText("Guardamos su plan y creamos la cuota de este mes.").filter({ visible: true }).first()).toBeVisible();
  expect(await uno("select q.monto from cuotas q join alumnas a on a.id = q.alumna_id where a.nombre = 'Zoe Prueba'")).toBe(9000);
});

test("la parte del mes cuenta desde hoy", () => {
  expect(proporcional(31000, "2026-12-01")).toBe(31000);
  expect(proporcional(31000, "2026-12-22")).toBe(10000);
  expect(proporcional(28000, "2027-02-28")).toBe(1000);
  expect(proporcional(1000, "2026-12-31")).toBe(100);
});

test.describe("borrado definitivo", () => {
  test.beforeEach(async () => {
    await db.query("begin");
    await soy("duena@aljibe.test");
  });
  test.afterEach(() => db.query("rollback"));

  test("saca el nombre y los motivos del historial, sin tocar montos ni a otras alumnas", async () => {
    const q = await cuota("Nora V.");
    const nora = await uno("select alumna_id from cuotas where id = $1", [q]);
    await db.query("select cargar_pago($1, 1000, hoy(), 'efectivo')", [q]);
    await db.query("select anular_pago((select id from pagos where cuota_id = $1 and anulado is null limit 1), 'Nora pagó mal')", [q]);
    await db.query("select cambiar_cuota($1, 60000, 'Arreglo con Nora')", [q]);
    // Primero se borra: a una alumna activa no se le saca el nombre.
    await falla("select olvidar_alumna($1)", [nora], /No encontramos/);
    await db.query("select borrar_alumna($1)", [nora]);
    const resto = "select md5(string_agg(a::text, '' order by id)) from alumnas a where id <> $1";
    const cuentas = "select (select sum(monto) from cuotas) || ' ' || (select sum(monto) from pagos) || ' ' || (select count(*) from lugares)";
    const [antes, plata] = [await uno(resto, [nora]), await uno(cuentas)];
    for (const mail of ["belen@aljibe.test", "duena@zaguan.test"]) {
      await soy(mail);
      await falla("select olvidar_alumna($1)", [nora], /./);
    }
    await soy("duena@aljibe.test");
    await db.query("select olvidar_alumna($1)", [nora]);
    expect(await uno("select nombre from alumnas where id = $1", [nora])).toBe("Alumna borrada");
    expect(await uno("select count(*)::int from pagos p join cuotas c on c.id = p.cuota_id where c.alumna_id = $1 and p.motivo like '%Nora%'", [nora])).toBe(0);
    expect(await uno("select count(*)::int from cambios_cuota k join cuotas c on c.id = k.cuota_id where c.alumna_id = $1 and k.motivo like '%Nora%'", [nora])).toBe(0);
    expect(await uno(resto, [nora])).toBe(antes);
    expect(await uno(cuentas)).toBe(plata);
    await falla("select olvidar_alumna($1)", [nora], /ya no está/);
  });
});

test("el resumen del mes coincide con Cuotas y con las clases dadas, y la profe no lo ve", async ({ page, browser }) => {
  const entrar = async (p: Page, mail: string) => {
    await p.goto("/ingresar");
    await p.getByLabel("Mail").fill(mail);
    await p.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
    await p.getByRole("button", { name: "Ingresar" }).click();
    await expect(p).toHaveURL(/panel\/hoy/);
  };
  await entrar(page, "duena@aljibe.test");
  await page.goto("/panel/cuotas");
  const cobrado = (await page.getByText(/^Cobraste/).innerText()).match(/\$\s?[\d.]+\d/)![0];
  await page.getByRole("link", { name: "Ver el resumen del mes" }).click();
  await expect(page.getByRole("region", { name: "Cuotas" })).toContainText(`Cobraste ${cobrado}`);
  // El mes pasado siempre tiene clases ya dadas.
  await page.getByRole("link", { name: "Anterior" }).click();
  const admin = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await admin.connect();
  const { rows: [{ n }] } = await admin.query(`select count(*)::int as n from clases c join estudios e on e.id = c.estudio_id where e.slug = 'estudio-aljibe' and c.cancelada is null
    and date_trunc('month', c.inicio at time zone 'America/Argentina/Buenos_Aires') = date_trunc('month', hoy()::timestamp) - interval '1 month'`);
  await admin.end();
  expect(n).toBeGreaterThan(0);
  await expect(page.locator(".numeros div").first()).toContainText(String(n));
  const profe = await (await browser.newContext()).newPage();
  await entrar(profe, "belen@aljibe.test");
  await profe.goto("/panel/resumen");
  await expect(profe.getByText("No encontramos esta página")).toBeVisible();
  await expect(profe.getByText("Cobraste")).toHaveCount(0);
  await profe.context().close();
});
