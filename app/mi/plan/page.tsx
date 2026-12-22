import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Copiar } from "@/componentes/Copiar";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { leerPlan, leerProgreso } from "@/lib/alumna";
import { diaYMes, fecha, pesos } from "@/lib/formato";

export const metadata: Metadata = { title: "Mi plan", robots: { index: false } };

const PLANES = ["1 vez por semana", "2 veces por semana", "3 veces por semana o más"];

export default async function MiPlan() {
  const p = await leerProgreso();
  if (!p) return <NoEsAlumna />;
  const plan = await leerPlan();
  if (!plan) redirect("/mi");
  const debe = plan.cuotas.filter((q) => q.pagado < q.monto);
  const suyo = Math.min(plan.veces, 3) - 1;
  const mes = (iso: string) => fecha(iso, { month: "long", year: "numeric" });
  const cambio = plan.whatsapp && `https://wa.me/${plan.whatsapp.slice(1)}?text=${encodeURIComponent(`Hola! Soy ${p.nombre}. Quiero cambiar de plan.`)}`;
  return (
    <PantallaAlumna p={p} titulo="Mi plan">
      <section className="tarjeta" aria-label="Tu cuota">
        {debe.length ? (
          debe.map((q) => (
            <p key={q.mes}>
              <strong className="grande">{pesos(q.monto - q.pagado)}</strong>
              {q.pagado ? "Te falta pagar de" : "Cuota de"} {mes(q.mes)}. {q.vencida ? "Venció" : "Vence"} el {diaYMes(q.vence)}.
            </p>
          ))
        ) : (
          <p>
            <strong className="grande">{plan.cuotas.length ? "Estás al día" : "Sin cuotas todavía"}</strong>
            {plan.cuotas.length ? "No tenés cuotas para pagar." : "Cuando tu estudio cree la del mes, la ves acá."}
          </p>
        )}
        {plan.alias && (
          <div className="alias">
            <span>
              <small>Alias o CBU para transferir</small>
              <strong>{plan.alias}</strong>
            </span>
            <Copiar texto={plan.alias} />
          </div>
        )}
      </section>
      {plan.precios.some(Boolean) && (
        <section className="seccion" aria-labelledby="t-planes">
          <h2 id="t-planes">Planes por mes</h2>
          <ul className="historial">
            {PLANES.map((nombre, i) => plan.precios[i] && (
              <li key={nombre} aria-current={i === suyo || undefined}>
                <span>
                  {nombre}
                  {i === suyo && <small>Tu plan</small>}
                </span>
                <strong>{pesos(plan.precios[i])}</strong>
              </li>
            ))}
          </ul>
          {cambio && (
            <a className="boton suave" href={cambio} target="_blank" rel="noopener noreferrer">
              Pedir un cambio de plan
            </a>
          )}
        </section>
      )}
      {plan.cuotas.length > 0 && (
        <section className="seccion" aria-labelledby="t-pagos">
          <h2 id="t-pagos">Tus cuotas</h2>
          <ul className="historial">
            {plan.cuotas.map((q) => (
              <li key={q.mes}>
                <span>
                  <span className="mes">{mes(q.mes)}</span>
                  {q.pagos.map((x, i) => (
                    <small key={i}>
                      Pagaste {pesos(x.monto)} el {diaYMes(x.fecha)}, {x.medio}
                    </small>
                  ))}
                </span>
                <span className="marcas">
                  <strong>{pesos(q.monto)}</strong>
                  <small>{q.monto === 0 ? "No pagás este mes" : q.pagado >= q.monto ? "Paga" : q.vencida ? "Vencida" : "Pendiente"}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PantallaAlumna>
  );
}
