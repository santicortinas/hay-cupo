import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { reiniciarSiToca } from "../base/inventados.mjs";
import { migrar } from "../scripts/migrar.mjs";

// La demo, en su propio servidor y con su propia base.
test.use({ baseURL: "http://localhost:3200" });
let db: Client;
test.beforeAll(async () => {
  db = new Client({ connectionString: process.env.DEMO_ADMIN_URL });
  await db.connect();
});
test.afterAll(() => db.end());

async function entrar(page: Page, rol: "dueña" | "profe") {
  await page.goto("/ingresar");
  await page.getByRole("button", { name: `Entrar como ${rol}` }).click();
  await expect(page).toHaveURL(/panel\/hoy/);
}
const contar = async (sql: string) => (await db.query(sql)).rowCount;

test("se entra con un botón como dueña o como profe, y avisa que es una demo", async ({ page }) => {
  await page.goto("/ingresar");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await expect(page.getByLabel("Contraseña")).toHaveCount(0);
  await entrar(page, "dueña");
  await expect(page.getByText("Es una demo con datos inventados")).toBeVisible();
  await expect(page.getByRole("link", { name: "Cuotas" })).toBeVisible();
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/ingresar/);
  await entrar(page, "profe");
  await expect(page.getByRole("link", { name: "Cuotas" })).toHaveCount(0);
});

test("en la demo no se cambian contraseñas, profes, página ni logo", async ({ page }) => {
  await entrar(page, "dueña");
  await page.goto("/panel/cuenta");
  await page.locator(".ajuste", { hasText: "Cambiar contraseña" }).click();
  await page.getByLabel(/actual/).fill("una-clave-cualquiera");
  await page.getByLabel(/nueva/).first().fill("otra-clave-cualquiera");
  await page.getByRole("button", { name: "Cambiar contraseña" }).click();
  await expect(page.getByText("En la demo no se puede cambiar", { exact: false })).toBeVisible();
  await page.goto("/panel/pagina");
  await page.getByRole("region", { name: "Datos de la página" }).locator(".ajuste").click();
  await page.getByLabel("Descripción").fill("Texto de una visita");
  await page.getByRole("button", { name: "Guardar página" }).click();
  await expect(page.getByText("En la demo esto no se puede cambiar.")).toBeVisible();
  for (const ruta of ["sign-in/email", "change-password", "sign-up/email", "update-user", "revoke-sessions"])
    expect((await page.request.post(`/api/auth/${ruta}`, { data: {}, headers: { origin: "http://localhost:3200" } })).status(), ruta).toBe(404);
  expect((await page.request.get("/api/auth/get-session")).status()).toBe(404);
  expect(await contar("select from paginas where descripcion like '%visita%'")).toBe(0);
});

test("la primera entrada del día borra lo que cargaron las visitas, aunque entren dos a la vez", async ({ browser }) => {
  const [a, b] = await Promise.all([1, 2].map(async () => (await browser.newContext()).newPage()));
  const antes = (await db.query("select (select count(*) from alumnas) as alumnas, (select count(*) from estudios) as estudios, (select count(*) from cuotas) as cuotas")).rows[0];
  await db.query("update alumnas set nombre = 'Cargada por una visita' where id = (select id from alumnas limit 1)");
  await db.query("update demo set dia = hoy() - 1");
  // El servidor recuerda que hoy ya lo hizo: se llama a la misma función, como si arrancaran dos copias nuevas.
  const reiniciar = async () => {
    const c = new Client({ connectionString: process.env.DEMO_DEMO_URL });
    await c.connect();
    try {
      return await reiniciarSiToca(c);
    } finally {
      await c.end();
    }
  };
  expect((await Promise.all([reiniciar(), reiniciar()])).sort()).toEqual([false, true]);
  expect(await contar("select from alumnas where nombre = 'Cargada por una visita'")).toBe(0);
  expect((await db.query("select (select count(*) from alumnas) as alumnas, (select count(*) from estudios) as estudios, (select count(*) from cuotas) as cuotas")).rows[0]).toEqual(antes);
  await Promise.all([entrar(a, "dueña"), entrar(b, "profe")]);
  await expect(a.getByRole("heading", { level: 1 })).toBeVisible();
});

test("el usuario que reinicia no lee contraseñas ni sesiones, ni cambia la estructura", async () => {
  const c = new Client({ connectionString: process.env.DEMO_DEMO_URL });
  await c.connect();
  for (const sql of ['select * from auth."account"', 'select "token" from auth."session"', 'update auth."user" set "email" = \'x\'',
    "drop table alumnas", "create table x (a int)", "alter table alumnas disable row level security", "create role x"])
    await expect(c.query(sql), sql).rejects.toThrow(/permission denied|must be owner/);
  await c.end();
});

test("la copia que no es demo no tiene los botones ni deja entrar por ahí", async ({ page }) => {
  await page.goto(`${process.env.BETTER_AUTH_URL}/ingresar`);
  await expect(page.getByLabel("Contraseña")).toBeVisible();
  await expect(page.getByRole("button", { name: /Entrar como/ })).toHaveCount(0);
});

