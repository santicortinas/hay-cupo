import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { enlaceWhatsApp } from "../lib/formato";

// Corre como administrador para poder mover los relojes de los datos, pero las funciones miran quién es por app.usuario.
// Cada prueba se deshace al terminar.
let db: Client;
const ids: Record<string, string> = {};
const url = () => process.env.BASE_ADMIN_URL;

test.beforeAll(async () => {
  db = new Client({ connectionString: url() });
  await db.connect();
  for (const { id, email } of (await db.query(`select id, email from auth."user"`)).rows) ids[email] = id;
});
test.afterAll(() => db.end());
test.beforeEach(async () => {
  await db.query("begin");
  await soy("duena@aljibe.test");
  await db.query("select asegurar_clases()");
});
test.afterEach(() => db.query("rollback"));

const soy = (mail: string, con = db) => con.query("select set_config('app.usuario', $1, true)", [ids[mail]]);
const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
const alumna = (nombre: string) => uno("select id from alumnas where nombre = $1", [nombre]);
const falla = async (sql: string, datos: unknown[], mensaje: RegExp) => {
  await db.query("savepoint s");
  await expect(db.query(sql, datos)).rejects.toThrow(mensaje);
  await db.query("rollback to s");
};
/** Clase del lunes a las 9 (Romina; camas 5 y 6 libres) dentro de n semanas. */
const lunes9 = (n: number) =>
  uno(`select c.id from clases c join horarios h on h.id = c.horario_id
       where h.estudio_id = mi_estudio() and h.dia = 1 and h.hora = '09:00'
         and dia_de(c.inicio) = date_trunc('week', hoy()::timestamp)::date + $1::int * 7`, [n]);
const lugar = (clase: string, nombre: string) =>
  uno("select l.id from lugares l join alumnas a on a.id = l.alumna_id where l.clase_id = $1 and a.nombre = $2", [clase, nombre]);
/** Avisó tantas horas antes de la clase. La clase se corre para que el aviso no quede en el futuro. */
const faltaCon = async (clase: string, nombre: string, horas: number) => {
  await db.query("update clases set inicio = date_trunc('minute', now()) + make_interval(hours => $2) where id = $1", [clase, horas]);
  return uno("select cargar_falta($1, null, false)", [await lugar(clase, nombre)]);
};
const recuperacion = (nombre: string, vence: string) =>
  uno(`insert into recuperaciones (estudio_id, alumna_id, vence) select estudio_id, id, ${vence} from alumnas where nombre = $1 returning id`, [nombre]);
const usada = (r: string) => uno("select usada_en from recuperaciones where id = $1", [r]);

test("avisar con 12 horas da una recuperación; con menos, no, pero la cama se libera igual", async () => {
  const [a, b] = [await lunes9(1), await lunes9(2)];
  const r = await faltaCon(a, "Sol M.", 13);
  expect(await uno("select r.vence = dia_de(c.inicio) + 30 from recuperaciones r, clases c where r.id = $1 and c.id = $2", [r, a])).toBe(true);
  expect(await faltaCon(b, "Sol M.", 11)).toBeNull();
  expect(await uno("select count(*)::int from recuperaciones r join lugares l on l.id = r.lugar_id where l.clase_id = $1", [b])).toBe(0);
  for (const c of [a, b])
    expect(await uno("select count(*)::int from lugares where clase_id = $1 and falta_avisada is null", [c])).toBe(3);
});

test("la regla del aviso es la de cada estudio y no cambia las faltas viejas", async () => {
  const [a, b] = [await lunes9(1), await lunes9(2)];
  expect(await faltaCon(a, "Sol M.", 13)).not.toBeNull();
  await db.query("select guardar_reglas(24, 10, 1)");
  expect(await uno("select a_tiempo from lugares where id = $1", [await lugar(a, "Sol M.")])).toBe(true);
  expect(await faltaCon(b, "Sol M.", 14)).toBeNull();
  await falla("select guardar_reglas(-1, 30, 2)", [], /0 a 168/);
});

