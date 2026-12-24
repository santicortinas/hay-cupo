"use client";
import { unstable_rethrow, useRouter } from "next/navigation";
import { startTransition, use, useActionState, useEffect, useRef } from "react";
import type { Resultado } from "@/lib/formato";
import { Avisar, Turno } from "./Avisos";

// Formulario de una acción del servidor. Se envía a mano para que, si hay un error, lo escrito no se borre.
// Con `confirmar`, el botón `boton` solo abre el paso de confirmación: ahí va lo que va a pasar (en children).
export function Accion({
  accion,
  ocultos,
  boton,
  confirmar,
  tranquilo,
  quieta,
  prendido,
  limpiar,
  onHecho,
  children,
}: {
  accion: (_: Resultado, datos: FormData) => Promise<Resultado>;
  ocultos?: Record<string, string>;
  boton: React.ReactNode;
  confirmar?: string;
  /** Pide confirmar, pero no borra ni cancela nada: sin rojo. */
  tranquilo?: boolean;
  /** Tras un corte no actualiza la pantalla: lo que mostraba es lo que frena un pago repetido. */
  quieta?: boolean;
  /** El botón es un interruptor, y así está ahora. */
  prendido?: boolean;
  /** Para los formularios de alta: vacía los campos cuando se guardó. */
  limpiar?: boolean;
  /** Se llama con cada resultado, con aviso o con error. */
  onHecho?: (r: NonNullable<Resultado>) => void;
  children?: React.ReactNode;
}) {
  const avisar = use(Avisar);
  const router = useRouter();
  const turno = use(Turno);
  const ahora = useRef(turno);
  useEffect(() => {
    ahora.current = turno;
  }, [turno]);
  const form = useRef<HTMLFormElement>(null);
  const [resultado, enviar, enviando] = useActionState(async (antes: (Resultado & { en?: number }) | null, datos: FormData) => {
    avisar("");
    let r: Resultado;
    try {
      r = await accion(antes, datos);
    } catch (error) {
      unstable_rethrow(error);
      // Sin conexión no se sabe si llegó a guardarse. Lo escrito queda.
      if (quieta) return { error: "No pudimos confirmar si se guardó. Revisá tu conexión. Si lo repetís y ya estaba, no se carga dos veces.", en: ahora.current };
      // Primero se prueba la conexión: sin internet, actualizar sacaría a la persona de la app.
      const actualizar = () => fetch("/icon.svg", { cache: "no-store" }).then(() => router.refresh(), () => addEventListener("online", actualizar, { once: true }));
      void actualizar();
      return { error: "No pudimos confirmar si se guardó. Cuando vuelva la conexión, la pantalla se actualiza: fijate si el cambio está antes de repetirlo.", en: ahora.current };
    }
    if (r?.aviso) {
      avisar(r.aviso);
      if (limpiar && !r.viejo) form.current?.reset();
    }
    if (r) onHecho?.(r);
    return r && { ...r, en: ahora.current };
  }, null);
  const formulario = (
    <form
      ref={form}
      className="formulario"
      onSubmit={(e) => {
        e.preventDefault();
        if (enviando) return;
        const datos = new FormData(e.currentTarget);
        startTransition(() => enviar(datos));
      }}
    >
      {Object.entries(ocultos ?? {}).map(([nombre, valor]) => (
        <input key={nombre} type="hidden" name={nombre} value={valor} />
      ))}
      {children}
      <p role="alert">{resultado?.en === turno && resultado.error}</p>
      {/* Sin disabled: un botón deshabilitado pierde el foco y el teclado vuelve al principio. */}
      <button
        className={prendido !== undefined ? "interruptor" : confirmar && !tranquilo ? "boton peligro" : "boton"}
        aria-disabled={enviando}
        {...(prendido !== undefined && { role: "switch", "aria-checked": prendido })}
      >
        {enviando && prendido === undefined ? "Guardando" : (confirmar ?? boton)}
      </button>
    </form>
  );
  if (!confirmar) return formulario;
  return (
    <details className="confirmar">
      <summary className={tranquilo ? "boton" : "boton peligro"}>{boton}</summary>
      {formulario}
    </details>
  );
}
