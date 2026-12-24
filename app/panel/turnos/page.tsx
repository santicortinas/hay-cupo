import type { Metadata } from "next";
import { ViewTransition } from "react";
import { ParaOfrecer } from "@/componentes/Calendario";
import { Copiar } from "@/componentes/Copiar";
import { VistasTurnos } from "@/componentes/Pasar";
import { leerAlumnas, leerHorarios } from "@/lib/consultas";
import { DIAS, quedaLibre, SEMANAS } from "@/lib/formato";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Turnos fijos libres" };

export default async function PaginaTurnos() {
  const { usuarioId } = await exigirDuena();
  const [horarios, alumnas] = await Promise.all([leerHorarios(usuarioId), leerAlumnas(usuarioId)]);
  const cuantos = horarios.flatMap((h) => h.camas.map(quedaLibre)).filter((q) => q !== null).length;
  // Para pegar en WhatsApp.
  const lista = DIAS.flatMap((d, i) => {
    const horas = horarios.filter((h) => h.dia === i + 1).flatMap((h) => {
      const quedan = h.camas.map(quedaLibre);
      const mitades = ([1, 2] as const).filter((s) => quedan.includes(s));
      return quedan.includes(0) ? [h.hora] : mitades.length ? [`${h.hora} (${mitades.map((s) => SEMANAS[s]).join(" o ")})`] : [];
    });
    return horas.length ? [`${d}: ${new Intl.ListFormat("es").format(horas)}`] : [];
  });
  return (
    <ViewTransition>
      <div className="pagina-calendario">
        <header className="titulo con-acciones">
          <div>
            <h1>Turnos fijos libres</h1>
            <p>{cuantos ? `${cuantos === 1 ? "1 lugar" : `${cuantos} lugares`}. El número dice cuántas camas hay.` : "No queda ninguno. Para liberar una cama o sumar otra, andá a Horarios."}</p>
          </div>
          <div className="acciones-titulo">
            {cuantos > 0 && <Copiar texto={["Turnos fijos libres:", ...lista].join("\n")}>Copiar la lista</Copiar>}
            <VistasTurnos lista />
          </div>
        </header>
        <ParaOfrecer horarios={horarios} alumnas={alumnas} />
      </div>
    </ViewTransition>
  );
}
