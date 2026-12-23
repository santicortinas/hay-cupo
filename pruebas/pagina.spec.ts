import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { letraSobre } from "../lib/formato";

let db: Client;
const ids: Record<string, string> = {};
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await db.connect();
  for (const { id, email } of (await db.query(`select id, email from auth."user"`)).rows) ids[email] = id;
  await db.query('delete from auth."rateLimit"');
});
test.afterAll(() => db.end());

async function entrar(page: Page, mail = "duena@aljibe.test") {
  await page.goto("/ingresar");
  await page.getByLabel("Mail").fill(mail);
  await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/panel\/hoy/);
}

test("cualquiera ve la página publicada, y nada de alumnas, profes ni camas", async ({ page, request }) => {
  await page.goto("/estudio-aljibe");
  await expect(page).toHaveTitle("Estudio Aljibe");
  await expect(page.getByRole("heading", { level: 1, name: "Estudio Aljibe" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Esta semana/ })).toContainText("08:00");
  await expect(page.getByRole("region", { name: "Precios" })).toContainText("2 veces por semana");
  await expect(page.getByRole("link", { name: "Escribir por WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/5491100009999\?text=Hola/);
  const { rows } = await db.query(
    `select nombre from alumnas union select nombre from miembros union select telefono from contactos union select email from auth."user" union select id::text from estudios`);
  for (const headers of [undefined, { rsc: "1" }]) {
    const texto = await (await request.get("/estudio-aljibe", { headers })).text();
    for (const { nombre } of rows) expect(texto.includes(nombre), nombre).toBe(false);
    expect(texto).not.toMatch(/cupo"|libres/);
  }
});

test("una página sin publicar o que no existe no se ve, y no se distingue una de otra", async ({ page, request }) => {
  for (const ruta of ["/estudio-zaguan", "/no-existe", "/%27%20or%201=1", "/estudio-zaguan/logo", "/estudio-aljibe/logo"])
    expect((await request.get(ruta)).status(), ruta).toBe(404);
  await page.goto("/no-existe");
  await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible();
});

test("la dueña la arma, la ve antes, la publica con su logo y la vuelve a ocultar", async ({ page, browser }) => {
  await entrar(page, "duena@zaguan.test");
  await page.getByRole("link", { name: "Ajustes" }).click();
  await page.getByRole("link", { name: "Editar la página de tu estudio" }).click();
  await page.getByLabel("Descripción", { exact: true }).fill("Clases <b>chicas</b>");
  await page.getByLabel("Color").fill("#f2c14e");
  await page.getByLabel(/Publicar/).check();
  await page.getByRole("button", { name: "Guardar página" }).click();
  await expect(page.getByText("Para publicarla, cargá el WhatsApp del estudio.")).toBeVisible();
  await page.getByLabel(/Publicar/).uncheck();
  await page.getByRole("button", { name: "Guardar página" }).click();
  await expect(page.getByText("Todavía no está publicada.")).toBeVisible();

  // Un logo grande se achica solo.
  const abrir = (n: string) => page.getByRole("region", { name: n, exact: true }).locator(".ajuste").first().click();
  await abrir("Logo");
  const png = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = c.height = 1600;
    const x = c.getContext("2d")!;
    for (let i = 0; i < 40000; i++) {
      x.fillStyle = `hsl(${(i * 47) % 360} 80% ${30 + (i % 50)}%)`;
      x.fillRect((i * 97.3) % 1600, (i * 61.7) % 1600, 9, 7);
    }
    return c.toDataURL("image/png").split(",")[1];
  });
  const logo = Buffer.from(png, "base64");
  expect(logo.length).toBeGreaterThan(200 * 1024);
  await page.getByLabel(/Imagen PNG/).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logo });
  await page.getByRole("button", { name: "Subir logo" }).click();
  await expect(page.getByRole("img", { name: "Tu logo" })).toBeVisible();
  await page.getByLabel(/Imagen PNG/).setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("<svg onload=alert(1)>") });
  await page.getByRole("button", { name: "Cambiar logo" }).click();
  await expect(page.getByText("No pudimos abrir esa imagen.")).toBeVisible();

  // Adentro ya se ven su logo y su color, aunque la página no esté publicada.
  const arriba = page.locator(".riel img.logo-app");
  await expect.poll(() => arriba.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await abrir("Datos de la página");
  await page.mouse.move(0, 0);
  await expect(page.getByRole("button", { name: "Guardar página" })).toHaveCSS("background-color", "rgb(242, 193, 78)");
  await expect(page.getByRole("button", { name: "Guardar página" })).toHaveCSS("color", "rgb(0, 0, 0)");

  const visita = await (await browser.newContext()).newPage();
  expect((await visita.goto("/estudio-zaguan"))!.status()).toBe(404);
  await page.getByRole("link", { name: "Ver la página" }).click();
  await expect(page.getByText("solo la ves vos")).toBeVisible();
  await page.getByRole("link", { name: "Editar" }).click();
  await abrir("Datos de la página");
  await page.getByLabel("WhatsApp del estudio").fill("11 0000 8888");
  await page.getByLabel(/Publicar/).check();
  await page.getByRole("button", { name: "Guardar página" }).click();
  await expect(page.getByText("Guardamos la página. Está publicada.")).toBeVisible();

  expect((await visita.goto("/estudio-zaguan"))!.status()).toBe(200);
  // Lo escrito se muestra como texto, no como código. Y el amarillo lleva letra negra.
  await expect(visita.getByText("Clases <b>chicas</b>")).toBeVisible();
  await expect(visita.getByRole("heading", { level: 1 })).toHaveCSS("color", "rgb(0, 0, 0)");
  await expect(visita.getByRole("region", { name: "Precios por mes" })).toHaveCount(0);
  const src = (await visita.locator("img.logo").getAttribute("src"))!;
  const r = await visita.request.get(src);
  expect(r.headers()["content-type"]).toBe("image/webp");
  expect(r.headers()["x-content-type-options"]).toBe("nosniff");
  expect(r.headers()["cache-control"]).toContain("immutable");
  expect((await r.body()).length).toBeLessThanOrEqual(200 * 1024);
  for (const otra of ["/estudio-zaguan/logo?v=1", `${src}&x=1`]) expect((await visita.request.get(otra)).status(), otra).toBe(404);

  await page.getByLabel(/Publicar/).uncheck();
  await page.getByRole("button", { name: "Guardar página" }).click();
  await expect(page.getByText("Todavía no está publicada.")).toBeVisible();
  expect((await visita.goto("/estudio-zaguan"))!.status()).toBe(404);
  // La dueña de otro estudio tampoco ve una sin publicar.
  await entrar(visita);
  expect((await visita.goto("/estudio-zaguan"))!.status()).toBe(404);
});

