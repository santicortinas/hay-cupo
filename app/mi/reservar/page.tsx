import type { Metadata } from "next";
import Link from "next/link";
import { Agenda } from "@/componentes/Agenda";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { leerAgenda, leerEstudio, leerMarca, leerPanel, leerPlan, leerProgreso } from "@/lib/alumna";
import { DIAS, diaYMes, enSueltas, LIBRE, porPagar } from "@/lib/formato";

export const metadata: Metadata = { title: "Reservar", robots: { index: false } };

export default async function PaginaReservar({ searchParams }: PageProps<"/mi/reservar">) {
  const progreso = await leerProgreso();
  const p = progreso && (await leerPanel());
  if (!p) return <NoEsAlumna />;
  const [agenda, estudio, marca, pedido, plan] = await Promise.all([leerAgenda(), leerEstudio(), leerMarca(), searchParams, leerPlan()]);
  const horas = p.horas === 1 ? "1 hora" : `${p.horas} horas`;
  const n = p.recuperar.length;
  const s = p.sueltas.length;
  const falta = porPagar(p, progreso.hoy);
  const libre = p.plan?.clases === LIBRE;
  const i = p.impago;
  // Los meses de su plan que todavía no pagó, como "2027-01".
  const [anio, mes] = progreso.hoy.split("-").map(Number);
  const meses = [i?.este && progreso.hoy.slice(0, 7), i?.proximo && new Date(Date.UTC(anio, mes, 1)).toISOString().slice(0, 7)].filter((m) => !!m) as string[];
  // Si el estudio no muestra los planes, no se sabe si tiene uno.
  const sinPlan = plan !== null && !plan.planes.some((x) => x.suyo);
  const dia = DIAS.find((d) => d === pedido.dia);
  const repetir = dia && typeof pedido.hora === "string" && /^\d\d:\d\d$/.test(pedido.hora) ? { dia, hora: pedido.hora } : undefined;
  return (
    <PantallaAlumna p={progreso} titulo="Reservar">
      <div className="explica madera">
        {p.pausa && (
          <p className="que-pasa">
            {p.pausa.desde > progreso.hoy ? "Vas a estar" : "Estás"} en pausa desde el {diaYMes(p.pausa.desde)}. Volvés el {diaYMes(p.pausa.vuelve)}: podés reservar para los días en que no estás en pausa.
          </p>
        )}
        {p.frenada ? (
          <p className="que-pasa">Tus reservas están congeladas. Para volver a reservar, hablá con tu estudio.</p>
        ) : (
          <>
            {falta.map((t) => <p key={t} className="que-pasa">{t}</p>)}
            {falta.length > 0 && progreso.vePlan && <Link className="enlace" href="/mi/plan">Ver cuánto debo y cómo pagar</Link>}
            {libre && !i?.vencida && !i?.este && <p>Tenés pase libre: reservá todas las que quieras, de este mes{!i?.proximo && " y del que viene"}.</p>}
            {p.plan && !libre && (
              <p>
                Tu plan es de {p.plan.clases === 1 ? "1 clase" : `${p.plan.clases} clases`} por mes. Este mes {p.plan.usadas === 0 ? "no usaste ninguna" : `usaste o reservaste ${p.plan.usadas}`}
                {p.plan.proximo > 0 && `, y del próximo reservaste ${p.plan.proximo}`}.
              </p>
            )}
            {p.plan && !p.impago?.vencida && !p.impago?.este && p.impago?.proximo && <p className="nota">Para reservar clases del mes que viene, primero tiene que estar pago ese mes.</p>}
            {p.plan && !p.impago?.vencida && !p.impago?.proximo && p.plan.usadas >= p.plan.clases && <p className="nota">Ya usaste o reservaste todas las de este mes. Lo que reserves ahora sale de tu plan del mes que viene.</p>}
            {n > 0 && (
              <>
                <p>
                  <strong>{n === 1 ? "Tenés 1 clase para recuperar, hasta" : `Tenés ${n} clases para recuperar. La primera vence`} el {diaYMes(p.recuperar[0])}.</strong>
                </p>
              </>
            )}
            {s > 0 && (
              <p>
                <strong>Te {s === 1 ? "queda" : "quedan"} {enSueltas(s)}, {s === 1 ? "hasta" : "y la primera vence"} el {diaYMes(p.sueltas[0])}.</strong>
              </p>
            )}
            {(n > 0 || (p.plan && !libre)) && (
              <details className="plegable">
                <summary>Cómo se usan</summary>
                {n > 0 && <p>Podés recuperar hasta {p.max} por mes. Este mes {p.recuperadas === 0 ? "todavía no usaste ninguna" : `ya usaste o reservaste ${p.recuperadas}`}. No cuentan las de clases que canceló el estudio.</p>}
                {p.plan && !libre && <p>Las clases de tu plan que no uses se pierden al terminar el mes.</p>}
                {s > 0 && <p>Las clases sueltas se usan al final, después de lo demás.</p>}
              </details>
            )}
            {!p.plan && n + s === 0 && !falta.length && <p>Ahora no tenés clases para reservar. {progreso.vePlan ? <>Pedí un plan o clases sueltas en <Link href="/mi/plan">Mi plan</Link>.</> : "Para sumar clases, hablá con tu estudio."}{!sinPlan && ` Si avisás con ${horas} o más que no podés ir a una, la recuperás acá.`} Mientras tanto, podés mirar los horarios.</p>}
          </>
        )}
      </div>
      {agenda?.length && estudio ? (
        <Agenda agenda={agenda} opciones={p.opciones} estudio={estudio} horas={p.horas} direccion={marca?.direccion} sinPagar={p.plan && !i?.vencida ? meses : []} plan={p.frenada || p.pausa || i?.vencida || n + s > 0 ? null : p.plan} hoy={progreso.hoy} repetir={repetir} />
      ) : (
        <p>Tu estudio todavía no cargó horarios.</p>
      )}
    </PantallaAlumna>
  );
}
