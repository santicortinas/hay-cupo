"use server";
import { randomBytes } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { huella } from "./alumna";
import { comoUsuario } from "./base";
import { DEMO, reiniciarDemo } from "./demo";
import { auth } from "./ingreso";

export async function entrarDemo(d: FormData) {
  if (!DEMO) notFound();
  const rol = d.get("rol");
  if (rol === "alumna") await prepararAlumna();
  const email = rol === "alumna" ? ALUMNA : rol === "profe" ? "belen@aljibe.test" : "duena@aljibe.test";
  await auth.api.signInEmail({ body: { email, password: process.env.CLAVE_INVENTADA! } });
  redirect(rol === "alumna" ? "/mi" : "/panel/hoy");
}

const ALUMNA = "marta@aljibe.test";

// Los datos se borran cada día, pero su cuenta de ingreso queda: acá se crea la primera vez y se vuelve a unir.
async function prepararAlumna() {
  await reiniciarDemo();
  const { internalAdapter, password } = await auth.$context;
  let usuario = (await internalAdapter.findUserByEmail(ALUMNA))?.user.id;
  if (!usuario) {
    usuario = (await internalAdapter.createUser({ email: ALUMNA, name: "Marta S.", emailVerified: false }, { method: "admin" })).id;
    await internalAdapter.linkAccount({
      userId: usuario, providerId: "credential", accountId: usuario, password: await password.hash(process.env.CLAVE_INVENTADA!),
    });
  }
  const duena = (await internalAdapter.findUserByEmail("duena@aljibe.test"))!.user.id;
  const h = huella(randomBytes(32).toString("hex"));
  await comoUsuario(duena, async (db) => {
    if ((await db.query("select from cuentas_alumna where usuario_id = $1", [usuario])).rowCount) return;
    // Otra visita pudo borrar a Marta: entonces entra como cualquier otra.
    await db.query("select dar_acceso((select id from alumnas where activa order by nombre <> 'Marta S.', nombre limit 1), $1)", [h]);
    await db.query("select aceptar_invitacion($1, $2)", [h, usuario]);
  });
}
