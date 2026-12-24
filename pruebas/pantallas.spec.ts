import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

// Las pruebas ingresan muchas veces seguidas: sin esto las frena el límite de intentos.
test.beforeEach(async () => {
  const admin = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await admin.connect();
  await admin.query('delete from auth."rateLimit"');
  await admin.end();
});

async function ingresar(page: Page, mail: string, clave = process.env.CLAVE_INVENTADA!) {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill(mail);
  await page.getByLabel("Contraseña").fill(clave);
  await page.getByRole("button", { name: "Ingresar" }).click();
}

test("la dueña ingresa, abre una clase, la cierra con Escape y sale", async ({ page }) => {
  await ingresar(page, "duena@aljibe.test");
  await expect(page).toHaveURL(/panel\/hoy/);
  await page.getByRole("link", { name: "Semana" }).click();
  const clase = page.getByRole("button", { name: /08:00 Romina/ }).last();
  await clase.click();
  await expect(page.getByRole("dialog")).toContainText("Con Romina");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(clase).toBeFocused();
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/ingresar/);
  await page.goto("/panel/hoy");
  await expect(page).toHaveURL(/ingresar/);
});

test("la profe no tiene Cuotas ni recuperaciones en su menú", async ({ page }) => {
  await ingresar(page, "belen@aljibe.test");
  await expect(page.getByRole("link", { name: "Semana", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Cuotas" })).toHaveCount(0);
  await expect(page.getByText(/Para resolver|para recuperar|se le vence/i)).toHaveCount(0);
});

test("en celular, Hoy muestra la próxima clase con el salón, y abajo lo que hay para resolver", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await ingresar(page, "duena@aljibe.test");
  await expect(page.getByRole("heading", { name: "Para resolver" })).toBeVisible();
  const menu = (await page.getByRole("navigation", { name: "Principal" }).boundingBox())!;
  expect(menu.y + menu.height).toBe(812);
  await expect(page.getByRole("link", { name: /tienen? la cuota vencida/ })).toContainText("Faltan $");
  // Según la hora puede no quedar ninguna clase. Si queda, se ve entera sin bajar.
  const proxima = page.locator(".proxima");
  if (await proxima.count()) {
    await expect(proxima.locator(".salon > li").first()).toBeInViewport();
    await expect(proxima.locator(".salon > li")).toHaveCount(6);
  } else await expect(page.getByRole("link", { name: "Ver la semana" })).toBeVisible();
});

test("a quien se le vence una clase se le proponen lugares, con el mensaje listo y anotándola ahí mismo", async ({ page }) => {
  await ingresar(page, "duena@aljibe.test");
  const vera = page.locator(".propuesta").filter({ hasText: "A Vera T. se le vence una clase" });
  await expect(vera).toBeVisible();
  const enlace = await vera.getByRole("link", { name: "Ofrecérselos por WhatsApp" }).getAttribute("href");
  expect(decodeURIComponent(enlace!)).toMatch(/Hola Vera! Tenés una clase para recuperar hasta el .+Hay lugar en:/s);
  await vera.getByRole("button", { name: /^Anotar a Vera T\./ }).last().click();
  // Tocar un horario no anota a nadie: hay que confirmarlo.
  await expect(vera).toHaveCount(1);
  await page.getByRole("dialog").getByRole("button", { name: "Anotarla en esta clase" }).click();
  await expect(page.getByText(/Listo: Vera T\. viene el .+, en la cama \d/).filter({ visible: true }).first()).toBeVisible();
  await expect(vera).toHaveCount(0);
});

test("una contraseña equivocada avisa, y muchos intentos se frenan", async ({ page }) => {
  await ingresar(page, "duena@aljibe.test", "equivocada");
  await expect(page.getByRole("alert").filter({ hasText: "no coinciden" })).toBeVisible();
  const intento = () =>
    page.request.post("/api/auth/sign-in/email", {
      data: { email: "duena@aljibe.test", password: "equivocada" },
      headers: { origin: process.env.BETTER_AUTH_URL! },
    });
  const estados = [];
  for (let i = 0; i < 11; i++) estados.push((await intento()).status());
  expect(estados).toContain(429);
});

test("la dueña agrega una alumna, le da una cama, la pausa y vuelve a abrir una clase cancelada", async ({ page }) => {
  await ingresar(page, "duena@zaguan.test");
  await expect(page).toHaveURL(/panel\/hoy/);
  await page.goto("/panel/alumnas");
  await page.getByRole("button", { name: "Agregar alumna" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Nombre").fill("Zulma A.");
  await dialogo.getByRole("button", { name: "Guardar alumna" }).click();
  await expect(dialogo.getByRole("alert")).toContainText("Ya hay una alumna con ese nombre");
  // El error no borra lo escrito.
  await expect(dialogo.getByLabel("Nombre")).toHaveValue("Zulma A.");
  await dialogo.getByLabel("Nombre").fill("Quimey P.");
  await dialogo.getByRole("button", { name: "Guardar alumna" }).click();
  await expect(dialogo.getByRole("status").first()).toHaveText("Alumna agregada.");
  await page.keyboard.press("Escape");

  await page.goto("/panel/horarios");
  await page.getByRole("button", { name: /^Lunes/ }).click();
  const lunes = page.getByRole("region", { name: "Lunes" });
  await lunes.getByRole("button", { name: "Libre" }).click();
  await lunes.getByLabel("Alumna fija en la cama 3").selectOption({ label: "Quimey P." });
  await lunes.getByRole("button", { name: "Dejar como fija" }).click();
  await expect(page.getByText("Ya tiene su cama fija.")).toBeInViewport();
  await expect(lunes.getByRole("button", { name: "Quimey P." })).toBeVisible();

  await page.goto("/panel/semana?semana=2");
  const clase = page.getByRole("button", { name: /09:00 Graciela/ });
  await expect(clase).toContainText("Completa");
  await clase.click();
  await dialogo.getByText("Más opciones").click();
  await dialogo.getByText("Cancelar esta clase").click();
  await dialogo.getByLabel("Motivo").fill("Feriado");
  await dialogo.getByRole("button", { name: "Sí, cancelar la clase" }).click();
  await expect(dialogo.getByRole("status").first()).toHaveText("Clase cancelada. 4 alumnas tienen una clase para recuperar.");
  await expect(dialogo.getByRole("status").first()).toBeInViewport();
  await dialogo.getByRole("button", { name: "Volver a abrir la clase" }).click();
  await expect(dialogo.getByRole("status").first()).toHaveText(/^La clase está abierta de nuevo\. Si alguien venía a recuperar/);
  await page.keyboard.press("Escape");

  await page.goto("/panel/alumnas");
  await page.getByLabel("Buscar por nombre").fill("quimey");
  await page.getByRole("button", { name: /Quimey P\./ }).click();
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  const enUnMes = new Date(Date.parse(hoy) + 30 * 86_400_000).toISOString().slice(0, 10);
  await dialogo.getByRole("button", { name: "Pausar" }).click();
  await expect(dialogo.getByRole("heading", { name: "Pausar" })).toBeFocused();
  await expect(dialogo.getByLabel("¿Desde cuándo no viene?")).toHaveValue(hoy);
  await dialogo.getByLabel("¿Qué día vuelve?").fill(enUnMes);
  await expect(dialogo.getByText("Qué va a pasar")).toBeVisible();
  await expect(dialogo.getByText(/su lugar queda libre: Lun 09:00/)).toBeVisible();
  await dialogo.getByRole("button", { name: "Pausar a Quimey P." }).click();
  await expect(dialogo.getByRole("status").first()).toContainText("Pausa cargada");
  await expect(dialogo.getByText(/En pausa hasta el/)).toBeVisible();
  await dialogo.getByRole("button", { name: "Cambiar la vuelta" }).click();
  await expect(dialogo.getByLabel("¿Qué día vuelve?")).toHaveValue(enUnMes);
  await dialogo.getByRole("button", { name: "Volver" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /Quimey P\./ })).toContainText("En pausa hasta el");
  await page.goto("/panel/semana?semana=2");
  await expect(page.getByRole("button", { name: /09:00 Graciela/ })).toContainText("1 libre");
});

const abrirClase = async (page: Page, semana: number, clase: RegExp, dia?: RegExp) => {
  await page.goto(`/panel/semana?semana=${semana}`);
  // En el celular la semana muestra un día por vez.
  if (dia) await page.getByRole("button", { name: dia }).click();
  await page.getByRole("button", { name: clase }).filter({ visible: true }).first().click();
  return page.getByRole("dialog");
};

test("la dueña carga una falta en el celular, ve los lugares, asigna uno y tiene el mensaje de WhatsApp listo", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await ingresar(page, "duena@aljibe.test");
  await expect(page).toHaveURL(/panel\/hoy/);
  const clase = await abrirClase(page, 1, /09:00 Tomás/, /^Mar /);
  await clase.getByRole("button", { name: /Celia N\./ }).click();
  await expect(clase.getByRole("radio", { name: "Avisó ahora" })).toBeChecked();
  await expect(clase.getByRole("radio", { name: "No avisó" })).toHaveCount(0);
  await clase.getByRole("button", { name: "Guardar falta" }).click();
  await expect(clase.getByText("tiene una clase para recuperar", { exact: false }).first()).toBeVisible();
  // El panel con los lugares se abre solo.
  const whatsapp = clase.getByRole("link", { name: "Escribirle por WhatsApp" });
  await expect(whatsapp).toHaveAttribute("href", /^https:\/\/wa\.me\/549\d+\?text=Hola%20Celia/);
  await clase.getByRole("button", { name: /^Asignar (Lunes|Martes|Miércoles|Jueves|Viernes|Sábado)/ }).first().click();
  await expect(clase.getByRole("status").filter({ hasText: /Listo: .+ viene el .+, en la cama \d/ })).toBeVisible();
  await expect(whatsapp).toHaveCount(0);
  await clase.getByText("Más opciones").click();
  await clase.getByText("Registro de cambios").click();
  await expect(clase.getByText("Falta cargada: Celia N.")).toBeVisible();
});

test("desde Hoy se busca lugar, y el aviso queda aunque la fila desaparezca", async ({ page }) => {
  await ingresar(page, "duena@aljibe.test");
  await page.locator("summary").filter({ hasText: "para recuperar" }).click();
  await page.locator(".recuperan").getByRole("button", { name: /^Buscar lugar para / }).first().click();
  const asignar = page.getByRole("dialog").getByRole("button", { name: /^Asignar / }).first();
  await asignar.click();
  await expect(page.getByText(/Listo: .+ viene el .+, en la cama \d/).filter({ visible: true }).first()).toBeVisible();
});

test("la lista de alumnas se filtra por lo que hay para resolver", async ({ page }) => {
  await ingresar(page, "duena@aljibe.test");
  await page.getByRole("link", { name: "Alumnas", exact: true }).click();
  const filas = page.locator(".fila");
  const paginas = page.getByRole("navigation", { name: "Páginas de alumnas" });
  await expect(filas).toHaveCount(10);
  const primera = await filas.first().innerText();
  await paginas.getByRole("button", { name: "Siguiente" }).click();
  await expect(paginas).toContainText("2 de");
  await expect(filas.first()).not.toHaveText(primera);
  // Al filtrar vuelve a la primera página, y entre todas las páginas están todas las que deben.
  const deben = page.getByRole("button", { name: /^Deben \d+$/ });
  await deben.click();
  await expect(paginas).toContainText("1 de 2");
  const n = Number((await deben.innerText()).match(/\d+/)![0]);
  expect(n).toBeGreaterThan(10);
  for (const f of await filas.allInnerTexts()) expect(f).toContain("Debe $");
  await paginas.getByRole("button", { name: "Siguiente" }).click();
  await expect(filas).toHaveCount(n - 10);
  await expect(paginas.getByRole("button", { name: "Siguiente" })).toBeDisabled();
  await page.getByRole("link", { name: "Cuotas" }).click();
  // Una que deba un solo mes.
  await page.locator(".cuotas .fila").filter({ hasNotText: / y / }).first().click();
  const enlace = await page.getByRole("link", { name: "Recordarle por WhatsApp" }).getAttribute("href");
  expect(decodeURIComponent(enlace!)).toMatch(/^https:\/\/wa\.me\/549\d+\?text=Hola \S+! Te recuerdo que .+ la cuota de [a-z]+: \$\s?[\d.]+\. (Venció|Vence) el \d+ de [a-z]+\./);
  await page.goto("/panel/alumnas");
  await deben.click();
  await page.getByLabel("Buscar por nombre").fill("xxxx");
  await expect(page.getByText("Estás buscando solo en «Deben».")).toBeVisible();
});

test("la dueña ocupa un lugar libre con dos toques desde la clase", async ({ page }) => {
  await ingresar(page, "duena@aljibe.test");
  await expect(page).toHaveURL(/panel\/hoy/);
  // La primera clase de la semana que viene con lugar y alguien que puede venir.
  const clase = await abrirClase(page, 1, /libre/);
  await clase.getByRole("button", { name: /Libre.*Ocupar/ }).first().click();
  const elegir = clase.getByRole("button", { name: /^Elegir a / }).first();
  const quien = (await elegir.textContent())!.replace(/^Elegir a /, "");
  await elegir.click();
  await expect(clase.getByRole("status").filter({ hasText: /Listo: .+ viene el .+, en la cama \d/ })).toBeVisible();
  await expect(clase.getByRole("button", { name: new RegExp(`${quien.replace(".", "\\.")}\\s*Recupera una clase`) })).toBeVisible();
});

test("la dueña cancela un día entero y lo vuelve a abrir", async ({ page }) => {
  await ingresar(page, "duena@aljibe.test");
  await expect(page).toHaveURL(/panel\/hoy/);
  await page.goto("/panel/semana?semana=3");
  await page.getByRole("button", { name: "Cancelar un día" }).click();
  const panel = page.getByRole("dialog");
  await panel.locator("summary", { hasText: "Cancelar el día" }).click();
  await panel.getByLabel("Día").first().selectOption({ index: 6 });
  await panel.getByLabel("Motivo").first().fill("Feriado");
  await panel.getByRole("button", { name: "Sí, cancelar el día" }).click();
  await expect(panel.getByText(/Día cancelado\. Dimos \d+ clases para recuperar\./)).toBeVisible();
  // No queda otro día elegido, a un toque de cancelarlo sin querer.
  await expect(panel.getByLabel("Día").first()).toHaveValue("");
  // Volver a abrir queda aparte y plegado, para no confundirlo con cancelar.
  await expect(panel.getByRole("button", { name: "Volver a abrir el día" })).toBeHidden();
  await panel.locator("summary", { hasText: "Volver a abrir" }).click();
  await panel.getByLabel("Día").last().selectOption({ index: 1 });
  await panel.getByRole("button", { name: "Volver a abrir el día" }).click();
  await expect(panel.getByText(/^Las clases de ese día están abiertas de nuevo\./)).toBeVisible();
});

test("la dueña agrega una profe; ella entra, cambia su contraseña, y al sacarla no entra más", async ({ page, browser }) => {
  await ingresar(page, "duena@aljibe.test");
  await page.getByRole("link", { name: "Ajustes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ajustes" })).toBeVisible();
  await page.getByRole("region", { name: "Profes" }).locator(".ajuste").click();
  await page.getByRole("region", { name: "Profes" }).getByLabel("Nombre").fill("Carmen");
  await page.getByLabel("Mail").fill("carmen@aljibe.test");
  await page.getByRole("button", { name: "Agregar profe" }).click();
  const provisoria = await page.locator(".clave-nueva code").innerText();
  expect(provisoria).toHaveLength(12);
  await page.reload();
  await expect(page.locator(".clave-nueva")).toHaveCount(0);

  const otra = await (await browser.newContext()).newPage();
  await ingresar(otra, "carmen@aljibe.test", provisoria);
  await expect(otra.getByText("Estás usando una contraseña provisoria.")).toBeVisible();
  await otra.getByRole("link", { name: "Cambiala." }).click();
  await expect(otra.getByRole("heading", { level: 1, name: "Mi cuenta" })).toBeVisible();
  await expect(otra.getByText("Cancelar y recuperar")).toHaveCount(0);
  await otra.getByLabel("Contraseña actual").fill("no-es-esta");
  await otra.getByLabel("Contraseña nueva").fill(`${provisoria}-propia`);
  await otra.getByRole("button", { name: "Cambiar contraseña" }).click();
  await expect(otra.getByText("La contraseña actual no es esa.")).toBeVisible();
  await otra.getByLabel("Contraseña actual").fill(provisoria);
  await otra.getByRole("button", { name: "Cambiar contraseña" }).click();
  await expect(otra.getByText("Cambiaste la contraseña.")).toBeVisible();
  await expect(otra.getByText("Estás usando una contraseña provisoria.")).toHaveCount(0);

  await page.getByRole("region", { name: "Profes" }).locator(".ajuste").click();
  const fila = page.locator(".profes > li", { hasText: "Carmen" });
  await fila.locator("summary", { hasText: "Darle una contraseña nueva" }).click();
  await fila.getByRole("button", { name: "Sí, darle una contraseña nueva" }).click();
  await expect(page.locator(".clave-nueva code")).toBeVisible();
  // La sesión que tenía abierta se cierra.
  await otra.goto("/panel/hoy");
  await expect(otra).toHaveURL(/ingresar/);

  const nueva = await page.locator(".clave-nueva code").innerText();
  await fila.locator("summary", { hasText: "Sacar del estudio" }).click();
  await fila.getByRole("button", { name: "Sí, sacar del estudio" }).click();
  await expect(fila).toHaveCount(0);
  await ingresar(otra, "carmen@aljibe.test", nueva);
  await expect(otra.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await expect(otra).toHaveURL(/ingresar/);
});

test("con la clase abierta de antes, cargar una falta que ya estaba avisa y no la cambia", async ({ page, context }) => {
  await ingresar(page, "duena@aljibe.test");
  await expect(page).toHaveURL(/panel\/hoy/);
  const vieja = await context.newPage();
  const [a, b] = [await abrirClase(page, 3, /09:00 Tomás/), await abrirClase(vieja, 3, /09:00 Tomás/)];
  for (const clase of [a, b]) {
    await clase.getByRole("button", { name: /Rosa T\./ }).first().click();
    await clase.getByRole("button", { name: "Guardar falta" }).click();
    if (clase === a) await expect(a.getByText(/^Falta cargada/).first()).toBeVisible();
  }
  await expect(b.getByText(/Su falta ya estaba cargada y no la cambiamos/).first()).toBeVisible();
  // En el registro queda la primera, y ninguna corrección.
  await expect(b.getByText(/^Falta cargada/)).toHaveCount(1);
  await expect(b.getByText(/Aviso corregido/)).toHaveCount(0);
});

test("la profe carga una falta y nada de lo que recibe habla de recuperaciones", async ({ page }) => {
  await ingresar(page, "tomas@aljibe.test");
  await expect(page).toHaveURL(/panel\/hoy/);
  const recibido: string[] = [];
  page.on("response", async (r) => {
    if (/text|x-component/.test(r.headers()["content-type"] ?? "") && r.url().includes("/panel")) recibido.push(await r.text().catch(() => ""));
  });
  const clase = await abrirClase(page, 2, /09:00 Tomás/);
  await expect(clase.getByRole("button", { name: /Ocupar|Buscar lugar/ })).toHaveCount(0);
  await clase.getByRole("button", { name: /Rosa T\./ }).click();
  await clase.getByRole("button", { name: "Guardar falta" }).click();
  await expect(clase.getByText("Falta cargada.", { exact: true }).first()).toBeVisible();
  await expect(clase.getByText(/A tiempo|Tarde/)).toHaveCount(0);
  await page.goto("/panel/semana");
  await page.waitForLoadState("networkidle");
  const todo = recibido.join("");
  expect(todo).toContain("Rosa T.");
  expect(todo).not.toMatch(/estado\\?":\\?"recupera|aTiempo\\?":(true|false)|recuperacion\\?":\\?"/);
});

test("el modo oscuro se elige en Ajustes y queda al volver a abrir", async ({ page }) => {
  const fondo = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await ingresar(page, "duena@aljibe.test");
  await page.waitForURL(/panel\/hoy/);
  await page.goto("/panel/cuenta");
  const claro = await fondo();
  await page.locator(".ajuste", { hasText: "Colores de la pantalla" }).click();
  await page.getByRole("button", { name: "Oscuro" }).click();
  const oscuro = await fondo();
  expect(oscuro).not.toBe(claro);
  await page.goto("/panel/hoy");
  expect(await fondo()).toBe(oscuro);
  // La página pública lleva el color del estudio: queda clara.
  await page.goto("/estudio-aljibe");
  expect(await fondo()).toBe(claro);
  await page.goto("/panel/cuenta");
  await page.locator(".ajuste", { hasText: "Colores de la pantalla" }).click();
  await page.getByRole("button", { name: "Como el dispositivo" }).click();
  expect(await fondo()).toBe(claro);
});

test("si la sesión se cerró al guardar, la entrada lo explica", async ({ page, context }) => {
  await ingresar(page, "duena@aljibe.test");
  await page.waitForURL(/panel\/hoy/);
  await page.goto("/panel/cuenta");
  await page.waitForLoadState("networkidle");
  await page.locator(".ajuste", { hasText: "Cancelar y recuperar" }).click();
  await context.clearCookies();
  await page.getByRole("button", { name: "Guardar reglas" }).click();
  await expect(page.getByText("Se cerró tu sesión", { exact: false })).toBeVisible();
});

test("la dueña borra una alumna", async ({ page }) => {
  await ingresar(page, "duena@aljibe.test");
  await page.getByRole("link", { name: "Alumnas", exact: true }).click();
  await page.getByLabel("Buscar por nombre").fill("zoe");
  await page.getByRole("button", { name: /Zoe T\./ }).click();
  const ficha = page.getByRole("dialog");
  await ficha.locator("summary", { hasText: "Borrar alumna" }).click();
  await ficha.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page.getByText("Alumna borrada.").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Zoe T\./ })).toHaveCount(0);
});