test("cuenta la hora en que avisó y no la hora en que se carga, y queda el registro de la corrección", async () => {
  const c = await lunes9(1);
  expect(await faltaCon(c, "Vera T.", 5)).toBeNull();
  const l = await lugar(c, "Vera T.");
  const local = "(now() - interval '1 day') at time zone 'America/Argentina/Buenos_Aires'";
  expect(await uno(`select cargar_falta($1, (${local})::timestamp, false)`, [l])).not.toBeNull();
  expect(await uno("select cargar_falta($1, null, false)", [l])).toBeNull();
  const { rows } = await db.query("select que, miembro_id = mi_id() as yo from cambios where clase_id = $1 order by id", [c]);
  expect(rows).toEqual([
    { que: "Falta cargada", yo: true }, { que: "Aviso corregido", yo: true }, { que: "Aviso corregido", yo: true },
  ]);
  await falla("select cargar_falta($1, now()::timestamp + interval '1 day', false)", [l], /futuro/);
  await falla("select cargar_falta($1, null, true)", [l], /todavía no empezó/);
});

test("una falta nueva no pisa el aviso que ya estaba: solo se cambia corrigiéndolo", async () => {
  const c = await lunes9(1);
  const l = await lugar(c, "Vera T.");
  expect(await uno("select cargar_falta($1, (now() - interval '1 day')::timestamp, false, false)", [l])).not.toBeNull();
  await falla("select cargar_falta($1, null, false, false)", [l], /ya estaba cargada y no la cambiamos/);
  expect(await uno("select a_tiempo from lugares where id = $1", [l])).toBe(true);
  expect(await uno("select count(*)::int from recuperaciones where lugar_id = $1", [l])).toBe(1);
  expect(await uno("select cargar_falta($1, null, false, true)", [l])).not.toBeUndefined();
});

test("quien no avisó no recupera, y pasada una semana ya no se toca", async () => {
  const c = await lunes9(1);
  const l = await lugar(c, "Vera T.");
  await db.query("update clases set inicio = now() - interval '2 hours' where id = $1", [c]);
  expect(await uno("select cargar_falta($1, null, true)", [l])).toBeNull();
  await db.query("update clases set inicio = now() - interval '8 days' where id = $1", [c]);
  await falla("select quitar_falta($1)", [l], /más de una semana/);
});

test("quitar la falta devuelve la cama, pero si otra ya la tomó no se le quita", async () => {
  const c = await lunes9(1);
  const l = await lugar(c, "Sol M.");
  await faltaCon(c, "Sol M.", 30);
  expect(await uno("select asignar($1, $2, 2)", [await recuperacion("Paula G.", "hoy() + 60"), c])).toBe(2);
  // Hay otras camas libres, pero la fija no se mueve: su turno ya está cubierto y conserva la recuperación.
  await falla("select quitar_falta($1)", [l], /ya lo cubrió otra alumna/);
  expect(await uno("select count(*)::int from recuperaciones where lugar_id = $1", [l])).toBe(1);
  await db.query("select quitar_recuperacion($1)", [await lugar(c, "Paula G.")]);
  expect(await uno("select quitar_falta($1)", [l])).toBe(2);
  expect(await uno("select count(*)::int from recuperaciones where lugar_id = $1", [l])).toBe(0);
});

test("no se puede corregir una falta cuya recuperación ya se reservó", async () => {
  const [a, b] = [await lunes9(1), await lunes9(2)];
  const r = await faltaCon(a, "Sol M.", 30);
  const martes = await uno(`select id from clases c where estudio_id = mi_estudio() and inicio > now() + interval '1 day' and dia_de(inicio) < hoy() + 28
    and traba((select r from recuperaciones r where id = $1), c) is null order by inicio limit 1`, [r]);
  await db.query("select asignar($1, $2, null)", [r, martes]);
  const l = await lugar(a, "Sol M.");
  await falla("select quitar_falta($1)", [l], /otra clase reservada/);
  await soy("romina@aljibe.test");
  await falla("select quitar_falta($1)", [l], /la dueña/);
  expect(b).toBeTruthy();
});

test("quien falta a una recuperación la conserva si avisó a tiempo y la pierde si no", async () => {
  const c = await lunes9(1);
  const r = await recuperacion("Paula G.", "hoy() + 60");
  await db.query("select asignar($1, $2, null)", [r, c]);
  const l = await lugar(c, "Paula G.");
  expect(await faltaCon(c, "Paula G.", 30)).toBe(r);
  expect(await usada(r)).toBeNull();
  // Con otra hora de aviso: si es la misma, vale lo que ya se había decidido.
  await db.query("update lugares set falta_avisada = falta_avisada - interval '1 hour' where id = $1", [l]);
  await db.query("update clases set inicio = now() + interval '5 hours' where id = $1", [c]);
  expect(await uno("select cargar_falta($1, null, false)", [l])).toBeNull();
  expect(await usada(r)).toBe(l);
});

