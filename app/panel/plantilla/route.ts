import { leerPlanes } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";
import { planilla } from "@/lib/planilla";

/** La plantilla para cargar varias alumnas juntas. La lee leerPlantilla, en lib/acciones.ts. */
export async function GET() {
  const { usuarioId } = await exigirDuena();
  const planes = (await leerPlanes(usuarioId)).filter((p) => p.activo && !p.sueltas).map((p) => p.nombre);
  const archivo = planilla({
    nombre: "Alumnas", titulo: "Tus alumnas", nota: "Una por fila. Solo el nombre es obligatorio. No cambies los títulos de las columnas.",
    columnas: [{ titulo: "Nombre", ancho: 34 }, { titulo: "Teléfono", ancho: 24 }, { titulo: "Plan", ancho: 34 }],
    filas: [["Ejemplo: Mariela Gómez", "11 5555 0000", planes[0] ?? ""], ...Array.from({ length: 300 }, () => ["", "", ""])],
    elegir: { columna: 2, valores: planes },
  });
  return new Response(new Uint8Array(archivo), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="plantilla-alumnas.xlsx"',
      "cache-control": "private, no-store",
    },
  });
}
