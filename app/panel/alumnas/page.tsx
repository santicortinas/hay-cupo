import type { Metadata } from "next";
import { ViewTransition } from "react";
import { Alumnas } from "@/componentes/Alumnas";
import { leerAlumnas, leerCobros } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Alumnas" };

export default async function PaginaAlumnas() {
  const { usuarioId } = await exigirDuena();
  const [alumnas, { cobraPausa }] = await Promise.all([leerAlumnas(usuarioId), leerCobros(usuarioId)]);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <Alumnas alumnas={alumnas} cobraPausa={cobraPausa} />
      </div>
    </ViewTransition>
  );
}
