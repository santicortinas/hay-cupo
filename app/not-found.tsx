import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "No encontrada" };

export default function NoEncontrada() {
  return (
    <main className="vacio no-encontrada">
      <h1>No encontramos esta página</h1>
      <p>Revisá que la dirección esté bien escrita.</p>
      <Link className="boton" href="/ingresar">
        Ingresar a mi estudio
      </Link>
    </main>
  );
}
