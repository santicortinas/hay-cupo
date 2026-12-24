import "server-only";
import * as webpush from "web-push";
import { comoUsuario } from "./base";
import { diaSemana, diaYMes, textoAviso, type AvisoGuardado, type ResumenDia } from "./formato";

const { AVISOS_PUBLICA, AVISOS_PRIVADA, BETTER_AUTH_URL } = process.env;
/** Sin claves, la app funciona igual y no ofrece los avisos. */
export const CLAVE_AVISOS = AVISOS_PUBLICA && AVISOS_PRIVADA ? AVISOS_PUBLICA : null;

// La dirección la manda el navegador: solo se aceptan los servicios de avisos conocidos.
const SERVICIOS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)+notify\.windows\.com)$/;
export const esServicio = (endpoint: string) => {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && !u.username && SERVICIOS.test(u.hostname);
  } catch {
    return false;
  }
};

type Dispositivo = { endpoint: string; p256dh: string; auth: string };
type Aviso = { endpoint: string; p256dh: string; auth: string; fecha: string; hora: string };

async function mandar(a: Dispositivo, titulo: string, texto: string, ir = "/mi") {
  if (!esServicio(a.endpoint)) return false;
  try {
    await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, JSON.stringify({ titulo, texto, ir }), {
      vapidDetails: { subject: BETTER_AUTH_URL!.startsWith("https:") ? BETTER_AUTH_URL! : "https://hay-cupo.invalid", publicKey: AVISOS_PUBLICA!, privateKey: AVISOS_PRIVADA! },
      TTL: 12 * 60 * 60, urgency: "high", timeout: 5000,
    });
    return true;
  } catch (error) {
    const { statusCode, message } = error as { statusCode?: number; message: string };
    // El dispositivo ya no existe o sacó el permiso.
    if (statusCode === 404 || statusCode === 410) await comoUsuario("", (db) => db.query("select suscripcion_vencida($1)", [a.endpoint]));
    else console.error("Aviso sin mandar:", statusCode, message);
    return false;
  }
}

type Recordatorio = Dispositivo & { hora: string; profe: string; limite: string | null; limite_hoy: boolean };
export const textoRecordatorio = (r: Pick<Recordatorio, "hora" | "profe" | "limite" | "limite_hoy">) =>
  `A las ${r.hora}, con ${r.profe}. ${r.limite
    ? `Si no podés ir, avisá antes de las ${r.limite} de ${r.limite_hoy ? "hoy" : "mañana"}.`
    : "Si no podés ir, avisá igual: otra puede usar tu lugar."}`;

/** Le recuerda la clase de mañana a cada una que activó los avisos. Devuelve cuántos salieron. */
export async function mandarRecordatorios() {
  if (!CLAVE_AVISOS) return 0;
  const lista = await comoUsuario("", async (db) => (await db.query<Recordatorio>("select * from recordatorios_pendientes()")).rows);
  let enviados = 0;
  // De a 20, para no abrir cientos de conexiones juntas.
  for (let i = 0; i < lista.length; i += 20)
    enviados += (await Promise.all(lista.slice(i, i + 20).map((r) => mandar(r, "Mañana tenés clase", textoRecordatorio(r))))).filter(Boolean).length;
  return enviados;
}

/** El resumen de la mañana de cada dueña. Queda en la campanita aunque no tenga los avisos del celular. */
export async function mandarResumenes() {
  const lista = await comoUsuario("", async (db) => (await db.query<Dispositivo & { datos: ResumenDia }>("select * from resumenes_pendientes()")).rows);
  if (!CLAVE_AVISOS) return 0;
  let enviados = 0;
  for (let i = 0; i < lista.length; i += 20)
    enviados += (await Promise.all(lista.slice(i, i + 20).map((r) => {
      const { titulo, texto } = textoAviso({ tipo: "resumen", cosas: [{ datos: r.datos } as AvisoGuardado["cosas"][number]] }, false);
      return mandar(r, titulo, texto, "/panel/avisos");
    }))).filter(Boolean).length;
  return enviados;
}

/** Una semana antes de cada mes. A la dueña le queda en la campanita. No manda nada al celular. */
export async function crearCuotasQueVienen() {
  await comoUsuario("", (db) => db.query("select cuotas_del_mes_que_viene()"));
  return 0;
}

/** Corre después de cada cambio, ya respondido: si algo falla, el cambio no se pierde. */
export async function mandarAvisos(usuarioId: string) {
  if (!CLAVE_AVISOS) return;
  try {
    const [liberadas, avisos] = await comoUsuario(usuarioId, async (db) => [
      (await db.query<Aviso>("select endpoint, p256dh, auth, fecha::text, hora from avisos_pendientes()")).rows,
      (await db.query<Dispositivo & { alumna: boolean } & Pick<AvisoGuardado, "tipo" | "cosas">>("select * from avisos_sin_mandar()")).rows,
    ] as const);
    await Promise.all([
      ...liberadas.map((a) => mandar(a, "Se liberó un lugar", `${diaSemana(a.fecha)} ${diaYMes(a.fecha)}, ${a.hora}. Entrá a reservarlo antes que otra.`)),
      ...avisos.map((a) => {
        const { titulo, texto } = textoAviso(a, a.alumna);
        return mandar(a, titulo, texto, a.alumna ? "/mi/avisos" : "/panel/avisos");
      }),
    ]);
  } catch (error) {
    console.error("No se pudieron buscar los avisos:", (error as Error).message);
  }
}
