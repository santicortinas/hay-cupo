import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Calendario } from "@/componentes/Calendario";
import { Pasar, VistasTurnos } from "@/componentes/Pasar";
import { leerAlumnas, leerHorarios, leerMes, leerProfes } from "@/lib/consultas";
import { fecha, quedaLibre } from "@/lib/formato";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Calendario" };

export default async function PaginaCalendario({ searchParams }: PageProps<"/panel/calendario">) {
  const { usuarioId } = await exigirDuena();
  // Las clases se crean unas ocho semanas para adelante: más allá del mes que viene no hay qué mostrar.
  const n = (await searchParams).mes === "1" ? 1 : 0;
  const [{ hoy, mes, clases }, horarios, alumnas, profes] = await Promise.all([
    leerMes(usuarioId, n), leerHorarios(usuarioId), leerAlumnas(usuarioId), leerProfes(usuarioId),
  ]);
  const quedan = horarios.flatMap((h) => h.camas.map(quedaLibre)).filter((q) => q !== null);
  const medias = quedan.filter((q) => q > 0).length;
  const nombre = fecha(mes, { month: "long", year: "numeric" });
  return (
    <ViewTransition>
      <div className="pagina-calendario">
        <header className="titulo con-acciones">
          <div>
            <div className="con-flechas">
              <h1>{nombre[0].toUpperCase() + nombre.slice(1)}</h1>
              <Pasar que="Cambiar de mes" antes={n ? { a: "/panel/calendario", texto: "Este mes" } : undefined} despues={n ? undefined : { a: "?mes=1", texto: "Mes que viene" }} />
            </div>
            <p>
              {quedan.length === 0 ? "No quedan turnos fijos libres." : (
                <>
                  {quedan.length === 1 ? "Queda " : "Quedan "}
                  <strong className="hay">{quedan.length === 1 ? "1 turno fijo libre" : `${quedan.length} turnos fijos libres`}</strong>
                  {medias > 0 && `, ${medias === 1 ? "1 es" : `${medias} son`} de dos semanas por mes`}.
                </>
              )}
            </p>
          </div>
          <VistasTurnos />
        </header>
        {horarios.length ? (
          <Calendario key={mes} hoy={hoy} mes={mes} clases={clases} horarios={horarios} alumnas={alumnas} profes={profes} />
        ) : (
          <div className="vacio">
            <h2>Todavía no hay horarios</h2>
            <p>Agregá el primero en <Link href="/panel/horarios">Horarios</Link> y el calendario se arma solo.</p>
          </div>
        )}
      </div>
    </ViewTransition>
  );
}
