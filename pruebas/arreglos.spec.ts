import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

// Lo que encontró la segunda auditoría y se ve en pantalla. Las reglas están en cuotas.spec.ts y por-mes.spec.ts.
let db: Client;
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
});
test.afterAll(() => db.end());
test.beforeEach(async () => {
  await db.query('delete from auth."rateLimit"');
});

async function ingresar(page: Page, mail = "duena@aljibe.test") {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill(mail);
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/panel\/hoy/);
}

test("una pantalla vieja de Ajustes no pisa el precio ni las reglas, y muestra lo último", async ({ page, context }) => {
  await ingresar(page);
  await page.goto("/panel/cuenta");
  const vieja = await context.newPage();
  await page.goto("/panel/planes");
  await vieja.goto("/panel/planes");
  const plan = async (p: Page) => {
    const fila = p.locator(".planes > li").first();
    await fila.locator("summary").first().click();
    return fila;
  };
  const [nueva, atrasada] = [await plan(page), await plan(vieja)];
  const precio = await nueva.getByLabel("Precio por mes").inputValue();
  await nueva.getByLabel("Precio por mes").fill("81.000");
  await nueva.getByRole("button", { name: "Guardar plan" }).click();
  await expect(page.getByText(/Guardamos el plan/)).toBeVisible();
  await atrasada.getByLabel("Descripción (opcional)").fill("Otra cosa");
  await atrasada.getByRole("button", { name: "Guardar plan" }).click();
  await expect(vieja.getByText(/Esto cambió en otra pantalla/)).toBeVisible();
  await expect(atrasada.getByLabel("Precio por mes")).toHaveValue(/81\.000/);
  // Con lo último a la vista, ahora sí guarda.
  await atrasada.getByLabel("Precio por mes").fill(precio);
  await atrasada.getByRole("button", { name: "Guardar plan" }).click();
  await expect(vieja.getByText(/Guardamos el plan/)).toBeVisible();

  await page.goto("/panel/cuenta");
  await vieja.goto("/panel/cuenta");
  await page.getByRole("region", { name: "Cancelar y recuperar" }).locator(".ajuste").click();
  await vieja.getByRole("region", { name: "Cancelar y recuperar" }).locator(".ajuste").click();
  await page.getByLabel("Cuántos días tienen para recuperar una clase").fill("1");
  await page.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(page.getByText(/Vence al día siguiente/)).toBeVisible();
  await vieja.getByLabel("Cuántas clases puede recuperar cada una por mes").fill("9");
  await vieja.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(vieja.getByText(/Esto cambió en otra pantalla/)).toBeVisible();
  await expect(vieja.getByLabel("Cuántos días tienen para recuperar una clase")).toHaveValue("1");
  await vieja.getByLabel("Cuántos días tienen para recuperar una clase").fill("30");
  await vieja.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(vieja.getByText(/Guardamos las reglas/)).toBeVisible();
});

test("sin internet, Salir y Crear invitación avisan y no se pierde la pantalla", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ingresar(page);
  await page.goto("/panel/alumnas");
  await page.getByRole("searchbox").fill("Paula G");
  await page.getByRole("button", { name: /Paula G\./ }).click();
  await page.getByRole("button", { name: /Darle acceso|Cambiar o quitar/ }).click();
  await context.setOffline(true);
  await page.getByRole("button", { name: /Crear invitación|Hacer otra invitación/ }).click();
  await expect(page.getByText(/No pudimos crear la invitación/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page.getByText(/No pudimos cerrar la sesión/)).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/ingresar/);
});

test("la contraseña nueva no puede ser la misma, y con la sesión vencida manda a ingresar", async ({ page, context }) => {
  await ingresar(page, "romina@aljibe.test");
  await page.goto("/panel/cuenta");
  const cambiar = async (nueva: string) => {
    await page.getByLabel("Contraseña actual").fill(process.env.CLAVE_INVENTADA!);
    await page.getByLabel("Contraseña nueva").fill(nueva);
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
  };
  await cambiar(process.env.CLAVE_INVENTADA!);
  await expect(page.getByText(/tiene que ser distinta/)).toBeVisible();
  await context.clearCookies();
  await cambiar("otra-clave-inventada");
  await expect(page).toHaveURL(/ingresar\?vencida/);
});

