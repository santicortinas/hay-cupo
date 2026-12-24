"use server";
import { exigirSesion, huella } from "./alumna";
import { comoUsuario } from "./base";
import { DEMO, EN_DEMO } from "./demo";
import { ejecutarComo } from "./ejecutar";
import { normalizarTelefono, type Resultado } from "./formato";
import { auth } from "./ingreso";
import { refresh } from "next/cache";

const leerInvitacion = async (clave: string) =>
  (await comoUsuario("", (db) => db.query<{ i: { nombre: string; estudio: string; usuario: string | null } }>(
    "select invitacion($1) as i", [huella(clave)]))).rows[0].i;

const conError = (error: unknown) => {
  const { code, message } = error as { code?: string; message: string };
  if (code === "P0001") return { error: message };
  console.error("Invitación:", code, message);
  return { error: "No pudimos conectarnos. Probá de nuevo." };
};

/** De quién es la invitación. Con mail, ya tiene cuenta y va a elegir otra contraseña. */
export async function verInvitacion(clave: string): Promise<{ error: string } | { nombre: string; estudio: string; mail: string | null }> {
  try {
    const { nombre, estudio, usuario } = await leerInvitacion(String(clave));
    const mail = usuario && (await (await auth.$context).internalAdapter.findUserById(usuario))?.email;
    return { nombre, estudio, mail: mail || null };
  } catch (error) {
    return conError(error);
  }
}

/** Crea la cuenta, o cambia la contraseña si ya tenía. Devuelve el mail para ingresar. */
export async function usarInvitacion(clave: string, escrito: string, nueva: string): Promise<{ error: string } | { mail: string }> {
  if (DEMO) return EN_DEMO;
  const h = huella(String(clave));
  const mail = String(escrito).trim().toLowerCase();
  if (typeof nueva !== "string" || nueva.length < 8 || nueva.length > 128) return { error: "La contraseña tiene que tener entre 8 y 128 caracteres." };
  const { internalAdapter, password } = await auth.$context;
  let creado: string | undefined;
  try {
    const { nombre, usuario } = await leerInvitacion(String(clave));
    const cifrada = await password.hash(nueva);
    if (usuario) {
      // Primero se gasta: si dos la usan a la vez, una sola cambia la contraseña.
      await comoUsuario("", (db) => db.query("select aceptar_invitacion($1, $2)", [h, usuario]));
      await internalAdapter.updatePassword(usuario, cifrada);
      await internalAdapter.deleteUserSessions(usuario);
      return { mail: (await internalAdapter.findUserById(usuario))!.email };
    }
    if (mail.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return { error: "Revisá el mail." };
    if (await internalAdapter.findUserByEmail(mail)) return { error: "Ese mail ya tiene una cuenta. Usá otro." };
    creado = (await internalAdapter.createUser({ email: mail, name: nombre, emailVerified: false }, { method: "admin" })).id;
    await internalAdapter.linkAccount({ userId: creado, providerId: "credential", accountId: creado, password: cifrada });
    await comoUsuario("", (db) => db.query("select aceptar_invitacion($1, $2)", [h, creado]));
    return { mail };
  } catch (error) {
    // Que no quede una cuenta suelta.
    if (creado) await internalAdapter.deleteUser(creado).catch(() => {});
    return conError(error);
  }
}

async function comoAlumna(sql: string, datos: unknown[], aviso: string | ((r: any) => string)): Promise<Resultado> {
  // Los ids vienen del navegador: uno mal escrito no tiene que llegar como error raro.
  if (!/^[0-9a-f-]{36}$/.test(String(datos[0]))) return { error: "No encontramos esa clase." };
  const r = await ejecutarComo(await exigirSesion(), sql, datos, aviso);
  if (!r?.error) return r;
  // Algo cambió desde que cargó la página (otra pestaña, otra alumna): se muestra lo de ahora.
  refresh();
  // Va como aviso porque al actualizar puede desaparecer el formulario. Los mensajes de la base están escritos para la dueña.
  return { aviso: r.error.replace(/^La alumna ya está anotada/, "Ya estás anotada").replace(/^La alumna ya llegó/, "Ya llegaste").replace(/^La alumna ya usó las clases de su plan/, "Ya usaste las clases de tu plan").replace(/^La alumna está en pausa/, "Estás en pausa") };
}

export async function avisarFalta(_: Resultado, d: FormData) {
  return comoAlumna("alumna_falta($1)", [d.get("lugar")], (bien) =>
    d.has("plan")
      ? bien ? `Listo, avisaste que no vas. ${d.get("plan") === "si" ? "La clase vuelve a tu plan." : "Hablá con tu estudio por esa clase."}` : "Listo, avisaste que no vas. Fue tarde: cuenta como usada."
      : bien && d.has("suelta") ? "Listo, avisaste que no vas. La clase vuelve a tus clases sueltas."
      : bien ? "Listo, avisaste que no vas. Tenés una clase para recuperar." : "Listo, avisaste que no vas. Fue tarde para recuperarla.");
}

export async function volverAVenir(_: Resultado, d: FormData) {
  return comoAlumna("alumna_vuelve($1)", [d.get("lugar")], "Listo, tu lugar es tuyo de nuevo. Te esperan.");
}

export async function reservarClase(_: Resultado, d: FormData) {
  return comoAlumna("alumna_reservar($1)", [d.get("clase")], `Listo, el lugar es tuyo.${d.has("cuando") ? ` Te esperan el ${String(d.get("cuando")).slice(0, 80)}.` : ""}`);
}

export async function cambiarClase(_: Resultado, d: FormData) {
  const clase = String(d.get("clase"));
  if (!/^[0-9a-f-]{36}$/.test(clase)) return { error: "No encontramos esa clase." };
  return comoAlumna("alumna_cambiar($1, $2)", [d.get("lugar"), clase], `Listo, cambiaste tu clase. Te esperan el ${String(d.get("cuando")).slice(0, 80)}.`);
}

export async function guardarTelefono(_: Resultado, d: FormData) {
  if (DEMO) return EN_DEMO;
  const telefono = normalizarTelefono(String(d.get("telefono") ?? ""));
  if (!telefono) return { error: "Revisá el teléfono: característica y número, sin 0 ni 15." };
  return ejecutarComo(await exigirSesion(), "alumna_telefono($1)", [telefono], "Guardamos tu teléfono.");
}

export async function opinar(_: Resultado, d: FormData) {
  const puntaje = Number(d.get("puntaje"));
  if (!Number.isInteger(puntaje) || puntaje < 1 || puntaje > 5) return { error: "Elegí cómo estuvo la clase." };
  return comoAlumna("alumna_opinar($1, $2, $3)", [d.get("lugar"), puntaje, String(d.get("texto") ?? "")], "Gracias. Lo va a leer la dueña del estudio.");
}

export async function pedirBaja(_: Resultado, d: FormData) {
  const pedir = d.get("pedir") === "si";
  return ejecutarComo(await exigirSesion(), "alumna_baja($1)", [pedir],
    pedir ? "Listo, le avisamos a tu estudio." : "Listo, seguís en el estudio.");
}

export async function cambiarAlerta(_: Resultado, d: FormData) {
  const poner = d.get("poner") === "si";
  return comoAlumna("alumna_alerta($1, $2)", [d.get("clase"), poner],
    poner ? "Listo. Si se libera un lugar, te avisamos en Inicio." : "Listo, no te avisamos más por esa clase.");
}
