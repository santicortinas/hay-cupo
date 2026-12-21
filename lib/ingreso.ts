import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { abrirPool, comoUsuario } from "./base";
import { DEMO, reiniciarDemo } from "./demo";

export const auth = betterAuth({
  // Otro usuario de PostgreSQL: si falla una consulta de la app, no llega a las contraseñas.
  database: abrirPool(process.env.BASE_AUTH_URL),
  emailAndPassword: { enabled: true, disableSignUp: true },
  rateLimit: {
    enabled: true,
    storage: "database",
    customRules: { "/sign-in/email": { window: 60, max: 10 }, "/change-password": { window: 60, max: 10 } },
  },
  // En la demo se entra con un botón, desde el servidor.
  plugins: DEMO ? [nextCookies()] : [],
});

export type Miembro = { usuarioId: string; rol: "duena" | "profe"; nombre: string; estudio: string; claveProvisoria: boolean };

export const exigirMiembro = cache(async (): Promise<Miembro> => {
  const sesion = await auth.api.getSession({ headers: await headers() });
  if (!sesion) redirect("/ingresar");
  const usuarioId = sesion.user.id;
  await reiniciarDemo();
  const { rows } = await comoUsuario(usuarioId, (db) =>
    db.query(
      `select m.rol, m.nombre, e.nombre as estudio, m.clave_provisoria as "claveProvisoria"
       from miembros m join estudios e on e.id = m.estudio_id where m.id = mi_id()`,
    ),
  );
  if (!rows[0]) redirect("/ingresar");
  return { usuarioId, ...rows[0] };
});

export async function exigirDuena() {
  const yo = await exigirMiembro();
  if (yo.rol !== "duena") notFound();
  return yo;
}
