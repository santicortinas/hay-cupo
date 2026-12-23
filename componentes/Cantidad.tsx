"use client";
import { useState } from "react";

/** Un número con las opciones más usadas a un toque. */
export function Cantidad({ etiqueta, opciones, max, inicial }: { etiqueta: string; opciones: number[]; max: number; inicial?: number }) {
  const [n, setN] = useState(String(inicial ?? ""));
  return (
    <>
      <div className="filtros" role="group" aria-label="Las más usadas">
        {opciones.map((o) => (
          <button key={o} type="button" aria-pressed={n === String(o)} onClick={() => setN(String(o))}>
            {o}
          </button>
        ))}
      </div>
      <label>
        {etiqueta}
        <input name="cuantas" type="number" inputMode="numeric" min={1} max={max} value={n} onChange={(e) => setN(e.target.value)} required />
      </label>
    </>
  );
}
