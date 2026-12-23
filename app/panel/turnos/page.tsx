import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { ParaOfrecer } from "@/componentes/Calendario";
import { leerAlumnas, leerHorarios } from "@/lib/consultas";
import { quedaLibre } from "@/lib/formato";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Turnos fijos libres" };

export default async function PaginaTurnos() {
  const { usuarioId } = await exigirDuena();
  const [horarios, alumnas] = await Promise.all([leerHorarios(usuarioId), leerAlumnas(usuarioId)]);
  const hay = horarios.some((h) => h.camas.some((k) => quedaLibre(k) !== null));
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo con-acciones">
          <div>
            <h1>Turnos fijos libres</h1>
            <p>{hay ? "Lo que le podés ofrecer a quien quiere venir siempre el mismo día. Si es nueva, primero agregala en Alumnas." : "No queda ninguno. Para liberar una cama o sumar otra, andá a Horarios."}</p>
          </div>
          <Link className="boton suave" href="/panel/calendario">Ver el mes</Link>
        </header>
        <ParaOfrecer horarios={horarios} alumnas={alumnas} />
      </div>
    </ViewTransition>
  );
}
