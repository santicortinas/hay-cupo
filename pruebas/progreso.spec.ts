import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

const huella = createHash("sha256").update("progreso").digest();

test.describe("progreso y plan", () => {
  let db: Client;
  let duena: string;
  let id: string;
  const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
  const soy = (u: string) => db.query("select set_config('app.usuario', $1, true)", [u]);
  const progreso = () => uno("select alumna_progreso()");
  const plan = () => uno("select alumna_plan()");
  /** Una clase suya a tantos días de hoy, a mediodía. Devuelve el lugar. */
  const clase = async (dias: string, extra: { falta?: boolean; cancelada?: boolean; tipo?: string } = {}) => {
    const c = await uno(
      `insert into clases (estudio_id, horario_id, inicio, profe_id, cupo, cancelada)
       select estudio_id, id, ${dias}, profe_id, cupo, $1 from horarios where estudio_id = mi_estudio() limit 1 returning id`,
      [extra.cancelada ? "Feriado" : null]);
    return uno(
      `insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, falta_avisada, a_tiempo)
       select mi_estudio(), $1, $2, 1, $3, case when $4 then now() end, case when $4 then true end returning id`,
      [c, id, extra.tipo ?? "fija", extra.falta ?? false]);
  };

  test.beforeAll(async () => {
    db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
    await db.connect();
    duena = await uno(`select id from auth."user" where email = 'duena@aljibe.test'`);
  });
  test.afterAll(() => db.end());
  test.beforeEach(async () => {
    await db.query("begin");
    await soy(duena);
    id = await uno("select guardar_alumna(null, 'Nueva Z.', null)");
    await db.query(`insert into auth."user" (id, name, email, "emailVerified") values ('u-nueva', 'Nueva', 'nueva@prueba.test', false)`);
    await db.query("select dar_acceso($1, $2)", [id, huella]);
    await db.query("select aceptar_invitacion($1, 'u-nueva')", [huella]);
  });
  test.afterEach(() => db.query("rollback"));

  test("la barra del mes baja al faltar, vuelve al recuperar y suma lo que viene de otro mes", async () => {
    // Dentro de este mes, sin depender de qué día es hoy: pasadas al principio, futuras al final.
    const inicio = "date_trunc('month', now())", fin = "date_trunc('month', now()) + interval '1 month'";
    const paso = await uno("select now() > date_trunc('month', now()) + interval '1 day'");
    test.skip(!paso, "el primer día del mes todavía no hay clases pasadas");
    await clase(`${inicio} + interval '4 hours'`);
    const falto = await clase(`${inicio} + interval '5 hours'`, { falta: true });
    await clase(`${inicio} + interval '6 hours'`, { cancelada: true });
    await clase(`${fin} - interval '4 hours'`);
    await soy("u-nueva");
    // La cancelada sin recuperación no cuenta.
    const estados = async () => (await progreso()).dias.map((d: any) => d.estado).sort();
    expect((await progreso()).mes).toEqual({ total: 3, anotadas: 2, hechas: 1 });
    expect(await estados()).toEqual(["anotada", "falta", "hecha"]);
    await soy(duena);
    const otra = await clase(`${inicio} + interval '7 hours'`, { tipo: "recupera" });
    await db.query("insert into recuperaciones (estudio_id, alumna_id, lugar_id, usada_en, vence) values (mi_estudio(), $1, $2, $3, hoy() + 9)", [id, falto, otra]);
    await soy("u-nueva");
    expect((await progreso()).mes).toEqual({ total: 3, anotadas: 3, hechas: 2 });
    expect(await estados()).toEqual(["anotada", "hecha", "hecha"]);
    // Una recuperación de otro mes, reservada para este.
    await soy(duena);
    const extra = await clase(`${fin} - interval '5 hours'`, { tipo: "recupera" });
    await db.query("insert into recuperaciones (estudio_id, alumna_id, usada_en, vence) values (mi_estudio(), $1, $2, hoy() + 9)", [id, extra]);
    await soy("u-nueva");
    expect((await progreso()).mes).toEqual({ total: 4, anotadas: 4, hechas: 2 });
    expect(await estados()).toEqual(["anotada", "anotada", "hecha", "hecha"]);
  });

  test("racha y logros: una semana sin clases no corta, una falta sí", async () => {
    const semanas = async (desde: number, hasta: number, extra = {}) => {
      for (let n = desde; n <= hasta; n++) await clase(`now() - interval '${n} weeks'`, extra);
    };
    await semanas(1, 3);
    await semanas(4, 4, { cancelada: true });
    await semanas(5, 6);
    await semanas(7, 7, { falta: true });
    await semanas(8, 12);
    await soy("u-nueva");
    const p = await progreso();
    expect(p).toMatchObject({ total: 10, racha: 5 });
    expect(p.hitos.map((h: any) => h.n)).toEqual([10]);
    expect(p.historial).toHaveLength(12);
  });

  test("ve solo su cuota, y nada si el estudio lo apaga", async () => {
    await db.query("insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence) values (mi_estudio(), $1, date_trunc('month', hoy()::timestamp), 48000, 48000, hoy() - 1)", [id]);
    await db.query("select cargar_pago((select id from cuotas where alumna_id = $1), 20000, hoy(), 'efectivo')", [id]);
    await db.query("select guardar_plan_alumna(true, 'mi.alias')");
    // Cambiar los precios no toca lo que ven las alumnas.
    await db.query("select poner_plan($1, guardar_plan(null, 'Especial', null, 1, 1000), null)", [id]);
    await db.query("select cobrar_pausa(true)");
    await soy("u-nueva");
    const p = await plan();
    expect(p).toMatchObject({ alias: "mi.alias" });
    expect(p.planes.filter((x: any) => x.suyo)).toEqual([{ nombre: "Especial", descripcion: null, precio: 1000, nuevo: null, sueltas: null, dias: null, suyo: true }]);
    expect(p.planes.length).toBe(await uno("select count(*)::int from planes p join alumnas a using (estudio_id) where a.id = $1 and p.activo and p.visible", [id]));
    expect(p.cuotas).toHaveLength(1);
    expect(p.cuotas[0]).toMatchObject({ monto: 48000, pagado: 20000, vencida: true });
    await soy(duena);
    await db.query("select guardar_plan_alumna(false, null)");
    await soy("u-nueva");
    expect(await plan()).toBeNull();
    expect((await progreso()).vePlan).toBe(false);
    await db.query("savepoint s");
    await expect(db.query("select guardar_plan_alumna(true, null)")).rejects.toThrow(/Solo la dueña/);
    await db.query("rollback to s");
    await soy("");
    await expect(db.query("select alumna_plan()")).rejects.toThrow(/ya no tiene acceso/);
  });

  test("un alias mal escrito no se guarda", async () => {
    await expect(db.query("select guardar_plan_alumna(true, 'con espacios no')")).rejects.toThrow(/Revisá el alias/);
  });
});
