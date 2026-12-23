"use server";
import { randomInt } from "node:crypto";
import { refresh } from "next/cache";
import { comoUsuario } from "./base";
import { DEMO, EN_DEMO } from "./demo";
import type { Resultado } from "./formato";
import { auth, exigirDuena } from "./ingreso";

// Sin letras que se confundan (l, 1, o, 0): la dueña se la pasa a la profe y ella la cambia.
const LETRAS = "abcdefghijkmnpqrstuvwxyz23456789";
const nuevaClave = () => Array.from({ length: 12 }, () => LETRAS[randomInt(LETRAS.length)]).join("");

const conError = (error: unknown): Resultado => {
  const { code, message } = error as { code?: string; message: string };
  if (code === "P0001") return { error: message };
  console.error("No se pudo guardar:", code, message);
  return { error: "No pudimos guardar el cambio. Probá de nuevo." };
};

export async function agregarProfe(_: Resultado, d: FormData): Promise<Resultado> {
  const { usuarioId } = await exigirDuena();
  if (DEMO) return EN_DEMO;
  const nombre = String(d.get("nombre") ?? "").trim();
  const mail = String(d.get("mail") ?? "").trim().toLowerCase();
  if (!nombre) return { error: "Escribí el nombre." };
  if (mail.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return { error: "Revisá el mail." };
  const { internalAdapter, password } = await auth.$context;
  if (await internalAdapter.findUserByEmail(mail)) return { error: "Ese mail ya tiene una cuenta. Si es una profe que ya está en tu lista, dale una contraseña nueva." };
  const clave = nuevaClave();
  let nueva: string | undefined;
  try {
    nueva = (await internalAdapter.createUser({ email: mail, name: nombre.slice(0, 80), emailVerified: false }, { method: "admin" })).id;
    await internalAdapter.linkAccount({
      userId: nueva, providerId: "credential", accountId: nueva, password: await password.hash(clave),
    });
    await comoUsuario(usuarioId, (db) => db.query("select agregar_profe($1, $2)", [nueva, nombre]));
  } catch (error) {
    // Que no quede una cuenta suelta sin estudio.
    if (nueva) await internalAdapter.deleteUser(nueva).catch(() => {});
    return conError(error);
  }
  refresh();
  return { aviso: `${nombre} ya puede ingresar.`, clave: { mail, clave } };
}

/** El usuario de una profe de este estudio, o nada. RLS ya limita a las filas del estudio de la dueña. */
const usuarioDe = (duena: string, profe: unknown) =>
  comoUsuario(duena, async (db) =>
    (await db.query<{ usuario_id: string }>(
      "select usuario_id from miembros where id::text = $1 and rol = 'profe' and activo", [profe])).rows[0]?.usuario_id);

export async function claveNueva(_: Resultado, d: FormData): Promise<Resultado> {
  const { usuarioId } = await exigirDuena();
  if (DEMO) return EN_DEMO;
  const profe = d.get("profe");
  const usuario = await usuarioDe(usuarioId, profe);
  if (!usuario) return { error: "No encontramos a esa profe." };
  const clave = nuevaClave();
  try {
    const { internalAdapter, password } = await auth.$context;
    await comoUsuario(usuarioId, (db) => db.query("select clave_provisoria($1)", [profe]));
    await internalAdapter.updatePassword(usuario, await password.hash(clave));
    await internalAdapter.deleteUserSessions(usuario);
  } catch (error) {
    return conError(error);
  }
  refresh();
  return { aviso: "La contraseña anterior ya no sirve.", clave: { clave } };
}

export async function sacarProfe(_: Resultado, d: FormData): Promise<Resultado> {
  const { usuarioId } = await exigirDuena();
  if (DEMO) return EN_DEMO;
  const profe = d.get("profe");
  const usuario = await usuarioDe(usuarioId, profe);
  if (!usuario) return { error: "No encontramos a esa profe." };
  try {
    // Desde acá ya no ve nada, aunque fallara el borrado de la cuenta.
    await comoUsuario(usuarioId, (db) => db.query("select sacar_profe($1)", [profe]));
    await (await auth.$context).internalAdapter.deleteUser(usuario);
  } catch (error) {
    return conError(error);
  }
  refresh();
  return { aviso: "Ya no puede ingresar." };
}
