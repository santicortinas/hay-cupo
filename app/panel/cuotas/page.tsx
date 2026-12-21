import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Accion } from "@/componentes/Accion";
import { Avisos } from "@/componentes/Avisos";
import { Cuotas } from "@/componentes/Cuotas";
import { crearCuotas } from "@/lib/acciones";
import { leerCobros, leerCuotas } from "@/lib/consultas";
import { fecha, pesos } from "@/lib/formato";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Cuotas" };

export default async function PaginaCuotas({ searchParams }: PageProps<"/panel/cuotas">) {
  const { usuarioId } = await exigirDuena();
  const pedido = Number((await searchParams).mes ?? 0);
  const n = Number.isInteger(pedido) && pedido >= -120 && pedido <= 1 ? pedido : 0;
  const [{ mes, hoy, faltan, cuotas, anteriores }, precios] = await Promise.all([leerCuotas(usuarioId, n), leerCobros(usuarioId)]);
  const deben = cuotas.filter((q) => q.pagado < q.monto);
  const cobrado = cuotas.reduce((s, q) => s + q.pagado, 0);
  const falta = deben.reduce((s, q) => s + q.monto - q.pagado, 0);
  const nombre = fecha(mes, { month: "long" });
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo con-acciones">
          <div>
            <h1>Cuotas de {fecha(mes, { month: "long", year: "numeric" })}</h1>
            {cuotas.length > 0 && (
              <p>
                Cobraste {pesos(cobrado)}. {falta ? `Faltan ${pesos(falta)}, de ${deben.length === 1 ? "1 alumna" : `${deben.length} alumnas`}.` : "No falta nada."}
              </p>
            )}
          </div>
          <nav aria-label="Cambiar de mes">
            <Link className="boton suave" href={`?mes=${n - 1}`}>
              Anterior
            </Link>
            {n !== 0 && (
              <Link className="boton suave" href="/panel/cuotas">
                Este mes
              </Link>
            )}
            {n < 1 && (
              <Link className="boton suave" href={`?mes=${n + 1}`}>
                Siguiente
              </Link>
            )}
          </nav>
        </header>
        <Avisos>
          {n >= 0 && faltan > 0 && (
            <section className="seccion" aria-label="Crear cuotas">
              {precios.una || precios.dos || precios.tres ? (
                <Accion accion={crearCuotas} ocultos={{ mes }} boton={`Crear cuotas de ${nombre}`}>
                  <p>
                    {faltan === 1 ? "1 alumna con horario fijo todavía no tiene" : `${faltan} alumnas con horario fijo todavía no tienen`} la
                    cuota de {nombre}. Si aumentás, cambiá antes los precios en <Link href="/panel/cuenta">Ajustes</Link>.
                  </p>
                </Accion>
              ) : (
                <div className="vacio">
                  <p>Para crear las cuotas de {nombre}, primero cargá tus precios.</p>
                  <Link className="boton" href="/panel/cuenta">
                    Cargar precios
                  </Link>
                </div>
              )}
            </section>
          )}
          {cuotas.length === 0 && faltan === 0 && (
            <div className="vacio">
              <h2>No hay cuotas de {nombre}</h2>
              {n >= 0 && <p>Aparecen cuando una alumna tiene un horario fijo.</p>}
            </div>
          )}
          <Cuotas titulo="Deben de meses anteriores" cuotas={anteriores} hoy={hoy} conMes />
          <Cuotas titulo="Deben" cuotas={deben} hoy={hoy} />
          <Cuotas titulo="Al día" cuotas={cuotas.filter((q) => q.pagado >= q.monto)} hoy={hoy} />
        </Avisos>
      </div>
    </ViewTransition>
  );
}
