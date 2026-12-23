"use client";
import { useEffect, useRef, useState } from "react";
import { Avisos } from "./Avisos";

// Elemento compartido: lo que tocaste se convierte en su detalle, y al cerrar vuelve a su lugar.
function transformar(de: HTMLElement, a: HTMLElement, cambiar: () => void) {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return cambiar();
  de.style.viewTransitionName = "clase";
  document
    .startViewTransition(() => {
      de.style.viewTransitionName = "";
      a.style.viewTransitionName = "clase";
      cambiar();
    })
    .finished.finally(() => (a.style.viewTransitionName = ""));
}

// Botón que abre un diálogo. Con `perezoso`, el contenido se arma recién al abrir (para listas largas).
export function Detalle({
  id,
  titulo,
  subtitulo,
  contenido,
  perezoso,
  yaAbierto,
  children,
  ...props
}: {
  id: string;
  titulo: React.ReactNode;
  subtitulo?: React.ReactNode;
  contenido: React.ReactNode;
  perezoso?: boolean;
  /** Se abre solo al entrar, cuando se llega desde un enlace. */
  yaAbierto?: boolean;
} & React.ComponentProps<"button">) {
  const boton = useRef<HTMLButtonElement>(null);
  const dialogo = useRef<HTMLDialogElement>(null);
  const [abierto, setAbierto] = useState(false);
  const origen = () => boton.current!.closest<HTMLElement>("[data-clase]") ?? boton.current!;
  const mostrar = () => {
    if (dialogo.current!.open) return;
    setAbierto(true);
    dialogo.current!.showModal();
    // Una entrada en el historial: «atrás» cierra la ventana en vez de salir de la pantalla.
    history.pushState(null, "");
  };
  const abrir = () => transformar(origen(), dialogo.current!, mostrar);
  const cerrar = () => history.back();
  useEffect(() => {
    if (yaAbierto) mostrar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // Siempre atento: si esperara a que se dibuje, un «atrás» muy rápido no la cerraría.
    const alVolver = () => {
      if (dialogo.current?.open) transformar(dialogo.current, origen(), () => dialogo.current?.close());
    };
    addEventListener("popstate", alVolver);
    return () => removeEventListener("popstate", alVolver);
  }, []);
  return (
    <>
      <button type="button" {...props} ref={boton} onClick={abrir}>
        {children}
      </button>
      <dialog
        ref={dialogo}
        className="detalle"
        aria-labelledby={id}
        onCancel={(e) => {
          e.preventDefault();
          cerrar();
        }}
        onClose={() => setAbierto(false)}
        onClick={(e) => e.target === dialogo.current && cerrar()}
      >
        <div className="detalle-cuerpo">
          <header>
            <div>
              <h2 id={id}>{titulo}</h2>
              {subtitulo && <p>{subtitulo}</p>}
            </div>
            <button type="button" className="boton suave" onClick={cerrar}>
              Cerrar
            </button>
          </header>
          {(!perezoso || abierto) && <Avisos key={String(abierto)}>{contenido}</Avisos>}
        </div>
      </dialog>
    </>
  );
}