test("la dueña ofrece la clase de prueba, sube fotos y contesta preguntas", async ({ page, browser }) => {
  await entrar(page, "duena@aljibe.test");
  await page.goto("/panel/pagina");
  const visita = await (await browser.newContext()).newPage();
  const seccion = (n: string) => page.getByRole("region", { name: n, exact: true });

  for (const n of ["Clase de prueba", "Fotos", "Preguntas frecuentes"]) await seccion(n).locator(".ajuste").first().click();
  // Sin permitirla, no se ofrece.
  await seccion("Clase de prueba").getByLabel("Ofrecer una clase de prueba").uncheck();
  await seccion("Clase de prueba").getByRole("button", { name: "Guardar clase de prueba" }).click();
  await expect(page.getByText("Tu página ya no ofrece la clase de prueba.")).toBeVisible();
  // Sin mostrar los lugares, van la lista de horarios y el selector de siempre.
  await seccion("Lugares libres").locator(".ajuste").first().click();
  await seccion("Lugares libres").getByRole("switch").click();
  await expect(page.getByText("Tu página ya no muestra dónde hay lugar.")).toBeVisible();
  await visita.goto("/estudio-aljibe");
  await expect(visita.getByRole("region", { name: "Horarios" })).toBeVisible();
  await expect(visita.getByRole("link", { name: "Pedir clase de prueba" })).toHaveCount(0);
  await seccion("Clase de prueba").getByLabel("Ofrecer una clase de prueba").check();
  await seccion("Clase de prueba").getByLabel("Detalle").fill("Sale $8.000");
  await seccion("Clase de prueba").getByRole("button", { name: "Guardar clase de prueba" }).click();
  await expect(page.getByText("Tu página ofrece la clase de prueba.")).toBeVisible();
  await visita.reload();
  await expect(visita.getByText("Sale $8.000")).toBeVisible();
  await visita.getByLabel("¿Qué horario te queda bien?").selectOption({ label: "Lunes 08:00" });
  const enlace = await visita.getByRole("link", { name: "Pedir clase de prueba" }).getAttribute("href");
  expect(decodeURIComponent(enlace!)).toContain("Me queda bien el lunes a las 08:00.");

  // Mostrándolos, se toca un horario con lugar. No dice cuántos quedan.
  await seccion("Lugares libres").getByRole("switch").click();
  await expect(page.getByText("Tu página muestra en qué horarios hay lugar.")).toBeVisible();
  await visita.reload();
  const horario = visita.getByRole("button", { name: /hay lugar$/ }).last();
  await horario.click();
  await expect(horario).toHaveAttribute("aria-pressed", "true");
  const pedido = await visita.getByRole("link", { name: "Pedir esta clase" }).getAttribute("href");
  expect(decodeURIComponent(pedido!)).toMatch(/quiero tomar una clase de prueba\. Me queda bien el [a-záé]+ \d+ de [a-z]+ a las \d\d:\d\d\./);

  // Dos fotos: la segunda pasa a ser la portada.
  const foto = async (color: string) => Buffer.from((await page.evaluate((c) => {
    const l = document.createElement("canvas");
    [l.width, l.height] = [2400, 1800];
    const x = l.getContext("2d")!;
    x.fillStyle = c;
    x.fillRect(0, 0, 2400, 1800);
    return l.toDataURL("image/png").split(",")[1];
  }, color)), "base64");
  for (const [i, color] of ["#c33", "#36c"].entries()) {
    await page.getByLabel("Foto del estudio").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: await foto(color) });
    await page.getByRole("button", { name: "Subir foto" }).click();
    await expect(page.locator(".editar-fotos li")).toHaveCount(i + 1);
  }
  const segunda = (await page.getByRole("img", { name: "Foto 2" }).getAttribute("src"))!;
  await page.getByRole("button", { name: /^Usar de portada/ }).click();
  await expect(page.getByRole("img", { name: "Foto 1" })).toHaveAttribute("src", segunda);
  await visita.reload();
  await expect(visita.locator(".portada-foto img")).toHaveAttribute("src", segunda);
  await expect(visita.getByText("Imagen ilustrativa")).toHaveCount(0);
  await expect(visita.locator(".galeria img")).toHaveCount(1);
  const r = await visita.request.get(segunda);
  expect(r.headers()["content-type"]).toBe("image/jpeg");
  expect((await visita.request.get(segunda.replace("aljibe", "zaguan"))).status()).toBe(404);
  while (await page.locator(".editar-fotos li").count()) {
    const quedan = await page.locator(".editar-fotos li").count();
    await page.locator(".editar-fotos summary").first().click();
    await page.getByRole("button", { name: "Sí, quitar la foto" }).filter({ visible: true }).click();
    await expect(page.locator(".editar-fotos li")).toHaveCount(quedan - 1);
  }
  expect((await visita.request.get(segunda)).status()).toBe(404);

  await page.getByLabel("Pregunta nueva").fill("¿Hay <b>ducha</b>?");
  await seccion("Preguntas frecuentes").getByLabel("Respuesta").last().fill("Sí, dos.");
  await page.getByRole("button", { name: "Agregar pregunta" }).click();
  await expect(page.getByText("Guardamos la pregunta.")).toBeVisible();
  await visita.reload();
  await visita.getByText("¿Hay <b>ducha</b>?").click();
  await expect(visita.getByText("Sí, dos.")).toBeVisible();
  await page.locator("summary", { hasText: "ducha" }).click();
  await page.locator(".interna details[open] .confirmar > summary").click();
  await page.getByRole("button", { name: "Sí, quitar la pregunta" }).filter({ visible: true }).click();
  await expect(page.getByText("Quitamos la pregunta.")).toBeVisible();
  await visita.context().close();
});