test("el máximo por mes frena, pero no cuenta lo que canceló el estudio", async () => {
  await db.query("select guardar_reglas(12, 30, 1)");
  // Dos clases del mismo mes: se eligen por fecha para que dé igual qué día corre la prueba.
  const { rows } = await db.query(
    `select (array_agg(c.id order by c.inicio)) as ids from clases c where c.estudio_id = mi_estudio() and c.inicio > now() and c.cancelada is null
       and (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) < c.cupo
       and not exists (select from lugares l join alumnas a on a.id = l.alumna_id where l.clase_id = c.id and a.nombre = 'Paula G.')
     group by date_trunc('month', dia_de(c.inicio)::timestamp) having count(*) >= 2 order by 1 limit 1`);
  const [a, b] = rows[0].ids;
  await db.query("select asignar($1, $2, null)", [await recuperacion("Paula G.", "hoy() + 90"), a]);
  const otra = await recuperacion("Paula G.", "hoy() + 90");
  await falla("select asignar($1, $2, null)", [otra, b], /máximo/);
  await db.query("update recuperaciones set por_cancelacion = true where id = $1", [otra]);
  expect(await uno("select asignar($1, $2, null)", [otra, b])).toBeGreaterThan(0);
});

test("una recuperación no se usa vencida, dos veces, en pausa ni en su propia clase", async () => {
  const [a, b] = [await lunes9(1), await lunes9(2)];
  const corta = await recuperacion("Paula G.", "(select dia_de(inicio) from clases where id = '" + a + "')");
  await falla("select asignar($1, $2, null)", [corta, b], /vence antes/);
  await db.query("select asignar($1, $2, null)", [corta, a]);
  await falla("select asignar($1, $2, null)", [corta, a], /ya se usó/);
  const vera = await recuperacion("Vera T.", "hoy() + 60");
  await falla("select asignar($1, $2, null)", [vera, b], /ya está anotada/);
  const ines = await recuperacion("Inés R.", "hoy() + 60");
  await falla("select asignar($1, $2, 1)", [ines, b], /se acaba de ocupar/);
  await db.query("select pausar_alumna($1, hoy(), hoy() + 28)", [await alumna("Inés R.")]);
  await falla("select asignar($1, $2, null)", [ines, b], /en pausa/);
});

test("si vence un día sin clases, pasa al siguiente día con clases", async () => {
  // Como Vera: vence un viernes que después resulta feriado. El sábado hay clases.
  const viernes = "date_trunc('week', hoy()::timestamp)::date + 18";
  const vence = () => uno(`select vence_real(mi_estudio(), ${viernes}) - (${viernes})`);
  expect(await vence()).toBe(0);
  await db.query(`select cancelar_dia(${viernes}, 'Feriado')`);
  expect(await vence()).toBe(1);
  await db.query(`select cancelar_dia(${viernes} + 1, 'Feriado')`);
  // Domingo no abre: lunes.
  expect(await vence()).toBe(3);
  const r = await recuperacion("Paula G.", viernes);
  const lunes = await lunes9(3);
  expect(await uno("select asignar($1, $2, null)", [r, lunes])).toBe(5);
  await db.query("select quitar_recuperacion($1)", [await lugar(lunes, "Paula G.")]);
  await db.query(`select reabrir_dia(${viernes})`);
  await falla("select asignar($1, $2, null)", [r, lunes], /vence antes/);
});

test("la alumna fija que estaba afuera vuelve a su clase apenas se libera la cama", async () => {
  const c = await lunes9(2);
  await db.query("delete from lugares where id = $1", [await lugar(c, "Sol M.")]);
  const cama = await uno("select f.cama from fijas f join clases c on c.horario_id = f.horario_id where c.id = $1 and f.alumna_id = $2", [c, await alumna("Sol M.")]);
  await db.query("select asignar($1, $2, $3)", [await recuperacion("Paula G.", "hoy() + 60"), c, cama]);
  await db.query("select cargar_falta($1, null, false)", [await lugar(c, "Paula G.")]);
  expect(await uno("select cama from lugares where id = $1", [await lugar(c, "Sol M.")])).toBe(cama);
});