test("no se instala la demo sobre una base que ya tiene estudios", async () => {
  const real = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await real.connect();
  await expect(migrar(real, { usuarios: [process.env.DEMO_DEMO_URL], clave: "x", demo: true })).rejects.toThrow(/no es la demo/);
  expect((await real.query("select to_regclass('public.demo') as t, (select count(*)::int from pg_roles where rolname = 'hc_demo') as n")).rows[0]).toEqual({ t: null, n: 0 });
  await real.end();
});

test("si la base corta las conexiones quietas, la app sigue andando", async ({ page }) => {
  await entrar(page, "dueña");
  await page.waitForLoadState("networkidle");
  expect(await contar("select pg_terminate_backend(pid) from pg_stat_activity where usename in ('hc_app', 'hc_auth', 'hc_demo')")).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await page.goto("/panel/semana");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("se entra como alumna y ve lo suyo", async ({ page }) => {
  for (let i = 0; i < 2; i++) {
    await page.goto("/ingresar");
    await page.getByRole("button", { name: "Entrar como alumna" }).click();
    await expect(page.getByRole("heading", { name: "Hola, Marta" })).toBeVisible();
  }
  await page.getByRole("link", { name: "Ver todos los horarios" }).click();
  await expect(page.getByText("Hay lugar").first()).toBeVisible();
});

test("la alumna recorre su progreso y su plan, y la dueña lo puede apagar", async ({ page, browser }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/ingresar");
  await page.getByRole("button", { name: "Entrar como alumna" }).click();
  const revisar = async (titulo: string | RegExp) => {
    await expect(page.getByRole("heading", { level: 1, name: titulo })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${titulo}: ${v.id} ${v.nodes[0].html.slice(0, 120)} ${v.nodes[0].any[0]?.message ?? ""}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${titulo} desborda`).toBe(true);
  };
  await revisar("Hola, Marta");
  await expect(page.getByText(/anotada en \d+ de \d+/)).toBeAttached();
  await page.getByRole("link", { name: "Mi progreso" }).click();
  await revisar("Mi progreso");
  await expect(page.getByText("50 clases", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Mi plan" }).click();
  await revisar("Mi plan");
  await page.getByRole("link", { name: "Reservar", exact: true }).first().click();
  await revisar("Reservar");
  await page.getByRole("link", { name: "Mi perfil" }).click();
  await revisar("Mi perfil");
  await page.getByRole("link", { name: "Mi plan" }).click();
  await revisar("Mi plan");
  await expect(page.getByText("Tu plan", { exact: true })).toBeVisible();
  await expect(page.getByText("estudio.aljibe.demo")).toBeVisible();

  const duena = await (await browser.newContext()).newPage();
  await duena.goto("/ingresar");
  await duena.getByRole("button", { name: "Entrar como dueña" }).click();
  await expect(duena).toHaveURL(/hoy/);
  const mostrar = async (si: boolean) => {
    await duena.goto("/panel/cuenta");
    await duena.locator(".ajuste", { hasText: "Lo que ven las alumnas" }).click();
    await duena.getByLabel("Mostrarle a cada una").setChecked(si);
    await duena.getByRole("region", { name: "Lo que ven las alumnas" }).getByRole("button", { name: "Guardar" }).click();
    await expect(duena.getByText("Guardamos lo que ven las alumnas.").filter({ visible: true }).first()).toBeVisible();
  };
  await mostrar(false);
  await page.goto("/mi/plan");
  await expect(page).toHaveURL(/\/mi$/);
  await expect(page.getByRole("link", { name: "Mi plan" })).toHaveCount(0);
  await mostrar(true);
  await duena.context().close();
});

test("recuperar y cambiar la contraseña se ven, pero en la demo no hacen nada", async ({ page }) => {
  const pedidos: string[] = [];
  page.on("request", (r) => r.url().includes("/api/auth/") && pedidos.push(r.url()));
  await page.goto("/ingresar");
  await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
  await page.getByLabel("Mail").fill("alguien@prueba.test");
  await page.getByRole("button", { name: "Mandarme el enlace" }).click();
  await expect(page.getByText("En la demo no mandamos mails.", { exact: false })).toBeVisible();
  for (const [rol, ruta, renglon] of [["alumna", "/mi/perfil", "Contraseña"], ["dueña", "/panel/cuenta", "Cambiar contraseña"]]) {
    await page.goto("/ingresar");
    await page.getByRole("button", { name: `Entrar como ${rol}` }).click();
    await page.waitForURL(/hoy|\/mi/);
    await page.goto(ruta);
    await page.locator("summary", { hasText: renglon }).click();
    await page.getByLabel("Contraseña actual").fill("no-importa");
    await page.getByLabel("Contraseña nueva").fill("tampoco-importa");
    await page.getByRole("button", { name: "Cambiar contraseña" }).click();
    await expect(page.getByText("En la demo no se puede cambiar", { exact: false })).toBeVisible();
  }
  expect(pedidos).toEqual([]);
});
