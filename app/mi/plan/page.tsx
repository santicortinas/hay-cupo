import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Copiar } from "@/componentes/Copiar";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { leerMarca, leerPlan, leerProgreso } from "@/lib/alumna";
import { diaYMes, fecha, pesos } from "@/lib/formato";

export const metadata: Metadata = { title: "Mi plan", robots: { index: false } };

export default async function MiPlan() {
  const p = await leerProgreso();
  if (!p) return <NoEsAlumna />;
  const plan = await leerPlan();
  if (!plan) redirect("/mi");
  const debe = plan.cuotas.filter((q) => q.pagado < q.monto);
  const mes = (iso: string) => fecha(iso, { month: "long", year: "numeric" });
  const whatsapp = (await leerMarca())?.whatsapp;
  const conPlan = plan.planes.some((x) => x.suyo);
  const cambio = whatsapp && `https://wa.me/${whatsapp.slice(1)}?text=${encodeURIComponent(`Hola! Soy ${p.nombre}. ${conPlan ? "Quiero cambiar de plan" : "Quiero elegir un plan"}.`)}`;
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
            {plan.cuotas.length ? "No tenés cuotas para pagar." : conPlan ? "Cuando tu estudio cree la del mes, la ves acá." : "Todavía no tenés un plan."}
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
      {plan.planes.length > 0 && (
        <section className="seccion" aria-labelledby="t-planes">
          <h2 id="t-planes">Planes por mes</h2>
          <ul className="historial">
            {plan.planes.map((x) => (
              <li key={`${x.nombre}-${x.suyo}`} aria-current={x.suyo || undefined}>
                <span>
                  {x.nombre}
                  {x.descripcion && <small>{x.descripcion}</small>}
                  {x.suyo && <small>Tu plan</small>}
                </span>
                <strong>{pesos(x.precio)}</strong>
              </li>
            ))}
          </ul>
          {cambio && (
            <a className="boton suave" href={cambio} target="_blank" rel="noopener noreferrer">
              {conPlan ? "Pedir un cambio de plan" : "Pedir un plan"}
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
                  {q.plan && <small>{q.plan}</small>}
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
