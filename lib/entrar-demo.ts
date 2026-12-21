"use server";
import { createHmac } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { guardarEnlace, huella } from "./alumna";
import { comoUsuario } from "./base";
import { DEMO, reiniciarDemo } from "./demo";
import { auth } from "./ingreso";

export async function entrarDemo(d: FormData) {
  if (!DEMO) notFound();
  if (d.get("rol") === "alumna") {
    // Todas las visitas comparten el mismo enlace: así una no deja afuera a otra.
    const clave = createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update("alumna de la demo").digest("base64url");
    const duena = (await (await auth.$context).internalAdapter.findUserByEmail("duena@aljibe.test"))!.user.id;
    await reiniciarDemo();
    await comoUsuario(duena, (db) => db.query("select dar_acceso(id, $1) from alumnas where nombre = 'Marta S.' and activa", [huella(clave)]));
    await guardarEnlace(clave);
    redirect("/mi");
  }
  const email = d.get("rol") === "profe" ? "belen@aljibe.test" : "duena@aljibe.test";
  await auth.api.signInEmail({ body: { email, password: process.env.CLAVE_INVENTADA! } });
  redirect("/panel/hoy");
}
