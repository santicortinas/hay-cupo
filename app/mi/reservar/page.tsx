import type { Metadata } from "next";
import Link from "next/link";
import { Agenda } from "@/componentes/Agenda";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { leerAgenda, leerEstudio, leerMarca, leerPanel, leerProgreso } from "@/lib/alumna";
import { DIAS, diaYMes, enSueltas, LIBRE, porPagar } from "@/lib/formato";

export const metadata: Metadata = { title: "Reservar", robots: { index: false } };

export default async function PaginaReservar({ searchParams }: PageProps<"/mi/reservar">) {
  const progreso = await leerProgreso();
  const p = progreso && (await leerPanel());
  if (!p) return <NoEsAlumna />;
  const [agenda, estudio, marca, pedido] = await Promise.all([leerAgenda(), leerEstudio(), leerMarca(), searchParams]);
  const horas = p.horas === 1 ? "1 hora" : `${p.horas} horas`;
  const n = p.recuperar.length;
  const s = p.sueltas.length;
  const falta = porPagar(p, progreso.hoy);
  const libre = p.plan?.clases === LIBRE;
  const dia = DIAS.find((d) => d === pedido.dia);
  const repetir = dia && typeof pedido.hora === "string" && /^\d\d:\d\d$/.test(pedido.hora) ? { dia, hora: pedido.hora } : undefined;
  return (
    <PantallaAlumna p={progreso} titulo="Reservar">
      <div className="explica">
        {p.frenada ? (
          <p className="que-pasa">Tus reservas están congeladas. Para volver a reservar, hablá con tu estudio.</p>
        ) : (
          <>
            {falta.map((t) => <p key={t} className="que-pasa">{t}</p>)}
            {falta.length > 0 && progreso.vePlan && <Link className="enlace" href="/mi/plan">Ver cuánto debo y cómo pagar</Link>}
            {libre && <p>Tenés pase libre: reservá todas las que quieras, de este mes y del que viene.</p>}
            {p.plan && !libre && (
              <p>
                Tu plan es de {p.plan.clases === 1 ? "1 clase" : `${p.plan.clases} clases`} por mes. Este mes {p.plan.usadas === 0 ? "no usaste ninguna" : `usaste o reservaste ${p.plan.usadas}`}
                {p.plan.proximo > 0 && `, y del próximo reservaste ${p.plan.proximo}`}. Las que no uses no pasan al mes siguiente.
              </p>
            )}
            {p.plan && !p.impago?.vencida && !p.impago?.este && p.impago?.proximo && <p className="nota">Las clases del mes que viene se habilitan cuando pagues ese mes.</p>}
            {p.plan && !p.impago?.vencida && !p.impago?.proximo && p.plan.usadas >= p.plan.clases && <p className="nota">Ya usaste o reservaste todas las de este mes. Lo que reserves ahora sale de tu plan del mes que viene.</p>}
            {n > 0 && (
              <>
                <p>
                  <strong>{n === 1 ? "Tenés 1 clase para recuperar, hasta" : `Tenés ${n} clases para recuperar. La primera vence`} el {diaYMes(p.recuperar[0])}.</strong>
                </p>
                <p className="nota">Hay un máximo de recuperaciones por mes: al llegar, ese mes ya no podés reservar otra.</p>
              </>
            )}
            {s > 0 && (
              <p>
                <strong>Te {s === 1 ? "queda" : "quedan"} {enSueltas(s)}, {s === 1 ? "hasta" : "y la primera vence"} el {diaYMes(p.sueltas[0])}.</strong>
                {(p.plan || n > 0) && " Se usan al final, después de lo demás."}
              </p>
            )}
            {!p.plan && n + s === 0 && !falta.length && <p>Ahora no tenés clases para reservar, pero podés mirar los horarios. Si avisás con {horas} o más que no podés ir a una, la recuperás acá.</p>}
          </>
        )}
      </div>
      {agenda?.length && estudio ? (
        <Agenda agenda={agenda} opciones={p.opciones} estudio={estudio} horas={p.horas} direccion={marca?.direccion} repetir={repetir} />
      ) : (
        <p>Tu estudio todavía no cargó horarios.</p>
      )}
    </PantallaAlumna>
  );
}