test("un horario nuevo aparece solo en la página, y uno dado de baja se va", async ({ page }) => {
  await db.query("update paginas set con_lugares = false");
  const ver = async () => (await page.goto("/estudio-aljibe"), page.getByRole("region", { name: "Horarios" }));
  await expect(await ver()).not.toContainText("21:30");
  const { rows: [{ id }] } = await db.query(
    "insert into horarios (estudio_id, dia, hora, profe_id, cupo) select estudio_id, 1, '21:30', profe_id, 6 from horarios h join estudios e on e.id = h.estudio_id where e.slug = 'estudio-aljibe' limit 1 returning id");
  await expect(await ver()).toContainText("21:30");
  await db.query("update horarios set activo = false where id = $1", [id]);
  await expect(await ver()).not.toContainText("21:30");
  await db.query("delete from horarios where id = $1", [id]);
  await db.query("update paginas p set con_lugares = true from estudios e where e.id = p.estudio_id and e.slug = 'estudio-aljibe'");
});

test("los lugares coinciden con las clases, solo se ven si el estudio quiere, y la profe no lo cambia", async () => {
  await db.query("begin");
  try {
    const soy = (id: string) => db.query("select set_config('app.usuario', $1, true)", [id]);
    const lugares = async () => (await db.query("select pagina_publica('estudio-aljibe') -> 'lugares' as l")).rows[0].l;
    await soy(ids["belen@aljibe.test"]);
    await db.query("savepoint s");
    await expect(db.query("select mostrar_lugares(false)")).rejects.toThrow(/Solo la dueña/);
    await db.query("rollback to s");
    await soy(ids["duena@aljibe.test"]);
    await db.query("select mostrar_lugares(false)");
    expect(await lugares()).toBeNull();
    await db.query("select mostrar_lugares(true)");
    await soy("");
    // Cada horario sale una vez, y nada más que el día, la hora y si hay.
    const antes = await lugares();
    expect(Object.keys(antes[0]).sort()).toEqual(["fecha", "hay", "hora"]);
    expect(antes.length).toBe((await db.query("select count(distinct (dia, hora))::int as n from horarios h join estudios e on e.id = h.estudio_id where e.slug = 'estudio-aljibe' and h.activo")).rows[0].n);
    // Una clase con lugar deja de tenerlo al cancelarse, y al llenarse.
    const { rows: [c] } = await db.query(`select c.id, dia_de(c.inicio)::text as fecha, to_char(c.inicio at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI') as hora
      from clases c join estudios e on e.id = c.estudio_id where e.slug = 'estudio-aljibe' and c.inicio > now() and c.inicio < now() + interval '7 days' and c.cancelada is null
        and (select count(*) from lugares l where l.clase_id = c.id and l.falta_avisada is null) < c.cupo
        and not exists (select from clases o where o.estudio_id = c.estudio_id and o.inicio = c.inicio and o.id <> c.id) limit 1`);
    const hay = async () => (await lugares()).find((l: any) => l.fecha === c.fecha && l.hora === c.hora).hay;
    expect(await hay()).toBe(true);
    await db.query("savepoint s");
    await db.query("update clases set cancelada = 'Feriado' where id = $1", [c.id]);
    expect(await hay()).toBe(false);
    await db.query("rollback to s");
    await db.query("update clases set cupo = greatest(1, (select count(*) from lugares l where l.clase_id = $1 and l.falta_avisada is null)) where id = $1", [c.id]);
    expect(await hay()).toBe((await db.query("select not exists (select from lugares where clase_id = $1 and falta_avisada is null) as v", [c.id])).rows[0].v);
  } finally {
    await db.query("rollback");
  }
});

