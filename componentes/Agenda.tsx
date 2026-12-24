"use client";
import Link from "next/link";
import { useState } from "react";
import { cambiarAlerta } from "@/lib/acciones-alumna";
import { diaSemana, diaYMes, fecha as escribir, luzDeHora, type ClaseAgenda, type EstudioAlumna, type PanelAlumna } from "@/lib/formato";
import { Accion } from "./Accion";
import { DetalleClase } from "./DetalleClase";
import { Reservar } from "./Reservar";

type Props = {
  agenda: ClaseAgenda[];
  opciones: PanelAlumna["opciones"];
  estudio: EstudioAlumna;
  horas: number;
  direccion?: string | null;
  /** Los meses de su plan sin pagar, como "2027-01". */
  sinPagar: string[];
  /** Solo si todo lo que reserva sale de su plan del mes. */
  plan: PanelAlumna["plan"];
  hoy: string;
  /** Viene de "Reservar de nuevo": solo ese día de la semana, a esa hora. */
  repetir?: { dia: string; hora: string };
};

/** Todos los horarios del estudio. En cada uno, lo que ella puede hacer. */
export function Agenda({ agenda, opciones, estudio, horas, direccion, sinPagar, plan, hoy, repetir }: Props) {
  const [profe, setProfe] = useState("");
  const [elegido, setElegido] = useState("");
  const puede = new Map(opciones.map((o) => [o.clase, o]));
  const vistas = agenda.filter((c) => (!profe || c.profe === profe) && (!repetir || (diaSemana(c.fecha) === repetir.dia && c.hora === repetir.hora)));
  const dias = [...Map.groupBy(vistas, (c) => c.fecha)];
  const conLugar = (clases: ClaseAgenda[]) => clases.some((c) => puede.get(c.clase)?.libre);
  // Si el día elegido no tiene clases con ese filtro, el primero donde pueda reservar.
  const dia = dias.find(([f]) => f === elegido) ?? dias.find(([, cs]) => conLugar(cs)) ?? dias[0];
  // Con el teclado, la tira es una sola parada y se recorre con las flechas.
  const mover = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = dias.findIndex(([f]) => f === dia[0]);
    const a = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: dias.length - 1 }[e.key];
    if (a === undefined || !dias[a]) return;
    e.preventDefault();
    setElegido(dias[a][0]);
    (e.currentTarget.children[a] as HTMLElement).focus();
  };
  /** Hay lugar y no aparece ningún botón: por qué. */
  const porQue = () => {
    if (!dia || !plan || conLugar(dia[1]) || !dia[1].some((c) => c.lugar && !c.va)) return null;
    const mes = dia[0].slice(0, 7);
    if (sinPagar.includes(mes)) return null;
    const lejos = (Number(mes.slice(0, 4)) - Number(hoy.slice(0, 4))) * 12 + Number(mes.slice(5)) - Number(hoy.slice(5, 7));
    const nombre = escribir(dia[0], { month: "long" });
    if (lejos > 1) return `Las reservas de ${nombre} se abren el 1 de ${escribir(new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)) - 2, 1)).toISOString().slice(0, 10), { month: "long" })}.`;
    return (lejos ? plan.proximo : plan.usadas) >= plan.clases ? `Ya usaste o reservaste todas las clases de tu plan de ${nombre}.` : null;
  };
  const motivo = porQue();
  const profes = estudio.profes.filter((p) => agenda.some((c) => c.profe === p.id));
  return (
    <>
      {repetir && (
        <p className="nota">
          Mostramos solo {repetir.dia.toLowerCase()} a las {repetir.hora}. <Link href="/mi/reservar">Ver todos los horarios</Link>
        </p>
      )}
      {profes.length > 1 && (
        <label className="elegir-profe">
          Profe
          <select value={profe} onChange={(e) => setProfe(e.target.value)}>
            <option value="">Todas</option>
            {profes.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </label>
      )}
      {!dia ? (
        <p>No hay clases con ese horario en las próximas semanas.</p>
      ) : (
        <>
          <div className="tira" role="toolbar" aria-label="Qué día" onKeyDown={mover}>
            {dias.map(([f, cs]) => (
              <button key={f} type="button" aria-pressed={f === dia[0]} tabIndex={f === dia[0] ? 0 : -1} onClick={() => setElegido(f)}>
                <span aria-hidden="true">{diaSemana(f).slice(0, 3)}</span>
                <strong aria-hidden="true">{Number(f.slice(8))}</strong>
                <small aria-hidden="true">{escribir(f, { month: "short" }).slice(0, 3)}</small>
                {conLugar(cs) && <i aria-hidden="true" />}
                <span className="oculto">{diaSemana(f)} {diaYMes(f)}{conLugar(cs) && ", con lugar para vos"}</span>
              </button>
            ))}
          </div>
          <section className="por-dia" aria-labelledby="t-dia">
            <h2 id="t-dia">{diaSemana(dia[0])} {diaYMes(dia[0])}</h2>
            {sinPagar.includes(dia[0].slice(0, 7)) && !conLugar(dia[1]) && <p className="nota">Las clases de tu plan de {escribir(dia[0], { month: "long" })} se habilitan cuando esté pago ese mes.</p>}
            {motivo && <p className="nota">{motivo}</p>}
            <ul className="lista-camas">
              {dia[1].map((c) => {
                const o = puede.get(c.clase);
                const p = estudio.profes.find((x) => x.id === c.profe);
                return (
                  <li key={c.clase}>
                    <strong className={`ventanita ${luzDeHora(c.hora)}`}>{c.hora}</strong>
                    <span className="quien">
                      <small>
                        Con {p?.nombre}. {c.va ? "Ya vas" : o?.libre ? <span className="con-lugar">Hay lugar</span> : c.lugar ? "" : o?.alerta ? "Completa, con alerta" : "Completa"}
                      </small>
                      <DetalleClase id={`d-${c.clase}`} className="enlace" fecha={c.fecha} hora={c.hora} profe={p} horas={horas} queLlevar={estudio.queLlevar} direccion={direccion}>
                        Ver la clase<span className="oculto"> de las {c.hora}</span>
                      </DetalleClase>
                    </span>
                    {!o || c.va ? null : o.libre ? (
                      <Reservar key="reservar" o={o} />
                    ) : (
                      <div className="secundaria">
                        <Accion
                          key="alerta"
                          accion={cambiarAlerta}
                          ocultos={{ clase: o.clase, poner: o.alerta ? "no" : "si" }}
                          boton={<>{o.alerta ? "Sacar alerta" : "Poner alerta"}<span className="oculto"> {diaSemana(c.fecha)} {diaYMes(c.fecha)}, {c.hora}</span></>}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </>
  );
}
