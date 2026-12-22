"use client";
import { useState } from "react";

export function Copiar({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <button type="button" className="boton suave" onClick={() => navigator.clipboard.writeText(texto).then(() => setCopiado(true), () => {})}>
      {copiado ? "Copiado" : "Copiar"}
    </button>
  );
}