test("las fotos, la prueba y las preguntas son de cada estudio, y la profe no las toca", async () => {
  await db.query("begin");
  const soy = (mail: string) => db.query("select set_config('app.usuario', $1, true)", [ids[mail]]);
  const falla = async (sql: string, datos: unknown[], mensaje: RegExp) => {
    await db.query("savepoint s");
    await expect(db.query(sql, datos)).rejects.toThrow(mensaje);
    await db.query("rollback to s");
  };
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  await soy("duena@aljibe.test");
  await falla("select agregar_foto($1)", [Buffer.from("<svg onload=alert(1)>")], /tiene que ser una imagen/);
  await falla("select agregar_foto($1)", [Buffer.concat([jpg, Buffer.alloc(700 * 1024)])], /pesa demasiado/);
  for (let i = 0; i < 6; i++) await db.query("select agregar_foto($1)", [Buffer.concat([jpg, Buffer.from([i])])]);
  await falla("select agregar_foto($1)", [jpg], /hasta 6 fotos/);
  const foto = (await db.query("select id from fotos limit 1")).rows[0].id;
  const pregunta = (await db.query("select id from preguntas limit 1")).rows[0].id;
  await soy("duena@zaguan.test");
  for (const f of ["quitar_foto", "foto_de_portada"]) await falla(`select ${f}($1)`, [foto], /ya no está/);
  await falla("select quitar_pregunta($1)", [pregunta], /ya no está/);
  await falla("select guardar_pregunta($1, 'a', 'b')", [pregunta], /ya no está/);
  await soy("belen@aljibe.test");
  for (const sql of ["guardar_prueba(true, null)", "agregar_foto('x')", `quitar_foto('${foto}')`, "guardar_pregunta(null, 'a', 'b')", `quitar_pregunta('${pregunta}')`])
    await falla(`select ${sql}`, [], /Solo la dueña/);
  await db.query("rollback");
});

