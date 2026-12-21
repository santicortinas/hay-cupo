"use client";
import { createContext, use, useRef, useState } from "react";

export const Avisar = createContext<(texto: string) => void>(() => {});

// El aviso vive afuera del formulario: muchas acciones lo hacen desaparecer al guardar.
// También se lo pasa al Avisos de más arriba, para que se vea aunque el diálogo desaparezca.
export function Avisos({ children }: { children: React.ReactNode }) {
  const [texto, setTexto] = useState("");
  const arriba = use(Avisar);
  const aviso = useRef<HTMLParagraphElement>(null);
  const decir = (t: string) => {
    setTexto(t);
    arriba(t);
    // Si lo que tenía el foco desapareció con el cambio, el foco pasa al aviso.
    if (t) setTimeout(() => (!document.activeElement || document.activeElement === document.body) && aviso.current?.focus(), 600);
  };
  return (
    <Avisar value={decir}>
      <p role="status" className="hecho" tabIndex={-1} ref={aviso}>
        {texto}
      </p>
      {children}
    </Avisar>
  );
}
