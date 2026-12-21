import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { FormularioIngreso } from "@/componentes/FormularioIngreso";
import { DEMO } from "@/lib/demo";
import { entrarDemo } from "@/lib/entrar-demo";
import { MARCA } from "@/lib/marca";
import estudio from "./estudio.jpg";

export const metadata: Metadata = { title: "Ingresar" };

export default async function Ingresar() {
  await connection();
  return (
    <main className="ingreso">
      <div className="ingreso-foto">
        <Image src={estudio} alt="" fill preload placeholder="blur" sizes="(min-width: 960px) 58vw, 100vw" />
      </div>
      <div className="ingreso-datos">
        <span className="marca" aria-hidden="true" />
        <div>
          <h1>{DEMO ? `Probá ${MARCA}` : `Ingresá a ${MARCA}`}</h1>
          <p>
            {DEMO
              ? "Un estudio inventado, para mirar y tocar. Todo se borra cada día: no cargues datos reales, otras visitas los pueden ver."
              : "Las clases, las camas libres y las recuperaciones de tu estudio."}
          </p>
        </div>
        {DEMO ? (
          <form action={entrarDemo}>
            <button className="boton" name="rol" value="duena">
              Entrar como dueña
            </button>
            <button className="boton suave" name="rol" value="profe">
              Entrar como profe
            </button>
            <button className="boton suave" name="rol" value="alumna">
              Entrar como alumna
            </button>
            <Link className="boton suave" href="/estudio-aljibe">
              Ver la página pública del estudio
            </Link>
          </form>
        ) : (
          <FormularioIngreso />
        )}
      </div>
    </main>
  );
}
