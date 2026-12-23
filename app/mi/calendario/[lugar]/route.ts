import { leerMarca, leerPanel } from "@/lib/alumna";

const limpio = (t: string) => t.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
const utc = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, "");

/** La clase, para el calendario del celular. */
export async function GET(_: Request, { params }: RouteContext<"/mi/calendario/[lugar]">) {
  const { lugar } = await params;
  const p = await leerPanel();
  const c = p?.clases.find((x) => x.lugar === lugar && !x.cancelada && !x.falta);
  if (!p || !c) return new Response(null, { status: 404 });
  const direccion = (await leerMarca())?.direccion;
  const inicio = Date.parse(`${c.fecha}T${c.hora}-03:00`);
  const evento = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Clases//ES", "BEGIN:VEVENT",
    `UID:${lugar}`, `DTSTAMP:${utc(Date.now())}`, `DTSTART:${utc(inicio)}`,
    // shortcut: una hora fija, porque el estudio no carga cuánto dura; cambiarlo si algún día lo carga.
    `DTEND:${utc(inicio + 3_600_000)}`,
    `SUMMARY:${limpio(`Clase en ${p.estudio}`)}`, `DESCRIPTION:${limpio(`Con ${c.profe}`)}`,
    ...(direccion ? [`LOCATION:${limpio(direccion)}`] : []),
    "END:VEVENT", "END:VCALENDAR", "",
  ];
  return new Response(evento.join("\r\n"), {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'inline; filename="clase.ics"', "cache-control": "private, no-store" },
  });
}
