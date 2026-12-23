import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Horarios } from "@/componentes/Horarios";
import { leerAlumnas, leerHorarios, leerProfes } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Horarios" };

export default async function PaginaHorarios() {
  const { usuarioId } = await exigirDuena();
  const [horarios, alumnas, profes] = await Promise.all([leerHorarios(usuarioId), leerAlumnas(usuarioId), leerProfes(usuarioId)]);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo con-acciones">
          <div>
            <h1>Horarios</h1>
            <p>Los cambios valen de acá en adelante. Tocá una cama para elegir quién la tiene fija.</p>
          </div>
          <Link className="boton suave" href="/panel/calendario">Ver el mes</Link>
        </header>
        <Horarios horarios={horarios} alumnas={alumnas} profes={profes} />
      </div>
    </ViewTransition>
  );
}
