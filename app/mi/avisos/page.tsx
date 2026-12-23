import type { Metadata } from "next";
import Link from "next/link";
import { ListaAvisos } from "@/componentes/ListaAvisos";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { leerAvisos, leerProgreso } from "@/lib/alumna";
import { CLAVE_AVISOS } from "@/lib/avisos";

export const metadata: Metadata = { title: "Avisos" };

export default async function PaginaAvisos() {
  const p = await leerProgreso();
  if (!p) return <NoEsAlumna />;
  return (
    <PantallaAlumna p={p} titulo="Avisos">
      <ListaAvisos avisos={await leerAvisos()} alumna />
      {CLAVE_AVISOS && (
        <p className="nota">
          Para que te lleguen al celular, activalos en <Link href="/mi/perfil#t-pantalla">tu perfil, en Avisos y pantalla</Link>.
        </p>
      )}
    </PantallaAlumna>
  );
}
