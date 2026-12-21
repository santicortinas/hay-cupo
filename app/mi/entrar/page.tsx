import type { Metadata } from "next";
import Image from "next/image";
import foto from "@/app/panel/hoy/cama.jpg";
import { EntrarAlumna } from "@/componentes/EntrarAlumna";

export const metadata: Metadata = { title: "Entrar", robots: { index: false } };

export default function Entrar() {
  return (
    <main className="mi">
      <div className="vacio">
        <Image src={foto} alt="" preload placeholder="blur" sizes="420px" />
        <h1>Tus clases, en un solo lugar</h1>
        <p>Mirá cuándo venís, avisá si no podés y elegí cuándo recuperar.</p>
        <EntrarAlumna />
        <p>El enlace es personal: no lo compartas.</p>
      </div>
    </main>
  );
}
