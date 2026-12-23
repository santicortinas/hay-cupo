import { expect, test, type APIRequestContext } from "@playwright/test";
import { Client } from "pg";

const TABLAS = [
  "estudios", "miembros", "alumnas", "contactos", "horarios", "fijas",
  "clases", "lugares", "recuperaciones", "pausas", "cambios", "cuotas", "pagos", "cobros", "cambios_cuota", "paginas", "planes", "planes_alumna", "bajas", "novedades", "opiniones",
];

let admin: Client;
let app: Client;

test.beforeAll(async () => {
  admin = new Client({ connectionString: process.env.BASE_ADMIN_URL });
  app = new Client({ connectionString: process.env.BASE_APP_URL });
  await Promise.all([admin.connect(), app.connect()]);
});
test.afterAll(() => Promise.all([admin.end(), app.end()]));

const idDe = async (mail: string) =>
  (await admin.query(`select id from auth."user" where email = $1`, [mail])).rows[0].id as string;

// Consulta con el mismo usuario de PostgreSQL que usa la app.
async function como(mail: string | null, sql: string) {
  await app.query("begin");
  try {
    if (mail) await app.query("select set_config('app.usuario', $1, true)", [await idDe(mail)]);
    return (await app.query(sql)).rows;
  } finally {
    await app.query("rollback");
  }
}

const ingresar = (request: APIRequestContext, email: string) =>
  request.post("/api/auth/sign-in/email", {
    data: { email, password: process.env.CLAVE_INVENTADA },
    headers: { origin: process.env.BETTER_AUTH_URL! },
  });

test.describe("en la base", () => {
  test("el usuario de la app no puede saltear los permisos por fila", async () => {
    const { rows } = await admin.query(
      `select rolsuper or rolbypassrls as saltea, exists (select from pg_tables where tableowner = rolname) as es_duenio
       from pg_roles where rolname = 'hc_app'`,
    );
    expect(rows[0]).toEqual({ saltea: false, es_duenio: false });
  });

  test("todas las tablas del estudio tienen los permisos activados", async () => {
    const { rows } = await admin.query(
      `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
       and not relrowsecurity and relname <> 'migraciones'`,
    );
    expect(rows).toEqual([]);
  });

  for (const tabla of TABLAS) {
    test(`un estudio no ve ${tabla} de otro`, async () => {
      const columna = tabla === "estudios" ? "id" : "estudio_id";
      for (const [mail, slug] of [["duena@aljibe.test", "estudio-aljibe"], ["duena@zaguan.test", "estudio-zaguan"]]) {
        const { id } = (await admin.query("select id from estudios where slug = $1", [slug])).rows[0];
        const total = (await admin.query(`select count(*)::int n from ${tabla} where ${columna} = $1`, [id])).rows[0].n;
        const vistas = await como(mail, `select ${columna} as estudio from ${tabla}`);
        // Ve todo lo suyo y nada más.
        expect(vistas.length).toBe(total);
        expect(vistas.every((f) => f.estudio === id)).toBe(true);
      }
    });
  }

  test("pedir por id una alumna de otro estudio no devuelve nada", async () => {
    const { id } = (
      await admin.query(
        "select a.id from alumnas a join estudios e on e.id = a.estudio_id where e.slug = 'estudio-aljibe' limit 1",
      )
    ).rows[0];
    expect(await como("duena@zaguan.test", `select * from alumnas where id = '${id}'`)).toEqual([]);
    expect(await como("duena@zaguan.test", `select * from contactos where alumna_id = '${id}'`)).toEqual([]);
  });

  test("sin identificarse no se ve ninguna fila", async () => {
    for (const tabla of TABLAS) expect(await como(null, `select 1 from ${tabla}`), tabla).toEqual([]);
  });

  test("la profe no ve cuotas, pagos, teléfonos, recuperaciones ni pausas", async () => {
    // Una alumna de Belén: la ve a ella, pero no que pidió la baja.
    const pide = (await admin.query(`insert into bajas (alumna_id, estudio_id) select a.id, a.estudio_id from alumnas a join estudios e on e.id = a.estudio_id
      where e.slug = 'estudio-aljibe' and a.nombre = 'Flor A.' returning alumna_id`)).rows[0].alumna_id;
    for (const tabla of ["cuotas", "pagos", "cobros", "contactos", "recuperaciones", "pausas", "planes", "planes_alumna", "bajas"]) {
      expect((await como("duena@aljibe.test", `select 1 from ${tabla}`)).length, tabla).toBeGreaterThan(0);
      expect(await como("belen@aljibe.test", `select 1 from ${tabla}`), tabla).toEqual([]);
    }
    await admin.query("delete from bajas where alumna_id = $1", [pide]);
  });

  test("la profe ve sus clases y sus alumnas, no las de otra profe", async () => {
    const clases = await como("belen@aljibe.test", "select distinct profe_id = mi_id() as mia from clases");
    expect(clases).toEqual([{ mia: true }]);
    const nombres = (await como("belen@aljibe.test", "select nombre from alumnas")).map((a) => a.nombre);
    expect(nombres).toContain("Flor A.");
    expect(nombres).not.toContain("Paula G.");
  });

  test("la app no puede leer contraseñas ni escribir en las tablas", async () => {
    await expect(como("duena@aljibe.test", `select * from auth."account"`)).rejects.toThrow(/permission denied/);
    await expect(como("belen@aljibe.test", "delete from pagos")).rejects.toThrow(/permission denied/);
    await expect(como("belen@aljibe.test", "update miembros set rol = 'duena'")).rejects.toThrow(/permission denied/);
  });

  test("dos alumnas no pueden ocupar la misma cama en la misma clase", async () => {
    await admin.query("begin");
    await expect(
      admin.query(
        `insert into lugares (estudio_id, clase_id, alumna_id, cama, tipo)
         select l.estudio_id, l.clase_id, a.id, l.cama, 'recupera'
         from (select * from lugares where falta_avisada is null limit 1) l
         join alumnas a on a.estudio_id = l.estudio_id
          and not exists (select from lugares x where x.clase_id = l.clase_id and x.alumna_id = a.id) limit 1`,
      ),
    ).rejects.toThrow(/una_por_cama/);
    await admin.query("rollback");
  });
});

