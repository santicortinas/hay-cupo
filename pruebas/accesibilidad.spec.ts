import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

// Reglas automáticas de WCAG 2.2 AA. No reemplaza una prueba con lector de pantalla.
test.beforeAll(async () => {
  const admin = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  await admin.connect();
  await admin.query('delete from auth."rateLimit"');
  await admin.end();
});

for (const [equipo, viewport, colorScheme] of [
  ["celular", { width: 390, height: 844 }, "light"], ["computadora", { width: 1280, height: 800 }, "light"], ["celular oscuro", { width: 390, height: 844 }, "dark"],
] as const)
  test(`accesibilidad en ${equipo}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme });
    await page.setViewportSize(viewport);
    const revisar = async (donde: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`), donde).toEqual([]);
    };
    await page.goto("/estudio-aljibe");
    await revisar("página pública");
    await page.goto("/ingresar");
    await revisar("ingresar");
    await page.getByLabel("Mail").fill("duena@aljibe.test");
    await page.getByLabel("Contraseña").fill(process.env.CLAVE_INVENTADA!);
    await page.getByRole("button", { name: "Ingresar" }).click();
    await expect(page).toHaveURL(/panel\/hoy/);
    for (const ruta of ["hoy", "semana", "horarios", "alumnas", "cuotas", "resumen", "calendario", "turnos", "avisos", "cuenta", "planes", "pagina"]) {
      await page.goto(`/panel/${ruta}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await revisar(ruta);
    }
    await page.goto("/panel/semana?semana=1");
    await page.getByRole("button", { name: /09:00 Romina/ }).filter({ visible: true }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await revisar("detalle de la clase");
    await page.getByRole("dialog").locator(".tocable").first().click();
    await revisar("cargar una falta");
    await page.goto("/panel/alumnas");
    await page.locator(".fila").first().click();
    await revisar("ficha de la alumna");
    await page.getByRole("dialog").getByRole("button", { name: "Pausar" }).click();
    await page.getByLabel("¿Qué día vuelve?").fill("2099-01-01");
    await revisar("pausar");
  });
