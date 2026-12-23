import type { Metadata } from "next";
import { ViewTransition } from "react";
import { AvisosCelular, PonerEnInicio } from "@/componentes/AvisosCelular";
import { ListaAvisos } from "@/componentes/ListaAvisos";
import { CLAVE_AVISOS } from "@/lib/avisos";
import { leerAvisos } from "@/lib/alumna";
import { exigirMiembro } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Avisos" };

export default async function PaginaAvisos() {
  const yo = await exigirMiembro();
  const avisos = await leerAvisos();
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo">
          <h1>Avisos</h1>
        </header>
        <ListaAvisos avisos={avisos} />
        <section className="seccion" aria-labelledby="t-celular">
          <h2 id="t-celular">En tu celular</h2>
          <div className="tarjeta-ajustes">
            {CLAVE_AVISOS && (
              <AvisosCelular clave={CLAVE_AVISOS}>
                {yo.rol === "duena"
                  ? "Te mandamos un resumen cada mañana, y te avisamos cuando una alumna falta sobre la hora o pide la baja. Si también das clases, cuando falta alguien en las tuyas de hoy."
                  : "Te avisamos cuando te asignan, te cambian o te cancelan una clase, y cuando falta alguien en las tuyas de hoy."}
              </AvisosCelular>
            )}
            <PonerEnInicio />
          </div>
        </section>
      </div>
    </ViewTransition>
  );
}
