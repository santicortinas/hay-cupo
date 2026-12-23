import type { Metadata } from "next";
import Link from "next/link";
import { MarcoIngreso } from "@/componentes/MarcoIngreso";
import { ElegirClave } from "@/componentes/RecuperarClave";

// Sin referrer: la dirección lleva el permiso para cambiar la contraseña.
export const metadata: Metadata = { title: "Elegir contraseña", robots: { index: false }, referrer: "no-referrer" };

export default async function Clave({ searchParams }: PageProps<"/ingresar/clave">) {
  const { token } = await searchParams;
  return (
    <MarcoIngreso>
      <div>
        <h1>Elegí otra contraseña</h1>
        {typeof token !== "string" && <p>Este enlace está incompleto. Pedí uno nuevo.</p>}
      </div>
      {typeof token === "string" && <ElegirClave token={token} />}
      <p><Link className="enlace" href="/ingresar/recuperar">Pedir otro enlace</Link></p>
    </MarcoIngreso>
  );
}
