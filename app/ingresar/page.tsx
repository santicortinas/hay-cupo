import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { auth } from "@/lib/ingreso";
import { FormularioIngreso } from "@/componentes/FormularioIngreso";
import { MarcoIngreso } from "@/componentes/MarcoIngreso";
import { DEMO } from "@/lib/demo";
import { entrarDemo } from "@/lib/entrar-demo";
import { MARCA } from "@/lib/marca";

export const metadata: Metadata = { title: "Ingresar" };

export default async function Ingresar({ searchParams }: PageProps<"/ingresar">) {
  const vencida = "vencida" in (await searchParams);
  await connection();
  // El panel manda a cada quien a lo suyo: a la alumna, a /mi.
  // En la demo no: ahí se vuelve a la entrada para probar otro papel.
  if (!DEMO && (await auth.api.getSession({ headers: await headers() }))) redirect("/panel/hoy");
  return (
    <MarcoIngreso>
        <div>
          <h1>{DEMO ? `Probá ${MARCA}` : `Ingresá a ${MARCA}`}</h1>
          <p>
            {DEMO
              ? "Un estudio inventado, para mirar y tocar. Todo se borra cada día: no cargues datos reales, otras visitas los pueden ver."
              : "Las clases, las camas libres y las recuperaciones de tu estudio."}
          </p>
        </div>
        {vencida && <p role="status" className="provisoria">Se cerró tu sesión y el último cambio no se guardó. Volvé a entrar.</p>}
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
          <>
            <FormularioIngreso />
          </>
        )}
        <p><Link className="enlace" href="/ingresar/recuperar">¿Olvidaste tu contraseña?</Link></p>
    </MarcoIngreso>
  );
}