test("darle turno fijo donde ya venía a recuperar no le gasta la recuperación", async () => {
  const c = await lunes9(2);
  const r = await recuperacion("Paula G.", "hoy() + 60");
  await db.query("select asignar($1, $2, 5)", [r, c]);
  await db.query("select poner_fija(horario_id, 6, $2) from clases where id = $1", [c, await alumna("Paula G.")]);
  expect(await usada(r)).toBeNull();
  expect((await db.query("select tipo, cama, recuperacion_id from lugares where id = $1", [await lugar(c, "Paula G.")])).rows)
    .toEqual([{ tipo: "fija", cama: 6, recuperacion_id: null }]);
});

/** Un miércoles 5:15 vacío, de tres camas, con sus clases en orden y en qué semana del mes cae cada una. */
const nuevo = async () => {
  const h = await uno("select crear_horario(3, '05:15', id, 3) from miembros where estudio_id = mi_estudio() and activo limit 1");
  const clases = (await db.query("select id, (extract(day from dia_de(inicio))::int + 6) / 7 as n from clases where horario_id = $1 order by inicio", [h])).rows as { id: string; n: number }[];
  return { h, clases };
};
const quienes = async (c: string) =>
  (await db.query("select l.cama || ':' || a.nombre as x from lugares l join alumnas a on a.id = l.alumna_id where l.clase_id = $1 and l.falta_avisada is null order by l.cama", [c])).rows.map((r) => r.x);
const suelta = async (nombre: string, c: string, cama: number) => uno("select asignar($1, $2, $3)", [await recuperacion(nombre, "hoy() + 90"), c, cama]);

test("al dar una cama fija, la suelta se corre a otra; si no hay, arranca igual y ese día le queda una clase", async () => {
  const { h, clases } = await nuevo();
  await suelta("Paula G.", clases[1].id, 2);
  expect(await uno("select poner_fija($1, 2, $2)", [h, await alumna("Sol M.")])).toBe(1);
  expect(await quienes(clases[1].id)).toEqual(["1:Paula G.", "2:Sol M."]);
  for (const c of clases) expect(await quienes(c.id)).toContain("2:Sol M.");
  await suelta("Inés R.", clases[1].id, 3);
  const lucia = await alumna("Lucía B.");
  const dia = async (n: number) => uno("select dia_de(inicio)::text from clases where id = $1", [clases[n].id]);
  const suyas = () => uno("select count(*)::int from recuperaciones r join lugares l on l.id = r.lugar_id join clases c on c.id = l.clase_id where c.horario_id = $1 and l.alumna_id = $2 and r.sin_tope", [h, lucia]);
  // La segunda semana está completa: no se le quita el lugar a nadie.
  expect(await uno("select dar_fija($1, 3, $2)", [h, lucia])).toEqual({ corridas: 0, llenas: [await dia(1)], quedaron: 1, arranca: await dia(0) });
  expect(await quienes(clases[1].id)).toEqual(["1:Paula G.", "2:Sol M.", "3:Inés R."]);
  for (const c of clases.filter((_, i) => i !== 1)) expect(await quienes(c.id)).toContain("3:Lucía B.");
  expect(await suyas()).toBe(1);
  // Si se le saca el turno, esa clase tampoco le queda.
  await db.query("select sacar_fija($1, $2)", [h, lucia]);
  expect(await suyas()).toBe(0);
  // Con la primera completa, arranca la semana siguiente.
  await db.query("update lugares set clase_id = $1 where clase_id = $2 and alumna_id = $3 and tipo = 'recupera'", [clases[0].id, clases[1].id, await alumna("Inés R.")]);
  await suelta("Paula G.", clases[0].id, 1);
  expect(await uno("select dar_fija($1, 3, $2)", [h, lucia])).toEqual({ corridas: 0, llenas: [await dia(0)], quedaron: 1, arranca: await dia(1) });
});

