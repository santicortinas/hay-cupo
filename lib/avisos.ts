import "server-only";
import * as webpush from "web-push";
import { comoUsuario } from "./base";
import { diaSemana, diaYMes } from "./formato";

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

type Aviso = { endpoint: string; p256dh: string; auth: string; fecha: string; hora: string };

/** Corre después de cada cambio, ya respondido: si algo falla, el cambio no se pierde. */
export async function avisarLiberadas(usuarioId: string) {
  if (!CLAVE_AVISOS) return;
  try {
    const avisos = await comoUsuario(usuarioId, async (db) =>
      (await db.query<Aviso>("select endpoint, p256dh, auth, fecha::text, hora from avisos_pendientes()")).rows);
    await Promise.all(avisos.filter((a) => esServicio(a.endpoint)).map(async (a) => {
      try {
        await webpush.sendNotification(
          { endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
          JSON.stringify({
            titulo: "Se liberó un lugar",
            texto: `${diaSemana(a.fecha)} ${diaYMes(a.fecha)}, ${a.hora}. Entrá a reservarlo antes que otra.`,
          }),
          {
            vapidDetails: { subject: BETTER_AUTH_URL!.startsWith("https:") ? BETTER_AUTH_URL! : "https://hay-cupo.invalid", publicKey: AVISOS_PUBLICA!, privateKey: AVISOS_PRIVADA! },
            TTL: 12 * 60 * 60, urgency: "high", timeout: 5000,
          },
        );
      } catch (error) {
        const { statusCode, message } = error as { statusCode?: number; message: string };
        // El dispositivo ya no existe o sacó el permiso.
        if (statusCode === 404 || statusCode === 410) await comoUsuario("", (db) => db.query("select suscripcion_vencida($1)", [a.endpoint]));
        else console.error("Aviso sin mandar:", statusCode, message);
      }
    }));
  } catch (error) {
    console.error("No se pudieron buscar los avisos:", (error as Error).message);
  }
}
