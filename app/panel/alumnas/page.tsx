import type { Metadata } from "next";
import { ViewTransition } from "react";
import { Alumnas } from "@/componentes/Alumnas";
import { leerAlumnas, leerCobros, leerHorarios, leerPlanes } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Alumnas" };

export default async function PaginaAlumnas({ searchParams }: PageProps<"/panel/alumnas">) {
  const { usuarioId } = await exigirDuena();
  const { ver: filtro, alumna, alta } = await searchParams;
  const [ver, abrir] = [String(filtro ?? ""), typeof alumna === "string" ? alumna : undefined];
  const [alumnas, { cobraPausa, exigePago }, horarios, planes] = await Promise.all([leerAlumnas(usuarioId), leerCobros(usuarioId), leerHorarios(usuarioId), leerPlanes(usuarioId)]);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <Alumnas key={`${ver}${abrir ?? ""}`} ver={ver} abrir={abrir} alta={alta === "1"} alumnas={alumnas} cobraPausa={cobraPausa} exigePago={exigePago} horarios={horarios} planes={planes} />
      </div>
    </ViewTransition>
  );
}