test("dos quincenales comparten la cama, la quinta semana queda libre y nadie más entra fija", async () => {
  const { h, clases } = await nuevo();
  await db.query("select poner_fija($1, 2, $2, 1)", [h, await alumna("Sol M.")]);
  await falla("select poner_fija($1, 2, $2)", [h, await alumna("Inés R.")], /ya tiene alumna fija/);
  await falla("select poner_fija($1, 2, $2, 1)", [h, await alumna("Inés R.")], /ya tiene alumna fija/);
  await falla("select poner_fija($1, 2, $2, 3)", [h, await alumna("Inés R.")], /qué semanas/);
  await db.query("select poner_fija($1, 2, $2, 2)", [h, await alumna("Paula G.")]);
  for (const c of clases) expect(await quienes(c.id)).toEqual(c.n === 5 ? [] : [c.n % 2 ? "2:Sol M." : "2:Paula G."]);
  // Al mudarlo de día siguen viniendo en sus semanas.
  await db.query("select cambiar_horario($1, 7, '05:15', (select profe_id from horarios where id = $1), 3)", [h]);
  const mudadas = (await db.query("select id, (extract(day from dia_de(inicio))::int + 6) / 7 as n from clases where horario_id = $1 and inicio > now() and extract(isodow from dia_de(inicio)) = 7", [h])).rows;
  expect(mudadas.length).toBeGreaterThan(4);
  for (const c of mudadas) expect(await quienes(c.id)).toEqual(c.n === 5 ? [] : [c.n % 2 ? "2:Sol M." : "2:Paula G."]);
});

test("si vuelve antes de la pausa recupera los días que nadie tomó, y dice cuáles ya están cubiertos", async () => {
  const { h, clases } = await nuevo();
  const sol = await alumna("Sol M.");
  await db.query("select poner_fija($1, 1, $2)", [h, sol]);
  await db.query("select pausar_alumna($1, hoy(), hoy() + 60)", [sol]);
  // Sin elegir cama, la suelta deja para el final la de la fija que no viene.
  expect(await uno("select asignar($1, $2, null)", [await recuperacion("Inés R.", "hoy() + 90"), clases[2].id])).toBe(2);
  await suelta("Paula G.", clases[1].id, 1);
  const dia = await uno("select to_char(dia_de(inicio), 'DD/MM') from clases where id = $1", [clases[1].id]);
  expect(await uno("select cambiar_vuelta($1, hoy())", [sol])).toBe(dia);
  expect(await quienes(clases[1].id)).toEqual(["1:Paula G."]);
  expect(await quienes(clases[2].id)).toEqual(["1:Sol M.", "2:Inés R."]);
  // Por el día cubierto, una clase para otro lugar. No cuenta para el máximo del mes.
  const dada = "select r.id from recuperaciones r join lugares l on l.id = r.lugar_id where l.cubierta and l.alumna_id = $1";
  expect((await db.query(dada, [sol])).rows).toHaveLength(1);
  expect(await uno(dada.replace("r.id", "r.sin_tope"), [sol])).toBe(true);
  await db.query("savepoint usada");
  const otro = await uno("select crear_horario(4, '05:45', id, 1) from miembros where estudio_id = mi_estudio() and activo limit 1");
  await db.query("select asignar($1, (select id from clases where horario_id = $2 order by inicio limit 1), null)", [await uno(dada, [sol]), otro]);
  await db.query("rollback to usada");
  // Si alarga la pausa, no la conserva; si la corta de nuevo, no se duplica.
  await db.query("select pausar_alumna($1, hoy(), hoy() + 60)", [sol]);
  expect((await db.query(dada, [sol])).rows).toHaveLength(0);
  await db.query("select cambiar_vuelta($1, hoy() + 1)", [sol]);
  await db.query("select cambiar_vuelta($1, hoy())", [sol]);
  expect((await db.query(dada, [sol])).rows).toHaveLength(1);
});

test("si el vencimiento se corrió por un feriado y cae en la pausa, también se congela", async () => {
  const viernes = "date_trunc('week', hoy()::timestamp)::date + 18";
  const r = await recuperacion("Paula G.", viernes);
  await db.query(`select cancelar_dia(${viernes}, 'Feriado')`);
  await db.query(`select pausar_alumna($1, ${viernes} + 1, ${viernes} + 11)`, [await alumna("Paula G.")]);
  expect(await uno(`select vence - (${viernes}) from recuperaciones where id = $1`, [r])).toBe(11);
});

