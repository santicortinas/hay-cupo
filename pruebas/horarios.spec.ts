import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { normalizarTelefono } from "../lib/formato";

// Cada prueba corre con el usuario de la app dentro de una transacción que se deshace.
let app: Client;
let admin: Client;
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  admin = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  app = new Client({ connectionString: process.env.BASE_APP_URL });
  await Promise.all([admin.connect(), app.connect()]);
  for (const { id, email } of (await admin.query(`select id, email from auth."user"`)).rows) ids[email] = id;
  // Sin esto, la primera pantalla que abra otra prueba crearía las clases a mitad de camino.
  await app.query("begin");
  await soy("duena@aljibe.test");
  await app.query("select asegurar_clases()");
  await app.query("commit");
});
test.afterAll(() => Promise.all([admin.end(), app.end()]));
test.beforeEach(async () => {
  await app.query("begin");
  await soy("duena@aljibe.test");
});
test.afterEach(() => app.query("rollback"));

const soy = (mail: string) => app.query("select set_config('app.usuario', $1, true)", [ids[mail]]);
const uno = async (sql: string, datos: unknown[] = []) => Object.values((await app.query(sql, datos)).rows[0] ?? {})[0];
const alumna = (nombre: string) => uno("select id from alumnas where nombre = $1", [nombre]);
const profe = (nombre: string) => uno("select id from miembros where nombre = $1", [nombre]);
const horario = (dia: number, hora: string) => uno("select id from horarios where dia = $1 and hora = $2 and activo", [dia, hora]);
/** La clase de ese horario dentro de n semanas: n = 2 es siempre futura y sin faltas inventadas. */
const clase = (h: unknown, n = 2) =>
  uno("select id from clases where horario_id = $1 and dia_de(inicio) >= date_trunc('week', hoy())::date + $2::int * 7 order by inicio limit 1", [h, n]);
const falla = async (sql: string, datos: unknown[], mensaje: RegExp) => {
  await app.query("savepoint s");
  await expect(app.query(sql, datos)).rejects.toThrow(mensaje);
  await app.query("rollback to s");
};
const ocupantes = async (c: unknown) =>
  (await app.query("select a.nombre from lugares l join alumnas a on a.id = l.alumna_id where clase_id = $1 and falta_avisada is null order by cama", [c]))
    .rows.map((r) => r.nombre);
const LUNES_9 = [1, "09:00"] as const;

test("un horario nuevo crea sus clases y la alumna fija queda en su cama", async () => {
  const h = await uno("select crear_horario(3, '12:30', $1, 4)", [await profe("Romina")]);
  expect(await uno("select count(*)::int from clases where horario_id = $1", [h])).toBeGreaterThanOrEqual(8);
  expect(await uno("select poner_fija($1, 2, $2)", [h, await alumna("Paula G.")])).toBe(0);
  expect(await ocupantes(await clase(h))).toEqual(["Paula G."]);
  await falla("select poner_fija($1, 2, $2)", [h, await alumna("Inés R.")], /ya tiene alumna fija/);
  await falla("select poner_fija($1, 5, $2)", [h, await alumna("Inés R.")], /no existe/);
  await falla("select crear_horario(3, '12:30', $1, 4)", [await profe("Belén")], /Ya hay una clase/);
});

test("liberar una cama fija la libera en todas las clases que vienen", async () => {
  const h = await horario(...LUNES_9);
  await app.query("select sacar_fija($1, $2)", [h, await alumna("Sol M.")]);
  expect(await ocupantes(await clase(h))).toEqual(["Carla N.", "Vera T.", "Julia P."]);
});

test("cambiar un horario respeta a la reemplazante de una fecha y no saca camas ocupadas", async () => {
  const h = await horario(...LUNES_9);
  const c = await clase(h);
  await app.query("select cambiar_profe($1, $2)", [c, await profe("Tomás")]);
  await falla("select cambiar_horario($1, 1, '09:00', $2, 3)", [h, await profe("Belén")], /La cama 4 está ocupada/);
  await app.query("select cambiar_horario($1, 1, '09:00', $2, 4)", [h, await profe("Belén")]);
  const { rows } = await app.query("select profe_id, cupo from clases where id in ($1, $2) order by inicio", [c, await clase(h, 3)]);
  expect(rows).toEqual([{ profe_id: await profe("Tomás"), cupo: 4 }, { profe_id: await profe("Belén"), cupo: 4 }]);
});

