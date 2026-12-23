// Estudios, personas y teléfonos ficticios. Las fechas se calculan desde la semana actual.
import { hashPassword } from "better-auth/crypto";

const ZONA = "America/Argentina/Buenos_Aires";
const SEMANAS_ATRAS = 4;
const SEMANAS_ADELANTE = 4;
const SEMANAS_DE_HISTORIA = 30;

// [día, hora, profe, camas]. "+Ana" recupera; "-" libre; "-Ana" es fija y avisó que falta esta semana.
const ALJIBE = {
  slug: "estudio-aljibe",
  nombre: "Estudio Aljibe",
  gente: [
    ["duena", "Marcela", "duena@aljibe.test"],
    ["profe", "Romina", "romina@aljibe.test"],
    ["profe", "Belén", "belen@aljibe.test"],
    ["profe", "Tomás", "tomas@aljibe.test"],
  ],
  feriado: 5,
  clases: [
    [1, 8, "Romina", "Paula G., Inés R., Lucía B., Marta S., Nora V., Elsa D."],
    [1, 9, "Romina", "Carla N., Sol M., Vera T., Julia P., -, -"],
    [1, 10, "Romina", "Ema L., Rita C., -Alma F., Dora Q., Mica O., Gala H."],
    [1, 17, "Belén", "Flor A., Cata I., -Juli W., Pilar Z., +Sofía E., -"],
    [1, 18, "Belén", "Mora K., Lola J., Abril U., Clara Y., Olivia X., +Nina R."],
    [1, 19, "Belén", "Delfina S., Luz P., Guada M., -Renata C., Agus T., Vicky L."],
    [1, 20, "Belén", "Maia B., Jose F., -, Ámbar G., -, -"],
    [2, 8, "Tomás", "Irene A., Silvia M., Pía D., -, Ana L., Bea R."],
    [2, 9, "Tomás", "Celia N., Olga P., Rosa T., Mirta S., Lidia C., Elena V."],
    [2, 17, "Belén", "Tami Q., Luli O., -, Euge H., Cami Z., +Alma F."],
    [2, 18, "Belén", "Majo I., Dani E., Sabri W., Romi K., Noe J., Vale U."],
    [2, 19, "Belén", "Kari Y., -Meli X., Gise B., -, Lau F., Pato G."],
    [3, 8, "Romina", "Paula G., Inés R., Lucía B., -Marta S., Nora V., Elsa D."],
    [3, 9, "Romina", "Carla N., Sol M., Vera T., Julia P., -, -"],
    [3, 10, "Romina", "Ema L., Rita C., Alma F., Dora Q., Mica O., Gala H."],
    [3, 17, "Belén", "Flor A., Cata I., Juli W., Pilar Z., -, -"],
    [3, 18, "Tomás", "Mora K., Lola J., Abril U., Clara Y., Olivia X., -"],
    [3, 19, "Belén", "Delfina S., Luz P., Guada M., Renata C., Agus T., Vicky L."],
    [3, 20, "Belén", "Maia B., Jose F., +Meli X., Ámbar G., -, -"],
    [4, 8, "Tomás", "Irene A., Silvia M., Pía D., -, Ana L., Bea R."],
    [4, 9, "Tomás", "Celia N., Olga P., Rosa T., Mirta S., Lidia C., Elena V."],
    [5, 9, "Romina", "Carla N., Sol M., Vera T., Julia P., Ema L., -"],
    [5, 10, "Romina", "Rita C., Dora Q., Mica O., Gala H., -, -"],
    [5, 18, "Belén", "Mora K., Lola J., Abril U., Clara Y., Olivia X., -"],
    [6, 9, "Tomás", "Ivana P., Mechi S., -, -, Caro D., Tina L."],
    [6, 10, "Tomás", "Fede R., Lara N., Uma V., Zoe T., Bruna C., Isa M."],
    [6, 11, "Tomás", "Gabi H., -, Ceci O., -, Flopi Q., -"],
  ],
  pagina: {
    descripcion: "Clases de reformer en grupos chicos, con seis camas. Venís siempre en tu mismo horario, y si un día faltás con aviso, la recuperás.",
    direccion: "Calle Inventada 1234, Ciudad de Ejemplo",
    whatsapp: "+5491100009999",
    color: "#2b4c8c",
  },
  // Falta de hace cuatro semanas: es la que está por vencer.
  faltaVieja: { alumna: "Vera T.", dia: 3 },
  enPausa: "Olga P.",
};