test("solo la dueña de ese estudio puede preguntar si una recuperación sirve en una clase", async () => {
  const datos = [await recuperacion("Paula G.", "hoy() + 60"), await lunes9(2)];
  const puede = () => uno("select puede_recuperar($1, $2)", datos);
  expect(await puede()).toBe(true);
  await soy("belen@aljibe.test");
  expect(await puede()).toBe(false);
  await db.query("select set_config('app.usuario', '', true)");
  expect(await puede()).toBe(false);
});

test("corregir sin cambiar la hora no aplica la regla nueva", async () => {
  const c = await lunes9(2);
  const r = await faltaCon(c, "Sol M.", 13);
  await db.query("select guardar_reglas(24, 30, 2)");
  const l = await lugar(c, "Sol M.");
  await db.query("select cargar_falta(id, falta_avisada at time zone 'America/Argentina/Buenos_Aires', false) from lugares where id = $1", [l]);
  expect(await uno("select a_tiempo from lugares where id = $1", [l])).toBe(true);
  expect(await uno("select count(*)::int from recuperaciones where id = $1", [r])).toBe(1);
});

test("si la clase se cancela y se vuelve a abrir, quien avisó tarde a su recuperación la vuelve a perder", async () => {
  const c = await lunes9(2);
  const r = await recuperacion("Paula G.", "hoy() + 60");
  await db.query("select asignar($1, $2, null)", [r, c]);
  await faltaCon(c, "Paula G.", 3);
  await db.query("select cancelar_clase($1, 'Corte de luz')", [c]);
  expect(await usada(r)).toBeNull();
  await db.query("select reabrir_clase($1)", [c]);
  expect(await usada(r)).not.toBeNull();
});

test("una pausa suelta la recuperación reservada y queda en el registro, una sola vez", async () => {
  const [a, b] = [await lunes9(2), await lunes9(4)];
  const anotadas = (c: string) => uno("select count(*)::int from cambios where clase_id = $1 and que = 'Recuperación quitada'", [c]);
  await db.query("select asignar($1, $2, null)", [await recuperacion("Paula G.", "hoy() + 60"), a]);
  await db.query("select pausar_alumna($1, hoy(), hoy() + 21)", [await alumna("Paula G.")]);
  expect(await anotadas(a)).toBe(1);
  await db.query("select asignar($1, $2, null)", [await recuperacion("Elsa D.", "hoy() + 60"), b]);
  await db.query("select quitar_recuperacion($1)", [await lugar(b, "Elsa D.")]);
  expect(await anotadas(b)).toBe(1);
});

test("más allá de las clases cargadas, el vencimiento usa los días del horario", async () => {
  const domingo = "date_trunc('week', hoy()::timestamp)::date + 7 * 20 + 6";
  expect(await uno(`select vence_real(mi_estudio(), ${domingo}) - (${domingo})`)).toBe(1);
});

test("cancelar un día cancela todas sus clases, y volver a abrirlo deja todo como estaba", async () => {
  const dia = "date_trunc('week', hoy()::timestamp)::date + 15";
  const foto = () => uno(`select json_agg(json_build_array(l.clase_id, l.alumna_id, l.cama) order by l.clase_id, l.cama) from lugares l
    join clases c on c.id = l.clase_id where c.estudio_id = mi_estudio() and dia_de(c.inicio) = ${dia} and c.cancelada is null`);
  const antes = await foto();
  const total = await uno("select count(*)::int from recuperaciones");
  expect(await uno(`select cancelar_dia(${dia}, 'Feriado')`)).toBe(antes.length);
  expect(await foto()).toBeNull();
  await db.query(`select reabrir_dia(${dia})`);
  expect(await foto()).toEqual(antes);
  expect(await uno("select count(*)::int from recuperaciones")).toBe(total);
  await falla("select cancelar_dia(hoy() - 3, 'Feriado')", [], /no quedan clases/);
});

test("mover un horario muda sus clases sin duplicarlas y suelta a quien recuperaba", async () => {
  const c = await lunes9(2);
  const h = await uno("select horario_id from clases where id = $1", [c]);
  const r = await recuperacion("Paula G.", "hoy() + 60");
  await db.query("select asignar($1, $2, null)", [r, c]);
  const romina = await uno("select id from miembros where nombre = 'Romina'");
  expect(await uno("select cambiar_horario($1, 2, '10:30', $2, 6)", [h, romina])).toBe(1);
  expect(await usada(r)).toBeNull();
  expect(await uno("select to_char(inicio at time zone 'America/Argentina/Buenos_Aires', 'ID HH24:MI') from clases where id = $1", [c])).toBe("2 10:30");
  expect(await uno("select count(*)::int from lugares where clase_id = $1", [c])).toBe(4);
  expect(await uno(`select max(n)::int from (select count(*) n from clases where horario_id = $1
    group by date_trunc('week', inicio at time zone 'America/Argentina/Buenos_Aires')) x`, [h])).toBe(1);
  await falla("select cambiar_horario($1, 1, '08:00', $2, 6)", [h, romina], /Ya hay una clase/);
});