test("la profe no puede entrar a editarla", async ({ page }) => {
  await entrar(page, "belen@aljibe.test");
  await page.goto("/panel/pagina");
  await expect(page.getByText("No encontramos esta página")).toBeVisible();
  await expect(page.getByLabel("Descripción", { exact: true })).toHaveCount(0);
});

test("la base rechaza logos pesados o que no son imágenes, aunque se saltee la pantalla", async () => {
  await db.query("begin");
  await db.query("select set_config('app.usuario', $1, true)", [ids["duena@aljibe.test"]]);
  const falla = async (logo: Buffer, mensaje: RegExp) => {
    await db.query("savepoint s");
    await expect(db.query("select guardar_logo($1)", [logo])).rejects.toThrow(mensaje);
    await db.query("rollback to s");
  };
  await falla(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>"), /PNG, JPG o WebP/);
  await falla(Buffer.from("<html>"), /PNG, JPG o WebP/);
  await falla(Buffer.alloc(200 * 1024 + 1), /200 KB/);
  for (const [bytes, tipo] of [[[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0], "image/png"], [[0xff, 0xd8, 0xff, 0xe0], "image/jpeg"]] as const) {
    await db.query("select guardar_logo($1)", [Buffer.from(bytes)]);
    expect((await db.query("select logo_tipo from paginas where estudio_id = mi_estudio()")).rows[0].logo_tipo).toBe(tipo);
  }
  await db.query("rollback");
});

test("las letras se leen sobre cualquier color", () => {
  const luz = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (let n = 0; n < 0xffffff; n += 4099) {
    const color = `#${n.toString(16).padStart(6, "0")}`;
    const [a, b] = [luz(color), luz(letraSobre(color))].sort((x, y) => y - x);
    expect((a + 0.05) / (b + 0.05), color).toBeGreaterThanOrEqual(4.5);
  }
});