test("la profe reemplazante ve esa clase y la otra deja de verla", async () => {
  const c = await clase(await horario(...LUNES_9));
  await app.query("select cambiar_profe($1, $2)", [c, await profe("Belén")]);
  await soy("belen@aljibe.test");
  expect(await ocupantes(c)).toContain("Carla N.");
  await soy("romina@aljibe.test");
  expect(await uno("select count(*)::int from clases where id = $1", [c])).toBe(0);
});

test("cancelar una clase da una recuperación a cada fija, y volver a abrirla la quita", async () => {
  const c = await clase(await horario(...LUNES_9));
  const dadas = "select count(*)::int from recuperaciones r join lugares l on l.id = r.lugar_id where l.clase_id = $1";
  expect(await uno("select cancelar_clase($1, 'Corte de luz')", [c])).toBe(4);
  expect(await uno(dadas, [c])).toBe(4);
  expect(await uno("select bool_and(r.vence = dia_de(c.inicio) + 30) from recuperaciones r join lugares l on l.id = r.lugar_id join clases c on c.id = l.clase_id where c.id = $1", [c])).toBe(true);
  await falla("select cancelar_clase($1, 'Otra vez')", [c], /ya estaba cancelada/);
  await app.query("select reabrir_clase($1)", [c]);
  expect(await uno(dadas, [c])).toBe(0);
  expect(await ocupantes(c)).toEqual(["Carla N.", "Sol M.", "Vera T.", "Julia P."]);
});

test("no se cancela ni se cambia una clase que ya pasó", async () => {
  const c = await uno("select id from clases where inicio < now() and cancelada is null limit 1");
  await falla("select cancelar_clase($1, 'Tarde')", [c], /ya empezó/);
  await falla("select cambiar_profe($1, $2)", [c, await profe("Belén")], /ya empezó/);
});

test("pausar libera sus camas, corre el vencimiento, y volver antes lo deshace", async () => {
  const vera = await alumna("Vera T.");
  const h = await horario(...LUNES_9);
  const vence = () => uno("select vence::text from recuperaciones where alumna_id = $1 and usada_en is null", [vera]);
  const antes = (await vence()) as string;
  const masDias = (n: number) => new Date(Date.parse(antes) + n * 86_400_000).toISOString().slice(0, 10);

  await app.query("select pausar_alumna($1, hoy(), hoy() + 21)", [vera]);
  expect(await vence()).toBe(masDias(21));
  expect(await ocupantes(await clase(h, 2))).not.toContain("Vera T.");
  expect(await ocupantes(await clase(h, 4))).toContain("Vera T.");
  expect(await uno("select count(*)::int from fijas where alumna_id = $1", [vera])).toBe(3);
  await falla("select pausar_alumna($1, hoy() + 40, hoy() + 50)", [vera], /ya tiene una pausa/);

  await app.query("select cambiar_vuelta($1, hoy() + 28)", [vera]);
  expect(await vence()).toBe(masDias(28));
  expect(await uno("select cambiar_vuelta($1, hoy())", [vera])).toBe(0);
  expect(await vence()).toBe(antes);
  expect(await ocupantes(await clase(h, 2))).toContain("Vera T.");
  expect(await uno("select count(*)::int from pausas where alumna_id = $1", [vera])).toBe(0);
});

test("la pausa rechaza fechas al revés, pasadas o de más de un año", async () => {
  const vera = await alumna("Vera T.");
  await falla("select pausar_alumna($1, hoy() - 1, hoy() + 5)", [vera], /hoy o más adelante/);
  await falla("select pausar_alumna($1, hoy() + 5, hoy() + 5)", [vera], /posterior/);
  await falla("select pausar_alumna($1, hoy(), hoy() + 400)", [vera], /un año/);
});

test("dar de baja un horario borra lo que viene y conserva lo que pasó", async () => {
  const h = await horario(...LUNES_9);
  const pasadas = "select count(*)::int from clases where horario_id = $1 and inicio <= now()";
  const antes = await uno(pasadas, [h]);
  await app.query("select terminar_horario($1)", [h]);
  expect(await uno("select count(*)::int from clases where horario_id = $1 and inicio > now()", [h])).toBe(0);
  expect(await uno(pasadas, [h])).toBe(antes);
  expect(await uno("select count(*)::int from fijas where horario_id = $1", [h])).toBe(0);
});