test("borrar una alumna libera lo que viene, borra su teléfono y conserva la historia", async () => {
  const vera = await alumna("Vera T.");
  await db.query("select borrar_alumna($1)", [vera]);
  expect(await uno("select count(*)::int from lugares l join clases c on c.id = l.clase_id where l.alumna_id = $1 and c.inicio > now()", [vera])).toBe(0);
  expect(await uno("select count(*)::int from lugares where alumna_id = $1", [vera])).toBeGreaterThan(0);
  expect(await uno("select count(*)::int from cuotas where alumna_id = $1", [vera])).toBeGreaterThan(0);
  for (const t of ["contactos", "fijas", "recuperaciones"])
    expect(await uno(`select count(*)::int from ${t} where alumna_id = $1`, [vera]), t).toBe(0);
  const h = await uno("select horario_id from clases where id = $1", [await lunes9(2)]);
  await falla("select poner_fija($1, 5, $2)", [h, vera], /borrada/);
  // El nombre queda libre, y una alumna sin historia se borra del todo.
  const nueva = await uno("select guardar_alumna(null, 'Vera T.', null)");
  await db.query("select borrar_alumna($1)", [nueva]);
  expect(await uno("select count(*)::int from alumnas where id = $1", [nueva])).toBe(0);
});

test("la profe carga y corrige faltas solo en sus clases, sin enterarse de la recuperación", async () => {
  const c = await lunes9(1);
  const l = await lugar(c, "Sol M.");
  await soy("belen@aljibe.test");
  await falla("select cargar_falta($1, null, false)", [l], /No encontramos/);
  await falla("select quitar_falta($1)", [l], /No encontramos/);
  await soy("duena@zaguan.test");
  await falla("select cargar_falta($1, null, false)", [l], /No encontramos/);
  await soy("romina@aljibe.test");
  expect(await faltaCon(c, "Sol M.", 30)).toBeNull();
  expect(await uno("select count(*)::int from recuperaciones where lugar_id = $1", [l])).toBe(1);
  expect(await uno("select quitar_falta($1)", [l])).toBe(2);
  const r = await recuperacion("Paula G.", "hoy() + 60");
  await falla("select asignar($1, $2, null)", [r, c], /Solo la dueña/);
  await falla("select cancelar_dia(hoy() + 7, 'x')", [], /Solo la dueña/);
  await falla("select guardar_reglas(1, 1, 1)", [], /Solo la dueña/);
  await falla("select agregar_profe('x', 'x')", [], /Solo la dueña/);
});

test("si la clase se cancela, quien había avisado tarde también gana una recuperación", async () => {
  const c = await lunes9(1);
  await faltaCon(c, "Sol M.", 5);
  expect(await uno("select cancelar_clase($1, 'Corte de luz')", [c])).toBe(4);
  await db.query("select reabrir_clase($1)", [c]);
  expect(await uno("select count(*)::int from recuperaciones r join lugares l on l.id = r.lugar_id where l.clase_id = $1", [c])).toBe(0);
  expect(await uno("select count(*)::int from lugares where clase_id = $1 and falta_avisada is null", [c])).toBe(3);
});

test("no se saca a una profe con clases a cargo", async () => {
  const belen = await uno("select id from miembros where nombre = 'Belén'");
  await falla("select sacar_profe($1)", [belen], /clases a cargo/);
  await falla("select sacar_profe(mi_id())", [], /No encontramos/);
});

test("una recuperación perdida por avisar tarde no vuelve al entrar en pausa", async () => {
  const c = await lunes9(1);
  const r = await recuperacion("Paula G.", "hoy() + 60");
  await db.query("select asignar($1, $2, null)", [r, c]);
  const l = await lugar(c, "Paula G.");
  await faltaCon(c, "Paula G.", 5);
  await db.query("select pausar_alumna($1, hoy(), hoy() + 28)", [await alumna("Paula G.")]);
  expect(await usada(r)).toBe(l);
  await falla("select quitar_falta($1)", [l], /en pausa/);
});

