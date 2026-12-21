"use client";
import { startTransition, use, useActionState, useRef } from "react";
import type { Resultado } from "@/lib/formato";
import { Avisar } from "./Avisos";

// Formulario de una acción del servidor. Se envía a mano para que, si hay un error, lo escrito no se borre.
// Con `confirmar`, el botón `boton` solo abre el paso de confirmación: ahí va lo que va a pasar (en children).
export function Accion({
  accion,
  ocultos,
  boton,
  confirmar,
  limpiar,
  onHecho,
  children,
}: {
  accion: (_: Resultado, datos: FormData) => Promise<Resultado>;
  ocultos?: Record<string, string>;
  boton: React.ReactNode;
  confirmar?: string;
  /** Para los formularios de alta: vacía los campos cuando se guardó. */
  limpiar?: boolean;
  /** Se llama con cada resultado, con aviso o con error. */
  onHecho?: (r: NonNullable<Resultado>) => void;
  children?: React.ReactNode;
}) {
  const avisar = use(Avisar);
  const form = useRef<HTMLFormElement>(null);
  const [resultado, enviar, enviando] = useActionState(async (antes: Resultado, datos: FormData) => {
    avisar("");
    const r = await accion(antes, datos);
    if (r?.aviso) {
      avisar(r.aviso);
      if (limpiar) form.current?.reset();
    }
    if (r) onHecho?.(r);
    return r;
  }, null);
  const formulario = (
    <form
      ref={form}
      className="formulario"
      onSubmit={(e) => {
        e.preventDefault();
        const datos = new FormData(e.currentTarget);
        startTransition(() => enviar(datos));
      }}
    >
      {Object.entries(ocultos ?? {}).map(([nombre, valor]) => (
        <input key={nombre} type="hidden" name={nombre} value={valor} />
      ))}
      {children}
      <p role="alert">{resultado?.error}</p>
      <button className={confirmar ? "boton peligro" : "boton"} disabled={enviando}>
        {enviando ? "Guardando" : (confirmar ?? boton)}
      </button>
    </form>
  );
  if (!confirmar) return formulario;
  return (
    <details className="confirmar">
      <summary className="boton peligro">{boton}</summary>
      {formulario}
    </details>
  );
}
