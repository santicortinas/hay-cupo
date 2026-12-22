import { leerParaExportar } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

// Con "=", "+", "-" o "@" adelante, Excel lo tomaría como una fórmula.
const celda = (v: string | number | null) => {
  const texto = String(v ?? "");
  return `"${(typeof v === "string" && /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto).replaceAll('"', '""')}"`;
};

export async function GET(pedido: Request) {
  const { usuarioId } = await exigirDuena();
  const que = new URL(pedido.url).searchParams.get("que") === "cuotas" ? "cuotas" : "alumnas";
  const filas = await leerParaExportar(usuarioId, que);
  const titulos = que === "cuotas" ? ["Mes", "Alumna", "Plan", "Monto", "Pagado", "Vence"] : ["Alumna", "Teléfono", "Horarios", "Plan", "Estado"];
  // La marca del principio y el punto y coma son para que Excel en español lo abra bien.
  return new Response(`\ufeff${[titulos, ...filas].map((f) => f.map(celda).join(";")).join("\r\n")}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${que}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
