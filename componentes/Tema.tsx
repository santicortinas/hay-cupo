"use client";
import { useEffect, useState } from "react";

const TEMAS = [["", "Como el dispositivo"], ["claro", "Claro"], ["oscuro", "Oscuro"]] as const;

/** Se guarda en este dispositivo. app/layout.tsx lo aplica al abrir. */
export function Tema() {
  const [tema, setTema] = useState<string>();
  useEffect(() => setTema(document.documentElement.dataset.tema ?? ""), []);
  const elegir = (t: string) => {
    setTema(t);
    if (t) document.documentElement.dataset.tema = t;
    else delete document.documentElement.dataset.tema;
    try {
      if (t) localStorage.setItem("tema", t);
      else localStorage.removeItem("tema");
    } catch {
      // Sin lugar donde guardarlo, dura hasta cerrar.
    }
  };
  return (
    <section className="seccion" aria-labelledby="t-tema">
      <h2 id="t-tema">Colores de la pantalla</h2>
      <div className="filtros" role="group" aria-labelledby="t-tema">
        {TEMAS.map(([t, nombre]) => (
          <button key={t} type="button" aria-pressed={tema === t} onClick={() => elegir(t)}>
            {nombre}
          </button>
        ))}
      </div>
    </section>
  );
}
