import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Accion } from "@/componentes/Accion";
import { Avisos } from "@/componentes/Avisos";
import { Cuotas } from "@/componentes/Cuotas";
import { Pasar } from "@/componentes/Pasar";
import { crearCuotas } from "@/lib/acciones";
import { leerCobros, leerCuotas, leerPlanes } from "@/lib/consultas";
import { fecha, pesos } from "@/lib/formato";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Cuotas" };

export default async function PaginaCuotas({ searchParams }: PageProps<"/panel/cuotas">) {
  const { usuarioId } = await exigirDuena();
  const { mes: cual, alumna, alta } = await searchParams;
  const pedido = Number(cual ?? 0);
  const n = Number.isInteger(pedido) && pedido >= -120 && pedido <= 1 ? pedido : 0;
  const [{ mes, hoy, faltan, sinPlan, cuotas, anteriores }, planes, { alias }] = await Promise.all([leerCuotas(usuarioId, n), leerPlanes(usuarioId), leerCobros(usuarioId)]);
  const deFicha = alumna && [...cuotas, ...anteriores].find((q) => q.alumna === alumna && q.activa);
  // Las clases sueltas no crean cuota del mes.
  const conPlan = planes.some((p) => !p.sueltas);
  const deben = cuotas.filter((q) => q.pagado < q.monto);
  // Desde la ficha de una alumna: se abre la más vieja que debe.
  const abrir = alumna ? [...anteriores, ...deben].filter((q) => q.alumna === alumna).sort((a, b) => a.vence.localeCompare(b.vence))[0]?.id : undefined;
  const quienes = new Set(deben.map((q) => q.alumna)).size;
  const cobrado = cuotas.reduce((s, q) => s + q.pagado, 0);
  const falta = deben.reduce((s, q) => s + q.monto - q.pagado, 0);
  const nombre = fecha(mes, { month: "long" });
  return (
    <ViewTransition>
      <div className="pagina-estrecha con-cobro">
        <header className="titulo con-acciones">
          <div>
            <div className="con-flechas">
              <h1>Cuotas de {fecha(mes, { month: "long", year: "numeric" })}</h1>
              <Pasar que="Cambiar de mes" antes={{ a: `?mes=${n - 1}`, texto: "Anterior" }} despues={n < 1 ? { a: `?mes=${n + 1}`, texto: "Siguiente" } : undefined} hoy={n !== 0 ? { a: "/panel/cuotas", texto: "Este mes" } : undefined} />
            </div>
            {cuotas.length > 0 && (
              <>
              <p className="plata">Cobraste <strong>{pesos(cobrado)}</strong></p>
              {cobrado + falta > 0 && <div className="cobrado" aria-hidden="true"><i style={{ width: `${(cobrado / (cobrado + falta)) * 100}%` }} /></div>}
              <p>
                {falta ? `Faltan ${pesos(falta)}, de ${quienes === 1 ? "1 alumna" : `${quienes} alumnas`}.` : "No falta nada."}
              </p>
              </>
            )}
            <p className="ir-resumen">
              <Link href={n < 0 ? `/panel/resumen?mes=${n}` : "/panel/resumen"}>Ver el resumen del mes</Link>
              <Link href="/panel/planes">Planes y precios</Link>
            </p>
          </div>
        </header>
        <Avisos>
          {deFicha && <p className="ir-resumen"><Link href={`/panel/alumnas?alumna=${deFicha.alumna}${alta ? "&alta=1" : ""}`}>Volver a la ficha de {deFicha.nombre}</Link></p>}
          {n >= 0 && (faltan > 0 || sinPlan > 0) && (
            <section className="seccion" aria-label="Crear cuotas">
              {conPlan && sinPlan > 0 && (
                <p>
                  {sinPlan === 1 ? "1 alumna tiene horario fijo y no tiene plan" : `${sinPlan} alumnas tienen horario fijo y no tienen plan`}, así que no se le
                  {sinPlan === 1 ? "" : "s"} crea la cuota. Elegilo en <Link href="/panel/alumnas?ver=sin-plan">Alumnas, Sin plan</Link>.
                </p>
              )}
              {conPlan ? faltan > 0 && (
                <Accion accion={crearCuotas} ocultos={{ mes }} boton={`Crear cuotas de ${nombre}`}>
                  <p>
                    {faltan === 1 ? "1 alumna con plan todavía no tiene" : `${faltan} alumnas con plan todavía no tienen`} la
                    cuota de {nombre}. Si aumentás, cambiá antes los precios en <Link href="/panel/planes">Planes</Link>.
                  </p>
                </Accion>
              ) : (
                <div className="vacio">
                  <p>Para crear las cuotas de {nombre}, primero armá tus planes.</p>
                  <Link className="boton" href="/panel/planes">
                    Armar planes
                  </Link>
                </div>
              )}
            </section>
          )}
          {cuotas.length === 0 && (n < 0 || (faltan === 0 && sinPlan === 0)) && (
            <div className="vacio">
              <h2>No hay cuotas de {nombre}</h2>
              {n >= 0 && <p>Aparecen cuando una alumna tiene un plan.</p>}
            </div>
          )}
          <Cuotas key={`${mes}-${alumna ?? ""}`} anteriores={anteriores} deben={deben} alDia={cuotas.filter((q) => q.pagado >= q.monto)} hoy={hoy} alias={alias} abrir={abrir} />
        </Avisos>
      </div>
    </ViewTransition>
  );
}