test("quien iba a recuperar no pierde su recuperación si se cancela, si pausa o si se da de baja el horario", async () => {
  // La reserva llega en la etapa 4: acá la carga el administrador, que después deshace todo.
  const db = admin;
  for (const cambio of [
    "select cancelar_clase($1, 'Feriado') where $2::uuid is not null and $3::uuid is not null",
    "select pausar_alumna($2, hoy(), hoy() + 30) where $1::uuid is not null and $3::uuid is not null",
    "select terminar_horario($3) where $1::uuid is not null and $2::uuid is not null",
  ]) {
    await db.query("begin");
    try {
      await db.query("select set_config('app.usuario', $1, true)", [ids["duena@aljibe.test"]]);
      const { h, c, a, e } = (await db.query(
        `select h.id h, c.id c, a.id a, c.estudio_id e from horarios h join clases c on c.horario_id = h.id, alumnas a
         where h.estudio_id = mi_estudio() and h.dia = 1 and h.hora = '09:00' and a.nombre = 'Paula G.'
           and c.inicio > now() + interval '8 days' order by c.inicio limit 1`)).rows[0];
      const l = (await db.query("insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) values ($1,$2,$3,5,'recupera') returning id", [e, c, a])).rows[0].id;
      const r = (await db.query("insert into recuperaciones (estudio_id, alumna_id, usada_en, vence) values ($1,$2,$3,hoy() + 60) returning id", [e, a, l])).rows[0].id;
      await db.query(cambio, [c, a, h]);
      expect((await db.query("select usada_en from recuperaciones where id = $1", [r])).rows, cambio).toEqual([{ usada_en: null }]);
      expect((await db.query("select from lugares where id = $1", [l])).rowCount, cambio).toBe(0);
    } finally {
      await db.query("rollback");
    }
  }
});

test("cancelar la clase de una recuperación ya congelada no le quita ni le duplica días", async () => {
  // Vencía a los 10 días (le quedan los 30 de la cancelación) o a los 90 (conserva los suyos), más 14 de pausa.
  for (const [vencia, base] of [[10, 30], [90, 90]]) {
    await admin.query("begin");
    try {
      await admin.query("select set_config('app.usuario', $1, true)", [ids["duena@aljibe.test"]]);
      const { c, a, e } = (await admin.query(
        `select c.id c, a.id a, c.estudio_id e from horarios h join clases c on c.horario_id = h.id, alumnas a
         where h.estudio_id = mi_estudio() and h.dia = 1 and h.hora = '09:00' and a.nombre = 'Paula G.'
           and dia_de(c.inicio) > hoy() order by c.inicio limit 1`)).rows[0];
      // La pausa empieza después de la clase. Se cuenta desde el día de la clase para que dé igual qué día corre la prueba.
      const r = (await admin.query(
        `insert into recuperaciones (estudio_id, alumna_id, vence) select $1, $2, dia_de(inicio) + $4::int from clases where id = $3 returning id`,
        [e, a, c, vencia])).rows[0].id;
      await admin.query("select pausar_alumna($1, dia_de(inicio) + 5, dia_de(inicio) + 19) from clases where id = $2", [a, c]);
      const l = (await admin.query("insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) values ($1,$2,$3,5,'recupera') returning id", [e, c, a])).rows[0].id;
      await admin.query("update recuperaciones set usada_en = $1 where id = $2", [l, r]);
      await admin.query("select cancelar_clase($1, 'Feriado')", [c]);
      const dias = async () => (await admin.query("select r.vence - dia_de(c.inicio) d from recuperaciones r, clases c where r.id = $1 and c.id = $2", [r, c])).rows[0].d;
      expect(await dias()).toBe(base + 14);
      await admin.query("select cambiar_vuelta($1, dia_de(inicio) + 5) from clases where id = $2", [a, c]);
      expect(await dias()).toBe(base);
    } finally {
      await admin.query("rollback");
    }
  }
});