const ZAGUAN = {
  slug: "estudio-zaguan",
  nombre: "Estudio Zaguán",
  gente: [["duena", "Graciela", "duena@zaguan.test"]],
  clases: [
    [1, 9, "Graciela", "Zulma A., Yanina B., -, Ximena C."],
    [4, 18, "Graciela", "Wanda D., -, Zulma A., -"],
  ],
};

// Sin clave, usa las cuentas que ya existen: así se reinicia la demo.
export async function cargarInventados(db, clave) {
  const uno = async (sql, datos) => (await db.query(sql, datos)).rows[0]?.id;
  const contrasena = clave && (await hashPassword(clave));
  let telefono = 0;

  for (const e of [ALJIBE, ZAGUAN]) {
    const estudio = await uno("insert into estudios (slug, nombre) values ($1, $2) returning id", [e.slug, e.nombre]);

    const profes = {};
    for (const [rol, nombre, mail] of e.gente) {
      const usuario = !clave ? await uno(`select "id" from auth."user" where "email" = $1`, [mail]) : await uno(
        `insert into auth."user" ("id", "name", "email", "emailVerified") values (gen_random_uuid(), $1, $2, true) returning id`,
        [nombre, mail],
      );
      if (clave) await db.query(
        `insert into auth."account" ("id", "accountId", "providerId", "userId", "password", "updatedAt")
         values (gen_random_uuid(), $1, 'credential', $1, $2, now())`,
        [usuario, contrasena],
      );
      profes[nombre] = await uno(
        "insert into miembros (estudio_id, usuario_id, rol, nombre) values ($1, $2, $3, $4) returning id",
        [estudio, usuario, rol, nombre],
      );
    }

    const alumnas = {};
    const alumna = async (nombre) => {
      if (alumnas[nombre]) return alumnas[nombre];
      const id = await uno("insert into alumnas (estudio_id, nombre) values ($1, $2) returning id", [estudio, nombre]);
      telefono += 1;
      await db.query("insert into contactos (alumna_id, estudio_id, telefono) values ($1, $2, $3)", [
        id, estudio, `+549110000${String(telefono).padStart(4, "0")}`,
      ]);
      return (alumnas[nombre] = id);
    };

    for (const [dia, hora, profe, texto] of e.clases) {
      const camas = texto.split(", ").map((t) => ({
        nombre: t.replace(/^[+-]/, ""),
        recupera: t[0] === "+",
        falta: t.length > 1 && t[0] === "-",
      }));
      const horario = await uno(
        "insert into horarios (estudio_id, dia, hora, profe_id, cupo) values ($1, $2, make_time($3, 0, 0), $4, $5) returning id",
        [estudio, dia, hora, profes[profe], camas.length],
      );
      for (const [i, c] of camas.entries()) {
        if (!c.nombre || c.recupera) continue;
        await db.query("insert into fijas (estudio_id, horario_id, alumna_id, cama) values ($1, $2, $3, $4)", [
          estudio, horario, await alumna(c.nombre), i + 1,
        ]);
      }

      for (let semana = -SEMANAS_ATRAS; semana <= SEMANAS_ADELANTE; semana++) {
        const clase = await uno(
          `insert into clases (estudio_id, horario_id, inicio, profe_id, cupo, cancelada)
           values ($1, $2, (date_trunc('week', now() at time zone $3) + make_interval(days => $4, hours => $5)) at time zone $3, $6, $7, $8)
           returning id`,
          [estudio, horario, ZONA, semana * 7 + dia - 1, hora, profes[profe], camas.length,
            semana === 0 && dia === e.feriado ? "Feriado" : null],
        );
        await db.query(
          `insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo)
           select estudio_id, $1, alumna_id, cama, 'fija' from fijas where horario_id = $2`,
          [clase, horario],
        );
        const faltan = semana === 0 ? camas.filter((c) => c.falta).map((c) => c.nombre) : [];
        if (semana === -SEMANAS_ATRAS && e.faltaVieja?.dia === dia && camas.some((c) => c.nombre === e.faltaVieja.alumna))
          faltan.push(e.faltaVieja.alumna);
        for (const nombre of faltan)
          await db.query(
            `with l as (
               update lugares set falta_avisada = c.inicio - interval '3 days', a_tiempo = true from clases c
               where c.id = clase_id and clase_id = $1 and alumna_id = $2
               returning lugares.*, c.inicio)
             insert into recuperaciones (estudio_id, alumna_id, lugar_id, vence)
             select estudio_id, alumna_id, id, (inicio at time zone $3)::date + 30 from l`,
            [clase, await alumna(nombre), ZONA],
          );
        if (semana !== 0) continue;
        for (const [i, c] of camas.entries()) {
          if (!c.recupera) continue;
          const quien = await alumna(c.nombre);
          const lugar = await uno(
            "insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo) values ($1, $2, $3, $4, 'recupera') returning id",
            [estudio, clase, quien, i + 1],
          );
          const usada = await db.query(
            "update recuperaciones set usada_en = $1 where alumna_id = $2 and usada_en is null", [lugar, quien]);
          if (!usada.rowCount)
            await db.query(
              `insert into recuperaciones (estudio_id, alumna_id, usada_en, vence)
               values ($1, $2, $3, (now() at time zone $4)::date + 20)`,
              [estudio, quien, lugar, ZONA],
            );
          await db.query("update lugares set recuperacion_id = r.id from recuperaciones r where r.usada_en = lugares.id and lugares.id = $1", [lugar]);
        }
      }
    }

    // Meses anteriores, para que las alumnas tengan historia. Cada tanto alguna faltó sin aviso.
    await db.query(
      `insert into clases (estudio_id, horario_id, inicio, profe_id, cupo)
       select c.estudio_id, c.horario_id, ((c.inicio at time zone $2) - n * interval '1 week') at time zone $2, c.profe_id, c.cupo
       from (select horario_id, min(inicio) as inicio from clases where estudio_id = $1 group by 1) x
       join clases c using (horario_id, inicio) cross join generate_series(1, $3::int) n`, [estudio, ZONA, SEMANAS_DE_HISTORIA]);
    await db.query(
      `insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, falta_avisada, a_tiempo)
       select f.estudio_id, c.id, f.alumna_id, f.cama, 'fija', case when x.falta then c.inicio end, case when x.falta then false end
       from clases c join fijas f using (horario_id)
       cross join lateral (select (extract(week from c.inicio)::int + f.cama * 2) % 13 = 0 as falta) x
       where c.estudio_id = $1 and not exists (select from lugares l where l.clase_id = c.id)`, [estudio]);

    // Desde acá, como la dueña: usa las mismas funciones que la app.
    await db.query(`select set_config('app.usuario', usuario_id, true) from miembros where id = $1`, [profes[e.gente[0][1]]]);
    if (e.enPausa) await db.query("select pausar_alumna($1, hoy(), hoy() + 20)", [alumnas[e.enPausa]]);

    // La mayoría pagó, algunas pagaron una parte y otras nada. Una debe también el mes anterior.
    if (e.pagina)
      await db.query("select guardar_pagina(true, $1, $2, $3, $4, true)", [
        e.pagina.descripcion, e.pagina.direccion, e.pagina.whatsapp, e.pagina.color,
      ]);
    const planes = [];
    for (const [nombre, veces, precio] of [["1 vez por semana", 1, 48000], ["2 veces por semana", 2, 72000], ["3 veces por semana o más", 3, 90000]])
      planes.push((await db.query("select guardar_plan(null, $1, null, $2, $3) as id", [nombre, veces, precio])).rows[0].id);
    await db.query("select poner_plan(alumna_id, ($1::uuid[])[least(count(*), 3)], null) from fijas where estudio_id = $2 group by alumna_id", [planes, estudio]);
    if (e.pagina) {
      // Una con plan por mes: no tiene lugar fijo, reserva donde haya.
      const plan = (await db.query("select guardar_plan(null, '8 clases por mes', 'Reservás donde haya lugar.', null, 78000, 8) as id")).rows[0].id;
      await db.query("insert into alumnas (estudio_id, nombre) values ($1, 'Renata G.')", [estudio]);
      await db.query("select poner_plan(id, $1, null) from alumnas where nombre = 'Renata G.' and estudio_id = $2", [plan, estudio]);
    }
    if (e.pagina) {
      await db.query("select guardar_plan(null, 'Pase libre', null, null, 110000, 999)");
      for (const [nombre, n, precio, dias] of [["1 clase suelta", 1, 14000, 30], ["5 clases sueltas", 5, 62000, 60]])
        await db.query("select guardar_plan(null, $1, null, null, $2, null, $3, $4)", [nombre, precio, n, dias]);
    }
    await db.query("select cobrar_pausa(true)");
    if (e.pagina) {
      await db.query("select mostrar_lugares(true)");
      await db.query("select guardar_prueba(true, 'Dura 50 minutos y sale $8.000. Si después te anotás, te la descontamos.')");
      for (const [pregunta, respuesta] of [
        ["¿Tengo que tener experiencia?", "No. Las clases son de hasta seis personas y la profe adapta cada ejercicio."],
        ["¿Qué tengo que llevar?", "Ropa cómoda, medias antideslizantes y agua."],
        ["¿Qué pasa si no puedo ir a una clase?", "Avisás con 12 horas o más y la recuperás en otro horario con lugar."],
      ]) await db.query("select guardar_pregunta(null, $1, $2)", [pregunta, respuesta]);
      await db.query("select guardar_que_llevar('Ropa cómoda, medias antideslizantes y agua. Llegá cinco minutos antes.')");
      await db.query("select agregar_novedad('Sumamos medias antideslizantes para la venta. Preguntanos en recepción.', hoy() + 14)");
      for (const [nombre, frase] of [["Belén", "Doy clases tranquilas, con mucha atención a la postura."], ["Tomás", "Me gusta trabajar fuerza y equilibrio, a tu ritmo."]])
        await db.query("select guardar_ficha_profe(id, $2, null, false) from miembros where estudio_id = $3 and nombre = $1", [nombre, frase, estudio]);
    }
    if (e.pagina) await db.query("select guardar_plan_alumna(true, 'estudio.aljibe.demo')");
    await db.query("select crear_cuotas(date_trunc('month', hoy()::timestamp)::date)");
    await db.query("update cuotas set vence = mes + 9 where estudio_id = $1", [estudio]);
    for (const [i, id] of Object.values(alumnas).entries()) {
      if (i === 4)
        await db.query(
          `insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan)
           select estudio_id, alumna_id, m, base, monto, m + 9, plan
           from cuotas, lateral (select (mes - interval '1 month')::date as m) x where alumna_id = $1`, [id]);
      // Marta es la alumna de la demo: ve también lo que pagó antes.
      if (id === alumnas["Marta S."])
        await db.query(
          `insert into cuotas (estudio_id, alumna_id, mes, base, monto, vence, plan)
           select estudio_id, alumna_id, m, base, monto, m + 9, plan
           from cuotas, generate_series(1, 5) n, lateral (select (mes - make_interval(months => n))::date as m) x where alumna_id = $1`, [id]);
      if (i % 9 !== 4)
        await db.query(
          `insert into pagos (estudio_id, cuota_id, monto, fecha, medio, cargado_por)
           select estudio_id, id, case when $2 then 20000 else monto end, least(mes + 4, hoy()), $3, mi_id() from cuotas where alumna_id = $1`,
          [id, i % 9 === 7, i % 2 ? "efectivo" : "transferencia"],
        );
    }
  }
}

// Una vez por día, en hora argentina, deja la demo como nueva. Si entran dos a la vez, la segunda espera y ya lo encuentra hecho.
export async function reiniciarSiToca(db) {
  await db.query("begin");
  try {
    await db.query("select pg_advisory_xact_lock(7)");
    const { rowCount } = await db.query("select from demo where dia < hoy()");
    if (rowCount) {
      await db.query("select vaciar_demo()");
      await db.query('delete from auth."session" where "expiresAt" < now()');
      await cargarInventados(db);
      await db.query("update demo set dia = hoy()");
    }
    await db.query("commit");
    return Boolean(rowCount);
  } catch (error) {
    await db.query("rollback").catch(() => {});
    throw error;
  }
}
