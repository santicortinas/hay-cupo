import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";
import { abrirPool, comoUsuario } from "./base";
import { DEMO, reiniciarDemo } from "./demo";
import type { MarcaEstudio } from "./formato";
import { CON_MAIL, mandarMail } from "./mail";
import { MARCA } from "./marca";

export const auth = betterAuth({
  // Otro usuario de PostgreSQL: si falla una consulta de la app, no llega a las contraseñas.
  database: abrirPool(process.env.BASE_AUTH_URL),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    revokeSessionsOnPasswordReset: true,
    // Se manda después de responder: lo que tarda no dice si ese mail tiene cuenta.
    sendResetPassword: CON_MAIL ? async ({ user, token }) => after(() => mandarMail(user.email, `Tu contraseña de ${MARCA}`,
      `Hola:\n\nPara elegir una contraseña nueva, abrí este enlace. Sirve una sola vez y vence en 1 hora.\n\n${process.env.BETTER_AUTH_URL}/ingresar/clave?token=${token}\n\nSi no la pediste, no hagas nada: la de siempre sigue funcionando.`)) : undefined,
    // Ya eligió la suya: si era una profe con provisoria, no se la pedimos de nuevo.
    onPasswordReset: async ({ user }) => void (await comoUsuario(user.id, (db) => db.query("select clave_propia()"))),
  },
  // Un mes sin entrar: la alumna lo abre cada tanto desde el celular.
  session: { expiresIn: 60 * 60 * 24 * 30 },
  rateLimit: {
    enabled: true,
    storage: "database",
    customRules: { "/sign-in/email": { window: 60, max: 10 }, "/change-password": { window: 60, max: 10 }, "/request-password-reset": { window: 60, max: 3 }, "/reset-password": { window: 60, max: 10 } },
  },
  // En la demo se entra con un botón, desde el servidor.
  plugins: DEMO ? [nextCookies()] : [],
});

export type Miembro = { usuarioId: string; rol: "duena" | "profe"; nombre: string; estudio: string; claveProvisoria: boolean; marca: MarcaEstudio; sinVer: number };

/** Si se cortó al guardar algo, la entrada explica por qué aparece. */
export async function pedirIngreso(): Promise<never> {
  redirect((await headers()).has("next-action") ? "/ingresar?vencida" : "/ingresar");
}

export const exigirMiembro = cache(async (): Promise<Miembro> => {
  const sesion = await auth.api.getSession({ headers: await headers() });
  if (!sesion) return pedirIngreso();
  const usuarioId = sesion.user.id;
  await reiniciarDemo();
  const { rows } = await comoUsuario(usuarioId, (db) =>
    db.query(
      `select m.rol, m.nombre, e.nombre as estudio, m.clave_provisoria as "claveProvisoria", mi_marca() as marca, avisos_sin_ver() as "sinVer"
       from miembros m join estudios e on e.id = m.estudio_id where m.id = mi_id()`,
    ),
  );
  // Una cuenta sin estudio es de una alumna.
  if (!rows[0]) redirect("/mi");
  return { usuarioId, ...rows[0] };
});

export async function exigirDuena() {
  const yo = await exigirMiembro();
  if (yo.rol !== "duena") notFound();
  return yo;
}
