"use client";
import { useState } from "react";

/** Lo que tiene agendado y lo que se canceló, por separado. Sin canceladas no hay pestañas. */
export function Pestanas({ agendadas, canceladas, cuantas }: { agendadas: React.ReactNode; canceladas: React.ReactNode; cuantas: number }) {
  const [elegida, elegir] = useState(false);
  const otras = elegida && cuantas > 0;
  return (
    <>
      {cuantas > 0 && (
        <div className="pestanas" role="group" aria-label="Qué clases ver">
          <button type="button" aria-pressed={!otras} onClick={() => elegir(false)}>Agendadas</button>
          <button type="button" aria-pressed={otras} onClick={() => elegir(true)}>Canceladas <span>{cuantas}</span></button>
        </div>
      )}
      <div hidden={otras}>{agendadas}</div>
      <div hidden={!otras}>{canceladas}</div>
    </>
  );
}
