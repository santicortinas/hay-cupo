import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { CargarAlumnas } from "@/componentes/CargarAlumnas";
import { leerAlumnas, leerPlanes } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Cargar varias alumnas" };

export default async function PaginaCargar() {
  const { usuarioId } = await exigirDuena();
  const [alumnas, planes] = await Promise.all([leerAlumnas(usuarioId), leerPlanes(usuarioId)]);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <div className="titulo">
          <h1>Cargar varias alumnas</h1>
          <p>Con nuestra plantilla de Excel. Antes de guardar, ves cómo queda.</p>
        </div>
        <CargarAlumnas
          alumnas={alumnas.map((a) => ({ nombre: a.nombre, telefono: a.telefono }))}
          planes={planes.filter((p) => p.activo && !p.sueltas).map((p) => ({ id: p.id, nombre: p.nombre }))}
        />
        <Link className="enlace" href="/panel/alumnas">Volver a Alumnas</Link>
      </div>
    </ViewTransition>
  );
}
