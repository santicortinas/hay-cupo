"use client";
import { useState } from "react";

/** Abre el menú de compartir del celular. Donde no hay, copia el texto. */
export function Compartir({ texto, children }: { texto: string; children: React.ReactNode }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <>
      <button
        type="button"
        className="enlace"
        onClick={() => {
          if (navigator.share) navigator.share({ text: texto }).catch(() => {});
          else navigator.clipboard?.writeText(texto).then(() => setCopiado(true), () => {});
        }}
      >
        {children}
      </button>
      <span role="status">{copiado && "Copiado"}</span>
    </>
  );
}
