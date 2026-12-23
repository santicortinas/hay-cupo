"use client";
import { useState } from "react";
import { cambiarAlerta, reservarClase } from "@/lib/acciones-alumna";
import { diaSemana, diaYMes, type PanelAlumna } from "@/lib/formato";
import { Accion } from "./Accion";

export function LugaresParaRecuperar({ opciones }: { opciones: PanelAlumna["opciones"] }) {
  const [dia, setDia] = useState("");
  const [cuantas, setCuantas] = useState(6);
  const orden = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const dias = orden.filter((d) => opciones.some((o) => diaSemana(o.fecha) === d));
  const vistas = opciones.filter((o) => !dia || diaSemana(o.fecha) === dia);
  if (!opciones.length) return <p>Por ahora no hay clases que puedas reservar.</p>;
  return (
    <>
      <div className="filtros" role="group" aria-label="Qué día te sirve">
        {["", ...dias].map((d) => (
          <button key={d} type="button" aria-pressed={d === dia} onClick={() => (setDia(d), setCuantas(6))}>
            {d || "Todos"}
          </button>
        ))}
      </div>
      {[...Map.groupBy(vistas.slice(0, cuantas), (o) => o.fecha)].map(([fecha, delDia]) => (
      <section key={fecha} className="por-dia" aria-labelledby={`dia-${fecha}`}>
      <h3 id={`dia-${fecha}`}>{diaSemana(fecha)} {diaYMes(fecha)}</h3>
      <ul className="lista-camas">
        {delDia.map((o) => {
          const cuando = `${diaSemana(o.fecha)} ${diaYMes(o.fecha)}, ${o.hora}`;
          return (
            <li key={o.clase}>
              <span className="quien">
                <strong>{o.hora}</strong>
                <small>
                  Con {o.profe}. {o.libre ? <span className="con-lugar">Hay lugar</span> : o.alerta ? "Completa, con alerta" : "Completa"}
                </small>
              </span>
              {o.libre ? (
                <Accion key="reservar" accion={reservarClase} ocultos={{ clase: o.clase }} boton={<>Reservar<span className="oculto"> {cuando}</span></>} />
              ) : (
                <div className="secundaria">
                  <Accion
                    key="alerta"
                    accion={cambiarAlerta}
                    ocultos={{ clase: o.clase, poner: o.alerta ? "no" : "si" }}
                    boton={<>{o.alerta ? "Sacar alerta" : "Poner alerta"}<span className="oculto"> {cuando}</span></>}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      </section>
      ))}
      {vistas.length > cuantas && (
        <button type="button" className="boton suave" onClick={() => setCuantas(cuantas + 6)}>
          Ver más
        </button>
      )}
    </>
  );
}
