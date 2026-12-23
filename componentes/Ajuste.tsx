import type { ReactNode } from "react";

/** Un renglón: se ve cómo está hoy y se abre para cambiarlo. */
export function Ajuste({ titulo, detalle, abierto, children }: { titulo: string; detalle?: string; abierto?: boolean; children: ReactNode }) {
  return (
    <section aria-label={titulo}>
      <details open={abierto}>
        <summary className="ajuste">
          <span className="quien">
            <h3>{titulo}</h3>
            {detalle && <small>{detalle}</small>}
          </span>
        </summary>
        <div className="ajuste-abierto">{children}</div>
      </details>
    </section>
  );
}
