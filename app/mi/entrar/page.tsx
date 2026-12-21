import type { Metadata } from "next";
import Image from "next/image";
import foto from "@/app/panel/hoy/cama.jpg";
import { EntrarAlumna } from "@/componentes/EntrarAlumna";

export const metadata: Metadata = { title: "Crear cuenta", robots: { index: false } };

export default function Entrar() {
  return (
    <main className="mi">
      <div className="vacio">
        <Image src={foto} alt="" preload placeholder="blur" sizes="420px" />
        <EntrarAlumna />
      </div>
    </main>
  );
}
