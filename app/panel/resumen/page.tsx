import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Pasar } from "@/componentes/Pasar";
import { leerResumen } from "@/lib/consultas";
import { DIAS, fecha, pesos, type HorarioDelMes } from "@/lib/formato";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Resumen del mes" };

const parte = (h: HorarioDelMes) => h.ocupados / h.lugares;
const promedio = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 1 });
const plural = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`;

export default async function Resumen({ searchParams }: PageProps<"/panel/resumen">) {
  const { usuarioId } = await exigirDuena();
  const pedido = Number((await searchParams).mes ?? 0);
  const n = Number.isInteger(pedido) && pedido >= -120 && pedido <= 0 ? pedido : 0;
  const r = await leerResumen(usuarioId, n);
  const [lugares, ocupados] = [r.horarios.reduce((s, h) => s + h.lugares, 0), r.horarios.reduce((s, h) => s + h.ocupados, 0)];
  const llenos = r.horarios.filter((h) => parte(h) >= 0.9).sort((a, b) => parte(b) - parte(a)).slice(0, 5);
  const vacios = r.horarios.filter((h) => parte(h) < 0.7).sort((a, b) => parte(a) - parte(b)).slice(0, 5);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo con-acciones">
          <div>
            <div className="con-flechas">
              <h1>Resumen de {fecha(r.mes, { month: "long", year: "numeric" })}</h1>
              <Pasar que="Cambiar de mes" antes={{ a: `?mes=${n - 1}`, texto: "Anterior" }} despues={n < 0 ? { a: `?mes=${n + 1}`, texto: "Siguiente" } : undefined} />
            </div>
            {n === 0 && <p>Hasta hoy.</p>}
          </div>
        </header>
        <section className="seccion" aria-labelledby="t-plata">
          <h2 id="t-plata">Cuotas</h2>
          <div>
            <p className="plata">Cobraste <strong>{pesos(r.cobrado)}</strong></p>
            {r.cobrado + r.falta > 0 && <div className="cobrado" aria-hidden="true"><i style={{ width: `${(r.cobrado / (r.cobrado + r.falta)) * 100}%` }} /></div>}
            <p>
              {r.falta ? `Faltan ${pesos(r.falta)}, de ${plural(r.deben, "alumna", "alumnas")}.` : r.cobrado ? "No falta nada." : "No hay cuotas cobradas de este mes."}
            </p>
            <p className="ir-resumen"><Link href={`/panel/cuotas?mes=${n}`}>Ver las cuotas</Link></p>
          </div>
        </section>
        <section className="seccion" aria-labelledby="t-clases">
          <h2 id="t-clases">Clases</h2>
          {r.clases === 0 ? (
            <p>Todavía no hubo clases en este mes.</p>
          ) : (
            <>
              <dl className="numeros">
                <div>
                  <dt>{r.clases === 1 ? "clase dada" : "clases dadas"}</dt>
                  <dd>{r.clases}</dd>
                </div>
                <div>
                  <dt>de los lugares, ocupados</dt>
                  <dd>{lugares ? Math.round((ocupados / lugares) * 100) : 0} %</dd>
                </div>
                <div>
                  <dt>{r.vinieron === 1 ? "alumna vino" : "alumnas vinieron"}</dt>
                  <dd>{r.vinieron}</dd>
                </div>
              </dl>
              <p>
                Hubo {plural(r.faltas, "falta", "faltas")}{r.faltas > 0 && `, ${r.atiempo} con aviso a tiempo`}, y {plural(r.recuperaron, "clase recuperada", "clases recuperadas")}.
                {r.canceladas > 0 && ` Se ${r.canceladas === 1 ? "canceló" : "cancelaron"} ${plural(r.canceladas, "clase", "clases")}.`}
              </p>
            </>
          )}
        </section>
        {r.clases > 0 && (
          <>
            <div className="dos-listas">
            <Lista id="vacios" titulo="Horarios con más lugar" horarios={vacios} nada="Ninguno: todos pasaron el 70 % de los lugares." />
            <Lista id="llenos" titulo="Horarios que se llenan" horarios={llenos} nada="Ninguno llegó al 90 % de los lugares." />
            </div>
          </>
        )}
      </div>
    </ViewTransition>
  );
}

function Lista({ id, titulo, horarios, nada }: { id: string; titulo: string; horarios: HorarioDelMes[]; nada: string }) {
  return (
    <section className="seccion" aria-labelledby={`t-${id}`}>
      <h2 id={`t-${id}`}>{titulo}</h2>
      {horarios.length > 0 && <p className="nota">Lugares ocupados por clase, en promedio.</p>}
      {horarios.length === 0 ? (
        <p>{nada}</p>
      ) : (
        <ul className="historial con-barras">
          {horarios.map((h) => (
            <li key={`${h.dia} ${h.hora}`}>
              <span>
                {DIAS[h.dia - 1]} {h.hora}
                <small>{plural(h.clases, "clase", "clases")}</small>
              </span>
              <i className="ocupacion" aria-hidden="true"><i style={{ width: `${parte(h) * 100}%` }} /></i>
              <span>
                {promedio(h.ocupados / h.clases)} de {promedio(h.lugares / h.clases)}<span className="oculto"> lugares</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