test("un estudio que trabaja solo por mes ve sus clases en Hoy, no la guía", async ({ page }) => {
  const zaguan = `(select m.estudio_id from miembros m join auth."user" u on u.id = m.usuario_id where u.email = 'duena@zaguan.test')`;
  const fijas = (await db.query(`delete from fijas where estudio_id = ${zaguan} returning *`)).rows;
  try {
    await ingresar(page, "duena@zaguan.test");
    await expect(page.getByText("Armá tu estudio en tres pasos")).toBeVisible();
    await db.query(`with p as (insert into planes (estudio_id, nombre, clases, precio) values (${zaguan}, 'Solo por mes', 8, 1000) returning id, estudio_id),
      a as (insert into alumnas (estudio_id, nombre) select estudio_id, 'Solo Por Mes' from p returning id)
      insert into planes_alumna (alumna_id, estudio_id, plan_id) select a.id, p.estudio_id, p.id from p, a`);
    await page.reload();
    await expect(page.getByText("Armá tu estudio en tres pasos")).toHaveCount(0);
  } finally {
    await db.query("delete from planes_alumna where plan_id in (select id from planes where nombre = 'Solo por mes')");
    await db.query("delete from alumnas where nombre = 'Solo Por Mes'");
    await db.query("delete from planes where nombre = 'Solo por mes'");
    for (const f of fijas) {
      const campos = Object.keys(f);
      await db.query(`insert into fijas (${campos.join(", ")}) values (${campos.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(f));
    }
  }
});

test("con tilde o minúscula, las alumnas van en su letra", async ({ page }) => {
  const { id, nombre } = (await db.query(
    "select a.id, a.nombre from alumnas a join estudios e on e.id = a.estudio_id where e.slug = 'estudio-aljibe' and a.activa order by a.nombre desc limit 1")).rows[0];
  await db.query("update alumnas set nombre = 'ágata Prueba' where id = $1", [id]);
  try {
    await ingresar(page);
    await page.goto("/panel/alumnas");
    await expect(page.getByRole("button", { name: /^ágata Prueba/ })).toBeVisible();
    const letra = await page.locator(".alumnas > li").evaluateAll((filas) => {
      const suya = filas.findIndex((f) => f.textContent!.includes("ágata Prueba"));
      return filas.slice(0, suya + 1).findLast((f) => f.querySelector(":scope > h2"))!.querySelector(":scope > h2")!.textContent;
    });
    expect(letra).toBe("A");
  } finally {
    await db.query("update alumnas set nombre = $2 where id = $1", [id, nombre]);
  }
});

test("con la letra al doble, la cabecera y Semana no se van de ancho", async ({ page }) => {
  await ingresar(page);
  for (const [ancho, ruta] of [[390, "/panel/hoy"], [1440, "/panel/semana"], [390, "/panel/cuenta"]] as const) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.goto(ruta);
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${ruta} a ${ancho}`).toBeLessThanOrEqual(0);
    if (ancho === 390) expect((await page.locator(".estudio strong").boundingBox())!.width).toBeGreaterThan(100);
  }
});

test("se borra para siempre el nombre de una alumna que ya no está", async ({ page }) => {
  await db.query("insert into alumnas (estudio_id, nombre, activa) select id, 'Olvido Prueba', false from estudios where slug = 'estudio-aljibe'");
  await ingresar(page);
  await page.goto("/panel/cuenta");
  const borradas = page.getByRole("region", { name: "Alumnas borradas" });
  await borradas.locator(".ajuste").click();
  const fila = borradas.locator("li", { hasText: "Olvido Prueba" });
  await fila.locator("summary").click();
  await expect(fila.getByText("No se puede deshacer", { exact: false })).toBeVisible();
  await fila.getByRole("button", { name: "Sí, borrar para siempre" }).click();
  await expect(page.getByText("Borramos su nombre del historial.").first()).toBeVisible();
  await expect(page.getByText("Olvido Prueba")).toHaveCount(0);
});

test("los motivos piden no escribir datos de salud", async ({ page }) => {
  await ingresar(page);
  await page.goto("/panel/semana");
  await page.getByRole("button", { name: "Cancelar un día" }).click();
  await page.locator("summary", { hasText: "Cancelar el día" }).click();
  await expect(page.getByText("No escribas datos de salud", { exact: false }).filter({ visible: true })).toBeVisible();
});

test.describe("reglas de la auditoría como clienta", () => {
  const uno = async (sql: string, datos: unknown[] = []) => Object.values((await db.query(sql, datos)).rows[0] ?? {})[0] as any;
  const falla = async (sql: string, datos: unknown[], mensaje: RegExp) => {
    await db.query("savepoint s");
    await expect(db.query(sql, datos)).rejects.toThrow(mensaje);
    await db.query("rollback to s");
  };
  test.beforeEach(async () => {
    await db.query("begin");
    await db.query(`select set_config('app.usuario', (select id from auth."user" where email = 'duena@aljibe.test'), true)`);
    await db.query("select asegurar_clases()");
  });
  test.afterEach(() => db.query("rollback"));

  test("un nombre igual sin tilde se rechaza, pero la ñ distingue", async () => {
    await db.query("select guardar_alumna(null, 'Zoé Peña', null)");
    await falla("select guardar_alumna(null, 'zoe peña', null)", [], /Ya hay una alumna con ese nombre/);
    await db.query("select guardar_alumna(null, 'Zoe Pena', null)");
  });

  test("repetir una pregunta o una foto no la duplica", async () => {
    await db.query("select guardar_pregunta(null, '¿Prueba repetida?', 'Sí')");
    await falla("select guardar_pregunta(null, '¿Prueba repetida?', 'Sí')", [], /ya está en tu página/);
    await db.query("delete from fotos");
    const foto = Buffer.from("ffd8ff00010203", "hex");
    await db.query("select agregar_foto($1)", [foto]);
    await falla("select agregar_foto($1)", [foto], /ya está en tu página/);
  });

  test("una pestaña vieja no pisa la página pública ni la clase de prueba", async () => {
    await db.query("select guardar_pagina(false, $1, null, null, '#2b4c8c', false)", ["Uno\ndos"]);
    expect(await uno("select sin_cambios('pagina', null, $1)", ["false|Uno\ndos|||#2b4c8c|false"])).toBe(true);
    await falla("select sin_cambios('pagina', null, $1)", ["false|Otra|||#2b4c8c|false"], /Esto cambió en otra pantalla/);
    await falla("select sin_cambios('prueba', null, 'cualquiera')", [], /Esto cambió en otra pantalla/);
    await db.query("delete from paginas where estudio_id = mi_estudio()");
    expect(await uno("select sin_cambios('pagina', null, 'false||||#2b4c8c|false')")).toBe(true);
    expect(await uno("select sin_cambios('prueba', null, 'false|')")).toBe(true);
  });

  test("si no se puede volver a abrir, dice por quién y dónde está", async () => {
    const { clase, alumna, nombre } = (await db.query(`select c.id as clase, a.id as alumna, a.nombre from clases c join lugares l on l.clase_id = c.id join alumnas a on a.id = l.alumna_id
      where c.estudio_id = mi_estudio() and c.cancelada is null and c.inicio > now() + interval '2 days' and l.tipo = 'fija' and l.falta_avisada is null and a.activa
        and not exists (select from recuperaciones r where r.alumna_id = a.id) order by c.inicio limit 1`)).rows[0];
    await db.query("select cancelar_clase($1, 'Prueba')", [clase]);
    const otra = await uno(`insert into clases (estudio_id, horario_id, inicio, profe_id, cupo) select estudio_id, horario_id, inicio + interval '37 minutes', profe_id, 5 from clases where id = $1 returning id`, [clase]);
    const r = await uno("select id from recuperaciones where alumna_id = $1 and usada_en is null", [alumna]);
    const l = await uno(`insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo, recuperacion_id) select estudio_id, id, $2, 1, 'recupera', $3 from clases where id = $1 returning id`, [otra, alumna, r]);
    await db.query("update recuperaciones set usada_en = $2 where id = $1", [r, l]);
    await falla("select reabrir_clase($1)", [clase], new RegExp(`No se puede volver a abrir la clase de las .+: ${nombre.replace(/\./g, "\\.")} ya reservó otra para recuperarla, el .+ Sacala de esa clase`));

    // Al cancelar esa otra, queda anotado que ella venía: así aparece para avisarle.
    await db.query("select cancelar_clase($1, 'Prueba')", [otra]);
    expect(await uno("select count(*)::int from cambios where clase_id = $1 and alumna_id = $2 and que = 'Recuperación suelta por cancelar la clase'", [otra, alumna])).toBe(1);
  });
});

test("una clase cancelada no ofrece camas y deja escribirle a cada alumna; la profe no ve teléfonos", async ({ page }) => {
  await ingresar(page);
  await page.goto("/panel/semana?semana=3");
  const { id, hora, profe } = (await db.query(`select c.id, to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI') as hora, u.email as profe
    from clases c join miembros m on m.id = c.profe_id join auth."user" u on u.id = m.usuario_id join estudios e on e.id = c.estudio_id
    where e.slug = 'estudio-aljibe' and u.email = 'belen@aljibe.test' and c.cancelada is null
      and c.inicio >= (date_trunc('week', hoy()::timestamp) + interval '21 days') at time zone 'America/Argentina/Buenos_Aires' and c.inicio < (date_trunc('week', hoy()::timestamp) + interval '26 days') at time zone 'America/Argentina/Buenos_Aires'
      and exists (select from lugares l join contactos t on t.alumna_id = l.alumna_id where l.clase_id = c.id)
      and (select count(*) from lugares l where l.clase_id = c.id) < c.cupo order by c.inicio limit 1`)).rows[0];
  expect(profe).toBe("belen@aljibe.test");
  await db.query("update clases set cancelada = 'Feriado' where id = $1", [id]);
  try {
    await page.reload();
    const boton = page.getByRole("button", { name: new RegExp(`${hora} .*Cancelada: Feriado`) }).first();
    await boton.click();
    const panel = page.getByRole("dialog");
    await expect(panel.getByRole("heading", { name: "Avisales que se canceló" })).toBeVisible();
    await expect(panel.getByRole("link", { name: /Escribirle a .+ por WhatsApp/ }).first()).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+\?text=Hola/);
    await expect(panel.getByText("Libre", { exact: true })).toHaveCount(0);

    await page.context().clearCookies();
    await ingresar(page, "belen@aljibe.test");
    const respuesta = await page.goto("/panel/semana?semana=3");
    expect(await respuesta!.text()).not.toMatch(/wa\.me|\+549/);
    await page.getByRole("button", { name: new RegExp(`${hora} .*Cancelada: Feriado`) }).first().click();
    await expect(page.getByRole("dialog").getByText("Libre", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("dialog").getByText("Avisales que se canceló")).toHaveCount(0);
  } finally {
    await db.query("update clases set cancelada = null where id = $1", [id]);
  }
});

test("las cuotas se leen con la letra al doble", async ({ page }) => {
  await ingresar(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/panel/cuotas");
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // Un nombre partido letra por letra queda angostísimo.
  expect((await page.locator(".cuotas .fila > *").filter({ visible: true }).first().boundingBox())!.width).toBeGreaterThan(110);
});

test("un mes viejo sin cuotas lo dice, y el ingreso explica qué hacer sin contraseña", async ({ page }) => {
  await page.goto("/ingresar");
  await expect(page.getByText(/¿Olvidaste tu contraseña\?/)).toBeVisible();
  await ingresar(page);
  await page.goto("/panel/cuotas?mes=-30");
  await expect(page.locator(".vacio")).toBeVisible();
});
