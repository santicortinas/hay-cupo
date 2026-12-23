import type { Metadata } from "next";
import { ViewTransition } from "react";
import { Alumnas } from "@/componentes/Alumnas";
import { leerAlumnas, leerCobros, leerHorarios, leerPlanes } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Alumnas" };

export default async function PaginaAlumnas({ searchParams }: PageProps<"/panel/alumnas">) {
  const { usuarioId } = await exigirDuena();
  const ver = String((await searchParams).ver ?? "");
  const [alumnas, { cobraPausa }, horarios, planes] = await Promise.all([leerAlumnas(usuarioId), leerCobros(usuarioId), leerHorarios(usuarioId), leerPlanes(usuarioId)]);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <Alumnas key={ver} ver={ver} alumnas={alumnas} cobraPausa={cobraPausa} horarios={horarios} planes={planes} />
      </div>
    </ViewTransition>
  );
}