test.describe("directo al servidor", () => {
  // El límite de intentos ya se prueba en pantallas.spec.ts.
  test.beforeAll(() => admin.query('delete from auth."rateLimit"'));

  test("la profe no recibe pagos ni teléfonos en ninguna respuesta", async ({ request }) => {
    expect((await ingresar(request, "belen@aljibe.test")).status()).toBe(200);
    const cuotas = await request.get("/panel/cuotas");
    const datos = await request.get("/panel/cuotas", { headers: { rsc: "1" } });
    const horarios = await request.get("/panel/horarios");
    const alumnas = await request.get("/panel/alumnas", { headers: { rsc: "1" } });
    const hoy = await request.get("/panel/hoy");
    const semana = await request.get("/panel/semana");
    expect(hoy.status()).toBe(200);
    expect(await semana.text()).toContain("Flor A.");
    for (const r of [cuotas, datos, horarios, alumnas, hoy, semana]) {
      const texto = await r.text();
      expect(texto).not.toContain("+549110000");
      expect(texto).not.toMatch(/Debe \$|Pagó \$|"pagado"/);
      expect(texto).not.toContain("Paula G.");
    }
  });

  test("la dueña sí recibe pagos y teléfonos, solo de su estudio", async ({ request }) => {
    await ingresar(request, "duena@zaguan.test");
    const texto = await (await request.get("/panel/cuotas")).text();
    expect(texto).toContain("+549110000");
    expect(texto).toContain("Zulma A.");
    expect(texto).not.toContain("Flor A.");
  });

  test("sin sesión el servidor manda a ingresar", async ({ request }) => {
    for (const ruta of ["/panel/hoy", "/panel/semana", "/panel/horarios", "/panel/alumnas", "/panel/cuotas"]) {
      const r = await request.get(ruta);
      const texto = await r.text();
      expect(texto).not.toMatch(/Flor A\.|Zulma A\./);
      expect(r.url().endsWith("/ingresar") || texto.includes("/ingresar"), ruta).toBe(true);
    }
  });

  test("nadie puede crearse una cuenta", async ({ request }) => {
    const r = await request.post("/api/auth/sign-up/email", {
      data: { name: "X", email: "x@x.test", password: "una-clave-larga" },
      headers: { origin: process.env.BETTER_AUTH_URL! },
    });
    expect(r.ok()).toBe(false);
  });
});

test("ninguna página se puede mostrar dentro de otra", async ({ request }) => {
  for (const ruta of ["/ingresar", "/estudio-aljibe"]) {
    const h = (await request.get(ruta)).headers();
    expect(h).toMatchObject({ "x-frame-options": "DENY", "x-content-type-options": "nosniff" });
    expect(h["x-powered-by"]).toBeUndefined();
  }
});
