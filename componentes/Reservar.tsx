"use client";
import { reservarClase } from "@/lib/acciones-alumna";
import { diaSemana, diaYMes, type PanelAlumna } from "@/lib/formato";
import { Accion } from "./Accion";

/** Con tiempo se reserva de un toque, porque se puede devolver. Pasado el límite, primero pregunta. */
export function Reservar({ o }: { o: PanelAlumna["opciones"][number] }) {
  const cuando = `${diaSemana(o.fecha)} ${diaYMes(o.fecha)}, ${o.hora}`;
  const boton = <>Reservar<span className="oculto"> {cuando}</span></>;
  const ocultos = { clase: o.clase, cuando: `${diaSemana(o.fecha).toLowerCase()} ${diaYMes(o.fecha)} a las ${o.hora}` };
  if (!o.tarde) return <Accion accion={reservarClase} ocultos={ocultos} boton={boton} />;
  return (
    <Accion accion={reservarClase} ocultos={ocultos} boton={boton} confirmar="Sí, reservar" tranquilo>
      <p>Falta poco para esta clase: si la reservás y después no podés ir, la perdés y se cobra igual.</p>
    </Accion>
  );
}
