import { timingSafeEqual } from "node:crypto";
import { mandarRecordatorios, mandarResumenes } from "@/lib/avisos";

export const maxDuration = 60;

// La llama un reloj una vez por día, a la mañana, con la clave. Sirve cualquiera que pueda pedir una dirección con un encabezado.
export async function GET(pedido: Request) {
  const clave = process.env.CRON_SECRET;
  const llega = Buffer.from(pedido.headers.get("authorization") ?? "");
  const espera = Buffer.from(`Bearer ${clave}`);
  if (!clave || llega.length !== espera.length || !timingSafeEqual(llega, espera)) return new Response(null, { status: 404 });
  // Si uno falla, el otro sale igual. Repetirlo no manda nada dos veces.
  const partes = await Promise.allSettled([mandarRecordatorios(), mandarResumenes()]);
  for (const p of partes) if (p.status === "rejected") console.error("Avisos del día:", (p.reason as Error).message);
  return Response.json({ enviados: partes.reduce((n, p) => n + (p.status === "fulfilled" ? p.value : 0), 0) }, { status: partes.some((p) => p.status === "rejected") ? 500 : 200 });
}
