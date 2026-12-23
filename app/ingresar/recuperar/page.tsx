import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { MarcoIngreso } from "@/componentes/MarcoIngreso";
import { PedirEnlace } from "@/componentes/RecuperarClave";
import { DEMO } from "@/lib/demo";
import { CON_MAIL } from "@/lib/mail";

export const metadata: Metadata = { title: "Recuperar la contraseña", robots: { index: false } };

export default async function Recuperar() {
  await connection();
  return (
    <MarcoIngreso>
      <div>
        <h1>Recuperá tu contraseña</h1>
        <p>
          {DEMO || CON_MAIL
            ? "Escribí el mail con el que entrás y te mandamos un enlace para elegir una nueva."
            : "Si sos alumna o profe, pedile a tu estudio que te dé el acceso de nuevo. Si el estudio es tuyo, escribile a quien te creó la cuenta."}
        </p>
      </div>
      {(DEMO || CON_MAIL) && <PedirEnlace demo={DEMO} />}
      <p><Link className="enlace" href="/ingresar">Volver a ingresar</Link></p>
    </MarcoIngreso>
  );
}
