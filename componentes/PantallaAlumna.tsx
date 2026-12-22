import type { ReactNode } from "react";
import { DEMO } from "@/lib/demo";
import type { Progreso } from "@/lib/formato";
import { Avisos } from "./Avisos";
import { PestanasAlumna } from "./PestanasAlumna";
import { Salir } from "./Salir";

/** El marco de las tres pestañas de la alumna. */
export function PantallaAlumna({ p, titulo, children }: { p: Progreso; titulo: string; children: ReactNode }) {
  return (
    <main className="mi">
      <header className="mi-arriba">
        <p>{p.estudio}</p>
        <Salir />
      </header>
      <PestanasAlumna plan={p.vePlan} />
      {DEMO && <p className="provisoria">Es una demo con datos inventados. Se borra cada día y la comparten todas las visitas.</p>}
      <h1>{titulo}</h1>
      <Avisos>{children}</Avisos>
    </main>
  );
}

export function NoEsAlumna() {
  return (
    <main className="mi">
      <div className="vacio">
        <h1>Esta cuenta no es de una alumna</h1>
        <p>Si tomás clases, pedile una invitación a tu estudio. Si trabajás en uno, andá a tu panel.</p>
        <a className="boton" href="/panel/hoy">
          Ir al panel
        </a>
        <Salir />
      </div>
    </main>
  );
}