test("la dueña ve en el calendario del mes los turnos fijos y los lugares libres, y da uno; la profe no lo ve", async ({ page, browser }) => {
  const admin = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await admin.connect();
  const uno = async (sql: string, datos: unknown[] = []) => (await admin.query(sql, datos)).rows[0];
  const fijos = async () => (await uno(`select count(*)::int as n from horarios h join estudios e on e.id = h.estudio_id, generate_series(1, h.cupo) k
    where e.slug = 'estudio-aljibe' and h.activo and not exists (select from fijas f where f.horario_id = h.id and f.cama = k and f.semanas is null)
      and (select count(*) from fijas f where f.horario_id = h.id and f.cama = k) < 2`)).n as number;
  const antes = await fijos();
  await ingresar(page, "duena@aljibe.test");
  await expect(page).toHaveURL(/hoy/);
  await page.goto("/panel/semana");
  await page.getByRole("link", { name: "Ver el mes" }).click();
  await expect(page.getByText(`${antes} turnos fijos libres`)).toBeVisible();

  // Una fecha del mes que viene: lo que dice coincide con la base, y abre sus clases.
  await page.getByRole("link", { name: "Mes que viene" }).click();
  await expect(page.getByRole("link", { name: "Este mes" })).toBeVisible();
  // Fijo: esa cama no tiene fija. Suelto: la tiene, pero ese día no va.
  const falta = await uno(`select l.id, dia_de(c.inicio)::text as fecha from lugares l join clases c on c.id = l.clase_id join estudios e on e.id = c.estudio_id where e.slug = 'estudio-aljibe'
    and l.tipo = 'fija' and l.falta_avisada is null and c.cancelada is null and date_trunc('month', dia_de(c.inicio)::timestamp) = date_trunc('month', hoy()::timestamp) + interval '1 month' order by c.inicio limit 1`);
  await admin.query("update lugares set falta_avisada = now(), a_tiempo = true where id = $1", [falta.id]);
  await page.reload();
  const dia = await uno(`select to_char(dia_de(c.inicio), 'FMDD') as numero, count(*)::int as clases,
      sum((select count(*) from generate_series(1, c.cupo) k where not exists (select from lugares l where l.clase_id = c.id and l.cama = k and l.falta_avisada is null)
        and not exists (select from fijas f where f.horario_id = c.horario_id and f.cama = k and toca(f.semanas, c.inicio))))::int as fijos,
      sum((select count(*) from generate_series(1, c.cupo) k where not exists (select from lugares l where l.clase_id = c.id and l.cama = k and l.falta_avisada is null)
        and exists (select from fijas f where f.horario_id = c.horario_id and f.cama = k and toca(f.semanas, c.inicio))))::int as sueltos
    from clases c join estudios e on e.id = c.estudio_id where e.slug = 'estudio-aljibe' and c.cancelada is null
      and dia_de(c.inicio) = $1 group by dia_de(c.inicio)`, [falta.fecha]);
  expect(dia.sueltos).toBeGreaterThan(0);
  const dice = [dia.fijos && `${dia.fijos} fijos?`, `${dia.sueltos} sueltos?`].filter(Boolean).join(" y ");
  await page.getByRole("button", { name: new RegExp(` ${dia.numero} de .*, libres: ${dice}$`) }).click();
  await expect(page.locator(".turnos .turno")).toHaveCount(dia.clases);
  await expect(page.locator(".turnos .suelto").first()).toBeVisible();
  await expect(page.locator(".turnos .turno strong").first()).toHaveCSS("clip-path", "none");
  await admin.query("update lugares set falta_avisada = null, a_tiempo = null where id = $1", [falta.id]);

  // Los turnos fijos de un día de la semana, y darle uno a una alumna.
  await page.getByRole("button", { name: /fijos? libres?$/ }).first().click();
  const lista = page.getByRole("region", { name: /^Turnos fijos libres de los/ });
  await lista.locator("summary").first().click();
  const alumna = await lista.getByLabel("Alumna").first().locator("option").nth(1).getAttribute("value");
  await lista.getByLabel("Alumna").first().selectOption(alumna);
  await lista.getByRole("button", { name: "Dar turno fijo" }).first().click();
  await expect(page.getByText("Ya tiene su cama fija.", { exact: false })).toBeVisible();
  await expect(page.getByText(`${antes - 1} turnos fijos libres`)).toBeVisible();
  expect(await fijos()).toBe(antes - 1);
  await admin.query("begin");
  await admin.query(`select set_config('app.usuario', (select id from auth."user" where email = 'duena@aljibe.test'), true)`);
  await admin.query("select sacar_fija(horario_id, alumna_id) from (select * from fijas where alumna_id = $1 order by ctid desc limit 1) f", [alumna]);
  await admin.query("commit");
  expect(await fijos()).toBe(antes);
  await admin.end();

  const profe = await (await browser.newContext()).newPage();
  await ingresar(profe, "belen@aljibe.test");
  await expect(profe).toHaveURL(/hoy/);
  await expect(profe.getByRole("link", { name: "Ver el calendario" })).toHaveCount(0);
  await profe.goto("/panel/calendario");
  await expect(profe.getByText("No encontramos esta página")).toBeVisible();
  await profe.context().close();
});

