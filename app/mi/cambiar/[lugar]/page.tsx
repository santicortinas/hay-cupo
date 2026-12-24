import type { Metadata } from "next";
import Link from "next/link";
import { Accion } from "@/componentes/Accion";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { cambiarClase } from "@/lib/acciones-alumna";
import { leerCambios, leerPanel, leerProgreso } from "@/lib/alumna";
import { diaSemana, diaYMes, luzDeHora, type PanelAlumna } from "@/lib/formato";

export const metadata: Metadata = { title: "Cambiar clase", robots: { index: false } };

export default async function PaginaCambiar({ params }: PageProps<"/mi/cambiar/[lugar]">) {
  const progreso = await leerProgreso();
  const p = progreso && (await leerPanel());
  if (!p) return <NoEsAlumna />;
  const { lugar } = await params;
  const c = p.clases.find((x) => x.lugar === lugar);
  const cuando = (x: { fecha: string; hora: string }) => `${diaSemana(x.fecha).toLowerCase()} ${diaYMes(x.fecha)} a las ${x.hora}`;
  const volver = <Link className="enlace" href="/mi">Volver a Inicio</Link>;
  if (!c || c.falta || c.cancelada || !c.aTiempo || p.frenada)
    return (
      <PantallaAlumna p={progreso} titulo="Cambiar clase">
        <p>
          {p.frenada ? "Tus reservas están congeladas. Para cambiar una clase, hablá con tu estudio."
            : c && !c.falta && !c.cancelada ? `Ya pasó el límite para cambiar la clase del ${cuando(c)}.`
            : "Esa clase ya no está entre las que tenés agendadas."}
        </p>
        {volver}
      </PantallaAlumna>
    );
  const dias = [...Map.groupBy(await leerCambios(lugar, p.horas), (o) => o.fecha)];
  const lista = (cuales: typeof dias) => cuales.map(([f, opciones]) => (
    <section key={f} className="por-dia" aria-labelledby={`d-${f}`}>
      <h2 id={`d-${f}`}>{diaSemana(f)} {diaYMes(f)}</h2>
      <ul className="lista-camas">
        {opciones.map((o) => (
          <li key={o.clase}>
            <strong className={`ventanita ${luzDeHora(o.hora)}`}>{o.hora}</strong>
            <span className="quien">Con {o.profe}</span>
            <Elegir lugar={lugar} o={o} cuando={cuando(o)} />
          </li>
        ))}
      </ul>
    </section>
  ));
  return (
    <PantallaAlumna p={progreso} titulo="Cambiar clase">
      <div className="explica madera">
        <p>Vas a cambiar la del <strong>{cuando(c)}</strong>, con {c.profe}. Elegí la nueva.</p>
        <p>Tu lugar se suelta recién cuando la nueva queda confirmada.{!c.recupera && !c.delPlan && " Tu turno fijo de las otras semanas no cambia."}</p>
      </div>
      {dias.length ? lista(dias.slice(0, 4)) : (
        <p>Ahora no hay otra clase por la que la puedas cambiar{c.delPlan && " este mes"}: están completas o no entran en lo que podés reservar. Tu clase sigue igual.</p>
      )}
      {dias.length > 4 && (
        <details className="plegable">
          <summary>Ver más días</summary>
          {lista(dias.slice(4))}
        </details>
      )}
      {volver}
    </PantallaAlumna>
  );
}

function Elegir({ lugar, o, cuando }: { lugar: string; o: PanelAlumna["opciones"][number]; cuando: string }) {
  const boton = <>Cambiar<span className="oculto"> por la del {cuando}</span></>;
  const ocultos = { lugar, clase: o.clase, cuando };
  if (!o.tarde) return <Accion accion={cambiarClase} ocultos={ocultos} boton={boton} />;
  return (
    <Accion accion={cambiarClase} ocultos={ocultos} boton={boton} confirmar="Sí, cambiar" tranquilo>
      <p>Falta poco para esta clase: si la elegís y después no podés ir, la perdés y se cobra igual.</p>
    </Accion>
  );
}
