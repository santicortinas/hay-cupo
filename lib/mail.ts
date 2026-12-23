import "server-only";
import { DEMO } from "./demo";

const { MAIL_CLAVE, MAIL_DESDE, MAIL_URL = "https://api.resend.com/emails" } = process.env;

/** Sin servicio de mails, la pantalla de recuperar la contraseña explica a quién pedirla. */
export const CON_MAIL = !DEMO && !!MAIL_CLAVE && !!MAIL_DESDE;

export async function mandarMail(para: string, asunto: string, texto: string) {
  try {
    const r = await fetch(MAIL_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${MAIL_CLAVE}`, "content-type": "application/json", "user-agent": "app/1.0" },
      body: JSON.stringify({ from: MAIL_DESDE, to: [para], subject: asunto, text: texto }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) console.error("Mail sin mandar:", r.status);
  } catch (error) {
    console.error("Mail sin mandar:", (error as Error).name);
  }
}
