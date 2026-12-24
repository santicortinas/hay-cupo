import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Copiar } from "@/componentes/Copiar";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { leerMarca, leerPanel, leerPlan, leerProgreso } from "@/lib/alumna";
import { diaYMes, enDias, escribirle, fecha, LIBRE, pesos, primeroDe, type Plan } from "@/lib/formato";

export const metadata: Metadata = { title: "Mi plan", robots: { index: false } };

/** Por qué una cuota no es el precio del plan. */
const porque = ({ porque: p, desde }: Plan["cuotas"][number]) =>
  p === "pausa" ? "Tiene el descuento de los días que estuviste en pausa" : p === "parte" ? `Empezaste el ${diaYMes(desde!)}: tu estudio puso este monto` : p === "antes" ? "Se creó con otro precio o con tu plan anterior, y no cambió" : "Tu estudio puso este monto a mano";

export default async function MiPlan() {
  const p = await leerProgreso();
  if (!p) return <NoEsAlumna />;
  const [plan, panel] = await Promise.all([leerPlan(), leerPanel()]);
  if (!plan) redirect("/mi");
  const debe = plan.cuotas.filter((q) => q.pagado < q.monto);
  const quedan: [string, string, string][] = [];
  const sinPago = panel?.impago && (panel.impago.vencida || panel.impago.este) ? "Las podés reservar cuando tu estudio cargue el pago" : null;
  if (panel?.plan) {
    const { clases, usadas } = panel.plan;
    quedan.push(clases === LIBRE
      ? ["Pase libre", "Sin tope", sinPago ?? "Reservá las que quieras"]
      : ["Clases de este mes", `${Math.max(0, clases - usadas)} de ${clases}`, sinPago ?? "Las que no uses se pierden al terminar el mes"]);
  }
  const vence = (fechas: string[]) => `${fechas.length === 1 ? "Vence" : "La primera vence"} el ${diaYMes(fechas[0])}`;
  if (panel?.recuperar.length) quedan.push(["Para recuperar", String(panel.recuperar.length), vence(panel.recuperar)]);
  if (panel?.sueltas.length) quedan.push(["Clases sueltas", String(panel.sueltas.length), vence(panel.sueltas)]);
  if (panel?.impago?.sueltas) quedan.push(["Clases sueltas sin pagar", String(panel.impago.sueltas), "Las podés usar cuando tu estudio cargue el pago"]);
  const mes = (iso: string) => fecha(iso, { month: "long", year: "numeric" });
  const whatsapp = (await leerMarca())?.whatsapp;
  const suyo = plan.planes.find((x) => x.suyo);
  const conPlan = !!suyo;
  const cambio = whatsapp && `https://wa.me/${whatsapp.slice(1)}?text=${encodeURIComponent(`Hola! Soy ${p.nombre.replace(/\.$/, "")}. ${conPlan ? "Quiero cambiar de plan" : "Quiero elegir un plan"}.`)}`;
  const nombre = p.nombre.replace(/\.$/, "");
  const lasQueDebe = debe.map((q) => (q.suelta ? q.plan! : `la cuota de ${fecha(q.mes, { month: "long" })}`));
  const yaPague = whatsapp && debe.length > 0 && escribirle(whatsapp, `Soy ${nombre}. Ya pagué ${new Intl.ListFormat("es").format(lasQueDebe)}: ${pesos(debe.reduce((s, q) => s + q.monto - q.pagado, 0))}. Te mando el comprobante.`);
  // Le piden pagar un mes que el estudio todavía no creó: sin esto dice que está al día.
  const [anio, este] = p.hoy.split("-").map(Number);
  const sinCrear = panel?.impago
    ? [panel.impago.este && `${p.hoy.slice(0, 7)}-01`, panel.impago.proximo && new Date(Date.UTC(anio, este, 1)).toISOString().slice(0, 10)].filter((m): m is string => !!m && !plan.cuotas.some((q) => !q.suelta && q.mes === m))
    : [];
  return (
    <PantallaAlumna p={p} titulo="Mi plan">
      {quedan.length > 0 && (
        <section className="tarjeta madera" aria-label="Lo que te queda">
          <dl className="te-queda">
            {quedan.map(([que, cuanto, hasta]) => (
              <div key={que}>
                <dt>{que}<small>{hasta}</small></dt>
                <dd>{cuanto}</dd>
              </div>
            ))}
          </dl>
          {!panel?.frenada && <Link className="boton suave" href="/mi/reservar">Reservar</Link>}
        </section>
      )}
      <section className="tarjeta" aria-label="Tu cuota">
        {debe.length ? (
          debe.map((q, i) => (
            <p key={i}>
              <strong className="grande">{pesos(q.monto - q.pagado)}</strong>
              {q.suelta ? `${q.pagado ? "Te falta pagar de " : ""}${q.plan}` : `${q.pagado ? "Te falta pagar de" : "Cuota de"} ${mes(q.mes)}`}. {q.vencida ? "Venció" : "Vence"} el {diaYMes(q.vence)}.
            </p>
          ))
        ) : (
          <p>
            <strong className="grande">{plan.cuotas.length ? "Estás al día" : "Sin cuotas todavía"}</strong>
            {plan.cuotas.length ? "No tenés cuotas para pagar." : conPlan ? "Cuando tu estudio cree la del mes, la ves acá." : "Todavía no tenés un plan."}
          </p>
        )}
        {suyo && !suyo.nuevo && <p>Tu plan es «{suyo.nombre}» y sale {pesos(suyo.precio)} por mes.</p>}
        {suyo?.nuevo && (
          <div className="que-pasa">
            <p><strong>Tu plan cambia de precio en {fecha(suyo.nuevo.desde, { month: "long" })}</strong></p>
            <p>Hasta {fecha(primeroDe(suyo.nuevo.desde, -1), { month: "long" })}: {pesos(suyo.precio)} por mes.</p>
            <p>Desde {fecha(suyo.nuevo.desde, { month: "long" })}: {pesos(suyo.nuevo.precio)} por mes.</p>
          </div>
        )}
        {sinCrear.map((m) => <p key={m}>La cuota de {fecha(m, { month: "long" })} todavía no está. Cuando tu estudio la cree, la ves acá.</p>)}
        {plan.alias && (
          <div className="alias">
            <span>
              <small>Alias o CBU para transferir</small>
              <strong>{plan.alias}</strong>
            </span>
            <Copiar texto={plan.alias} />
          </div>
        )}
        {yaPague && (
          <>
            <a className="boton" href={yaPague} target="_blank" rel="noopener noreferrer">Avisar que ya pagué</a>
            <p className="nota">Se abre WhatsApp con el mensaje escrito. Cuando tu estudio cargue el pago, te llega un aviso.</p>
          </>
        )}
      </section>
      {plan.planes.length > 0 && (
        <section className="seccion" aria-labelledby="t-planes">
          <h2 id="t-planes">{plan.planes.some((x) => x.sueltas) ? "Planes" : "Planes por mes"}</h2>
          <ul className="historial">
            {plan.planes.map((x) => (
              <li key={`${x.nombre}-${x.suyo}`} aria-current={x.suyo || undefined}>
                <span>
                  {x.nombre}
                  {x.sueltas && x.dias && <small>Se paga una vez. Vence a los {enDias(x.dias)}</small>}
                  {!x.sueltas && plan.planes.some((y) => y.sueltas) && <small>Por mes</small>}
                  {x.descripcion && <small>{x.descripcion}</small>}
                  {x.suyo && <small>Tu plan</small>}
                </span>
                <span className="marcas">
                  <strong>{pesos(x.precio)}</strong>
                  {x.nuevo && <small>Desde {fecha(x.nuevo.desde, { month: "long" })}: {pesos(x.nuevo.precio)}</small>}
                </span>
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
            {plan.cuotas.map((q, i) => (
              <li key={i}>
                <span>
                  <span className="mes">{mes(q.mes)}</span>
                  {q.plan && <small>{q.plan}</small>}
                  {q.porque && <small>{porque(q)}</small>}
                  {q.pagos.map((x, i) => (
                    <small key={i}>
                      Pagaste {pesos(x.monto)} el {diaYMes(x.fecha)}, {x.medio}
                    </small>
                  ))}
                </span>
                <span className="marcas">
                  <strong>{pesos(q.monto)}</strong>
                  <small>{q.anulada ? "Anulada" : q.monto === 0 ? (q.suelta ? "Sin cargo" : "No pagás este mes") : q.pagado >= q.monto ? "Paga" : q.vencida ? "Vencida" : "Pendiente"}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PantallaAlumna>
  );
}
