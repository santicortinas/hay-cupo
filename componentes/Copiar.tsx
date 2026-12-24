"use client";
import { useState } from "react";

export function Copiar({ texto, children = "Copiar" }: { texto: string; children?: React.ReactNode }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <button type="button" className="boton suave" onClick={() => navigator.clipboard.writeText(texto).then(() => setCopiado(true), () => {})}>
      {copiado ? "Copiado" : children}
    </button>
  );
}
