import { leerParaExportar } from "@/lib/consultas";
import { fecha } from "@/lib/formato";
import { exigirDuena } from "@/lib/ingreso";
import { planilla } from "@/lib/planilla";

const COLUMNAS = {
  alumnas: [
    { titulo: "Alumna", ancho: 28 }, { titulo: "Teléfono", ancho: 20 }, { titulo: "Horarios", ancho: 46 },
    { titulo: "Plan", ancho: 28 }, { titulo: "Estado", ancho: 12 },
  ],
  cuotas: [
    { titulo: "Mes", ancho: 20, tipo: "mes" as const }, { titulo: "Alumna", ancho: 28 }, { titulo: "Plan", ancho: 28 },
    { titulo: "Monto", ancho: 17, tipo: "plata" as const }, { titulo: "Pagado", ancho: 17, tipo: "plata" as const }, { titulo: "Falta", ancho: 17, tipo: "plata" as const },
    { titulo: "Vence", ancho: 14, tipo: "fecha" as const }, { titulo: "Estado", ancho: 14 },
  ],
};

export async function GET(pedido: Request) {
  const { usuarioId, estudio } = await exigirDuena();
  const que = new URL(pedido.url).searchParams.get("que") === "cuotas" ? "cuotas" : "alumnas";
  const filas = await leerParaExportar(usuarioId, que);
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  const nombre = que === "cuotas" ? "Cuotas" : "Alumnas";
  const archivo = planilla({
    nombre, filas, columnas: COLUMNAS[que], titulo: `${nombre} de ${estudio}`,
    nota: `Descargado el ${fecha(hoy, { day: "numeric", month: "long", year: "numeric" })}. Tiene datos personales: cuidá con quién lo compartís.`,
  });
  return new Response(new Uint8Array(archivo), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${que}-${hoy}.xlsx"`,
      "cache-control": "private, no-store",
    },
  });
}
