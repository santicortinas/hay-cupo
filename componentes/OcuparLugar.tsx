"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { asignar, buscarCandidatas } from "@/lib/acciones";
import { diaYMes, LIBRE, type Candidata } from "@/lib/formato";
import { Accion } from "./Accion";

/** Quién puede ocupar este lugar: se elige con un toque. */
export function OcuparLugar({ clase, cuando, cama, alHacer }: { clase: string; cuando: string; cama: number; alHacer?: () => void }) {
  const [candidatas, setCandidatas] = useState<Candidata[] | undefined>();
  const [fallo, setFallo] = useState(false);
  useEffect(() => {
    let vigente = true;
    buscarCandidatas(clase).then((c) => vigente && setCandidatas(c), () => vigente && setFallo(true));
    return () => {
      vigente = false;
    };
  }, [clase]);
  if (fallo) return <p role="alert">No pudimos conectarnos. Cerrá este panel y probá de nuevo.</p>;
  if (!candidatas) return <p role="status">Buscando quién puede venir</p>;
  return (
    <>
      {candidatas.length === 0 ? (
        <p>Nadie tiene clases para recuperar, de un plan por mes o sueltas que pueda usar en este horario.</p>
      ) : (
        <>
          <p>Elegí quién viene. Primero están las que recuperan, por fecha de vencimiento.</p>
          <ul className="lista-camas candidatas">
            {candidatas.map((c) => (
              <li key={c.alumna}>
                <span className="quien">
                  <strong>{c.nombre}</strong>
                  <small>
                    {c.recuperacion !== null ? `${c.suelta ? "Tiene una clase suelta" : "Puede recuperar"} hasta el ${diaYMes(c.vence)}` : c.quedan > LIBRE / 2 ? "Tiene pase libre" : `Le ${c.quedan === 1 ? "queda 1 clase" : `quedan ${c.quedan} clases`} de su plan ese mes`}
                  </small>
                </span>
                <Accion
                  accion={asignar}
                  ocultos={{ clase, cama: String(cama), para: `${c.nombre} viene el ${cuando}`, ...(c.recuperacion !== null ? { recuperacion: c.recuperacion } : { alumna: c.alumna }) }}
                  boton={<>Elegir<span className="oculto"> a {c.nombre}</span></>}
                  onHecho={(r) => r.aviso && alHacer?.()}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="ayuda">
        ¿Es una alumna que va a venir siempre? Dale su turno fijo en <Link href="/panel/horarios">Horarios</Link>.
      </p>
    </>
  );
}
