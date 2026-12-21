"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { asignar, buscarCandidatas } from "@/lib/acciones";
import { diaYMes, type Candidata } from "@/lib/formato";
import { Accion } from "./Accion";

/** Quién puede ocupar este lugar: se elige con un toque. */
export function OcuparLugar({ clase, cama, alHacer }: { clase: string; cama: number; alHacer?: () => void }) {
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
        <p>Nadie tiene una clase para recuperar en este horario.</p>
      ) : (
        <>
          <p>Elegí quién viene a recuperar su clase. Primero está la que se le vence antes.</p>
          <ul className="lista-camas candidatas">
            {candidatas.map((c) => (
              <li key={c.recuperacion}>
                <span className="quien">
                  <strong>{c.nombre}</strong>
                  <small>Puede recuperar hasta el {diaYMes(c.vence)}</small>
                </span>
                <Accion
                  accion={asignar}
                  ocultos={{ clase, cama: String(cama), recuperacion: c.recuperacion }}
                  boton={<>Elegir<span className="oculto"> a {c.nombre}</span></>}
                  onHecho={(r) => r.aviso && alHacer?.()}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="ayuda">
        ¿Es una alumna que va a venir siempre? Dale su lugar fijo en <Link href="/panel/horarios">Horarios</Link>.
      </p>
    </>
  );
}