test("una profe no puede cambiar nada, y otro estudio tampoco", async () => {
  const h = await horario(...LUNES_9);
  const c = await clase(h);
  const a = await alumna("Vera T.");
  const p = await profe("Romina");
  const cuota = await uno("select id from cuotas where alumna_id = $1", [a]);
  const pago = await uno("select id from pagos where cuota_id = $1", [cuota]);
  expect(cuota && pago).toBeTruthy();
  const cambios: [string, unknown[]][] = [
    ["select guardar_alumna($1, 'Otra', null)", [a]],
    ["select crear_horario(7, '08:00', $1, 6)", [p]],
    ["select cambiar_horario($1, 1, '09:00', $2, 6)", [h, p]],
    ["select terminar_horario($1)", [h]],
    ["select poner_fija($1, 5, $2)", [h, a]],
    ["select sacar_fija($1, $2)", [h, a]],
    ["select cancelar_clase($1, 'No')", [c]],
    ["select reabrir_clase($1)", [c]],
    ["select cambiar_profe($1, $2)", [c, p]],
    ["select pausar_alumna($1, hoy(), hoy() + 7)", [a]],
    ["select cambiar_vuelta($1, hoy())", [a]],
    ["select borrar_alumna($1)", [a]],
    ["select asignar($1, $1, null)", [c]],
    ["select quitar_recuperacion($1)", [c]],
    ["select cancelar_dia(hoy() + 1 - extract(isodow from hoy())::int + 13, 'No')", []],
    ["select reabrir_dia(hoy() + 14)", []],
    ["select sacar_profe($1)", [p]],
    ["select clave_provisoria($1)", [p]],
    ["select cargar_pago($1, 100, hoy(), 'efectivo')", [cuota]],
    ["select anular_pago($1, 'No')", [pago]],
    ["select cambiar_cuota($1, 1, 'No')", [cuota]],
  ];
  await soy("romina@aljibe.test");
  for (const [sql, datos] of cambios) await falla(sql, datos, /Solo la dueña/);
  await falla("select guardar_cobros(1, 1, 1, true)", [], /Solo la dueña/);
  await falla("select crear_cuotas(hoy())", [], /Solo la dueña/);
  await falla("select guardar_pagina(true, null, null, '+5491100000001', '#000000', true)", [], /Solo la dueña/);
  await falla("select guardar_logo(null)", [], /Solo la dueña/);
  await soy("duena@zaguan.test");
  for (const [sql, datos] of cambios) await falla(sql, datos, /No encontramos|Elegí la profe|ya no tiene cama|no se puede volver a abrir|no está en pausa|Ese día no|ya empezó o|clases a cargo/);
});

test("la app no puede ejecutar las piezas internas", async () => {
  for (const f of ["exigir_duena()", "completar(null)", "congelar(null)", "vaciar(null, null, null)", "sin_lugar(null)", "exigir_miembro()", "anotar(null, null, null)", "falta_usada()", "con_pausa(null, null, null)", "ajustar_cuotas(null)"])
    await falla(`select ${f}`, [], /permission denied/);
  const { rows } = await admin.query(
    `select proname from pg_proc p where pronamespace = 'public'::regnamespace and has_function_privilege('hc_auth', p.oid, 'execute')`);
  expect(rows).toEqual([]);
});

test("dos dueñas a la vez no ponen dos alumnas en la misma cama fija", async () => {
  const otra = new Client({ connectionString: process.env.BASE_APP_URL });
  await otra.connect();
  const h = await horario(...LUNES_9);
  const [a, b] = [await alumna("Paula G."), await alumna("Inés R.")];
  try {
    await otra.query("begin");
    await otra.query("select set_config('app.usuario', $1, true)", [ids["duena@aljibe.test"]]);
    await otra.query("select poner_fija($1, 5, $2)", [h, a]);
    const segunda = app.query("select poner_fija($1, 5, $2)", [h, b]).then(() => "entró", (e: Error) => e.message);
    await otra.query("commit");
    expect(await segunda).toMatch(/ya tiene alumna fija/);
  } finally {
    await app.query("rollback");
    await otra.query("begin");
    await otra.query("select set_config('app.usuario', $1, true)", [ids["duena@aljibe.test"]]);
    await otra.query("select sacar_fija($1, $2)", [h, a]);
    await otra.query("commit");
    await otra.end();
  }
});

test("los teléfonos se guardan como los pide WhatsApp", () => {
  for (const t of ["11 2345-6789", "011 2345 6789", "+54 9 11 2345-6789", "54 11 2345 6789"])
    expect(normalizarTelefono(t)).toBe("+5491123456789");
  expect(normalizarTelefono("+598 99 123 456")).toBe("+59899123456");
  for (const t of ["2345-6789", "15 2345-6789", "hola", "+54 11 2345"]) expect(normalizarTelefono(t)).toBeNull();
});
