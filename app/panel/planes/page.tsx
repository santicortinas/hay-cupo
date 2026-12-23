import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Avisos } from "@/componentes/Avisos";
import { Planes } from "@/componentes/Planes";
import { leerCobros, leerPlanes } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Planes" };

export default async function PaginaPlanes() {
  const { usuarioId } = await exigirDuena();
  const [planes, cobros] = await Promise.all([leerPlanes(usuarioId), leerCobros(usuarioId)]);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo">
          <h1>Planes</h1>
          <p>Agregá solo los que ofrecés. Con «La ven» prendido, el plan aparece en la app de las alumnas y en tu página pública, si ahí mostrás los precios.</p>
        </header>
        {!cobros.alumnaVe && (
          <p className="que-pasa">
            Ahora las alumnas no ven ningún precio en su app. Se cambia en <Link href="/panel/cuenta">Ajustes</Link>, en «Lo que ven las alumnas».
          </p>
        )}
        <Avisos>
          <Planes planes={planes} />
        </Avisos>
      </div>
    </ViewTransition>
  );
}