test("la dueña ve qué turnos fijos ofrecer y desde cuándo, y en Semana distingue fijas de sueltas; la profe no", async ({ page, browser }) => {
  const admin = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await admin.connect();
  // Un horario con turno fijo, y su primera clase que viene completada con una prueba.
  const { rows: [h] } = await admin.query(`select h.id, h.dia, to_char(h.hora, 'HH24:MI') as hora, c.id as clase, c.cupo, dia_de(c.inicio)::text as fecha from horarios h join estudios e on e.id = h.estudio_id
    cross join lateral (select * from clases x where x.horario_id = h.id and x.inicio > now() and x.cancelada is null order by x.inicio limit 1) c
    where e.slug = 'estudio-aljibe' and h.activo and (select count(*) from fijas f where f.horario_id = h.id) < h.cupo order by h.dia, h.hora limit 1`);
  await admin.query("update clases set cupo = (select count(*) from lugares l where l.clase_id = $1 and l.falta_avisada is null) where id = $1", [h.clase]);
  await ingresar(page, "duena@aljibe.test");
  await expect(page).toHaveURL(/hoy/);
  await page.goto("/panel/alumnas");
  await page.getByRole("link", { name: "Turnos fijos libres" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Turnos fijos libres" })).toBeVisible();
  const dia = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"][h.dia - 1];
  // Toda la semana de un vistazo: se toca el horario y se ve desde cuándo puede arrancar.
  await page.getByRole("button", { name: h.hora < "13" ? "Mañana" : h.hora < "19" ? "Tarde" : "Noche", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`^${dia} ${h.hora}, .*libre`) }).click();
  const fila = page.getByRole("region", { name: `${dia} ${h.hora}` });
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id} ${v.nodes[0].html.slice(0, 120)}`)).toEqual([]);
  const despues = new Date(Date.parse(h.fecha) + 7 * 86_400_000);
  const enPalabras = (f: Date) => new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", timeZone: "UTC" }).format(f);
  await expect(fila).toContainText(`Puede arrancar el ${dia.toLowerCase()} ${enPalabras(despues)}`);
  const dar = fila.getByText("Dar este turno");
  if (await dar.count()) await dar.click();
  await expect(fila).toContainText(`Sin lugar el ${dia.toLowerCase()} ${enPalabras(new Date(h.fecha))}`);
  await admin.query("update clases set cupo = $2 where id = $1", [h.clase, h.cupo]);
  await admin.end();

  await page.goto("/panel/semana?semana=1");
  await expect(page.getByLabel("Referencias").getByText("Libre para dar fijo")).toBeVisible();
  const profe = await (await browser.newContext()).newPage();
  await ingresar(profe, "belen@aljibe.test");
  await expect(profe).toHaveURL(/hoy/);
  await profe.goto("/panel/semana?semana=1");
  await expect(profe.getByLabel("Referencias")).toHaveText(/^\s*Ocupada\s*Libre\s*$/);
  await expect(profe.locator(".mini .suelta, .mini .solo-hoy")).toHaveCount(0);
  await profe.goto("/panel/turnos");
  await expect(profe.getByText("No encontramos esta página")).toBeVisible();
  await profe.context().close();
});
