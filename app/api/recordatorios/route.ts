import { timingSafeEqual } from "node:crypto";
import { mandarRecordatorios } from "@/lib/avisos";

export const maxDuration = 60;

// La llama un reloj una vez por día, a la mañana, con la clave. Sirve cualquiera que pueda pedir una dirección con un encabezado.
export async function GET(pedido: Request) {
  const clave = process.env.CRON_SECRET;
  const llega = Buffer.from(pedido.headers.get("authorization") ?? "");
  const espera = Buffer.from(`Bearer ${clave}`);
  if (!clave || llega.length !== espera.length || !timingSafeEqual(llega, espera)) return new Response(null, { status: 404 });
  return Response.json({ enviados: await mandarRecordatorios() });
}
