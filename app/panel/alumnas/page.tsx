import type { Metadata } from "next";
import { ViewTransition } from "react";
import { Alumnas } from "@/componentes/Alumnas";
import { leerAlumnas } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Alumnas" };

export default async function PaginaAlumnas() {
  const { usuarioId } = await exigirDuena();
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <Alumnas alumnas={await leerAlumnas(usuarioId)} />
      </div>
    </ViewTransition>
  );
}