test("dar de baja un horario no esconde un feriado ni borra el registro de cambios", async () => {
  const [a, b] = [await lunes9(1), await lunes9(2)];
  await db.query("select cancelar_clase($1, 'Feriado')", [a]);
  await db.query("select asignar($1, $2, null)", [await recuperacion("Paula G.", "hoy() + 60"), b]);
  // Dice cuántas recuperaban ahí, y en el registro queda que entró y que salió.
  expect(await uno("select terminar_horario(horario_id) from clases where id = $1", [a])).toBe(1);
  expect(await uno("select cancelada from clases where id = $1", [a])).toBe("Feriado");
  expect(await uno("select count(*)::int from cambios where clase_id = $1", [b])).toBe(2);
});

test("dos personas reservan la última cama a la vez: entra una sola", async () => {
  // Acá no alcanza una transacción que se deshace: hacen falta dos conexiones de la app y datos guardados de verdad.
  await db.query("rollback");
  const c = await (async () => {
    await db.query("begin");
    await soy("duena@aljibe.test");
    await db.query("select asegurar_clases()");
    const id = await lunes9(4);
    await uno("select asignar($1, $2, null)", [await recuperacion("Elsa D.", "hoy() + 60"), id]);
    return id;
  })();
  const nombres = ["Paula G.", "Inés R.", "Lucía B.", "Marta S.", "Nora V."];
  const recs = [];
  for (const n of nombres) recs.push(await recuperacion(n, "hoy() + 60"));
  await db.query("commit");
  try {
    for (let vuelta = 0; vuelta < 5; vuelta++) {
      const resultados = await Promise.all(recs.map(async (r) => {
        const con = new Client({ connectionString: process.env.BASE_APP_URL });
        await con.connect();
        try {
          await con.query("begin");
          await soy("duena@aljibe.test", con);
          await con.query("select asignar($1, $2, null)", [r, c]);
          await con.query("commit");
          return "entró";
        } catch (e) {
          return (e as Error).message;
        } finally {
          await con.end();
        }
      }));
      expect(resultados.filter((x) => x === "entró")).toHaveLength(1);
      expect(resultados.filter((x) => /No quedan camas/.test(x))).toHaveLength(4);
      expect(await uno("select count(*)::int from lugares where clase_id = $1 and falta_avisada is null", [c])).toBe(6);
      await db.query("begin");
      await soy("duena@aljibe.test");
      await db.query("select quitar_recuperacion(l.id) from lugares l join recuperaciones r on r.usada_en = l.id where r.id = any($1)", [recs]);
      await db.query("commit");
    }
  } finally {
    await db.query("begin");
    await soy("duena@aljibe.test");
    await db.query("select quitar_recuperacion(id) from lugares where clase_id = $1 and tipo = 'recupera'", [c]);
    await db.query("delete from recuperaciones where lugar_id is null and usada_en is null and vence = hoy() + 60");
    await db.query("delete from cambios where clase_id = $1", [c]);
    await db.query("commit");
    await db.query("begin");
  }
});

test("el mensaje de WhatsApp dice hasta cuándo y qué lugares hay", () => {
  const opcion = { clase: "x", fecha: "2026-12-22", hora: "09:00", profe: "Tomás", libres: 1 };
  const leer = (u: string) => decodeURIComponent(u.split("text=")[1]);
  const base = { nombre: "Vera T.", vence: "2026-12-26", cancelada: null };
  const u = enlaceWhatsApp("+5491100000001", { ...base, opciones: [opcion] });
  expect(u.startsWith("https://wa.me/5491100000001?text=")).toBe(true);
  expect(leer(u)).toBe("Hola Vera! Tenés una clase para recuperar hasta el sábado 26 de diciembre.\nHay lugar en:\n- martes 22 de diciembre, 09:00, con Tomás\n¿Cuál preferís?");
  expect(leer(enlaceWhatsApp("+5491100000001", { ...base, cancelada: "2026-12-25", opciones: [] })))
    .toContain("Cancelamos la clase del viernes 25 de diciembre, así que tenés una clase para recuperar");
});
