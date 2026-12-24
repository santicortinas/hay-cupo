import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Invitar } from "@/componentes/Invitar";
import { leerAlumnas } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Invitar alumnas" };

export default async function PaginaInvitar() {
  const { usuarioId } = await exigirDuena();
  const alumnas = await leerAlumnas(usuarioId);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <div className="titulo">
          <h1>Invitar alumnas</h1>
          <p>Cada una tiene su propio enlace. Con él crea su cuenta, y la app ya sabe quién es.</p>
        </div>
        <Invitar alumnas={alumnas} />
        <Link className="enlace" href="/panel/alumnas">Volver a Alumnas</Link>
      </div>
    </ViewTransition>
  );
}
