import Link from "next/link";
import type { ReactNode } from "react";
import { DEMO } from "@/lib/demo";
import { leerMarca, leerSinVer } from "@/lib/alumna";
import { coloresDe, type Progreso } from "@/lib/formato";
import { Avisos } from "./Avisos";
import { Campana } from "./Campana";
import { PestanasAlumna } from "./PestanasAlumna";
import { Salir } from "./Salir";

/** El marco de las pantallas de la alumna. */
export async function PantallaAlumna({ p, titulo, children }: { p: Progreso; titulo: string; children: ReactNode }) {
  const [marca, sinVer] = await Promise.all([leerMarca(), leerSinVer()]);
  return (
    <main className="mi" style={coloresDe(marca)}>
      <header className="mi-arriba">
        <p className="estudio">
          {marca?.logo && <img className="logo-app" src={marca.logo} alt="" />}
          <strong>{p.estudio}</strong>
        </p>
        <div className="cuenta">
          <Campana sinVer={sinVer} href="/mi/avisos" />
          <Link href="/mi/perfil" className="salir campana">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0" />
            </svg>
            <span className="oculto">Mi perfil</span>
          </Link>
        </div>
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
