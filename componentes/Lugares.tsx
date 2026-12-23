"use client";
import { useState } from "react";
import { DIAS, diaSemana, diaYMes } from "@/lib/formato";

type Lugar = { fecha: string; hora: string; hay: boolean };

/** La semana que viene, con los horarios donde hay lugar. Tocar uno arma el mensaje: no reserva nada. */
export function Lugares({ nombre, whatsapp, lugares, prueba }: { nombre: string; whatsapp: string | null; lugares: Lugar[]; prueba: { detalle: string | null } | null }) {
  const [elegido, setElegido] = useState<Lugar | null>(null);
  const horas = [...new Set(lugares.map((l) => l.hora))].sort();
  const dias = DIAS.map((dia) => ({ dia, suyos: lugares.filter((l) => diaSemana(l.fecha) === dia) })).filter((d) => d.suyos.length);
  const quiere = prueba ? "tomar una clase de prueba" : "consultar por las clases";
  const cuando = elegido && `${diaSemana(elegido.fecha)} ${diaYMes(elegido.fecha)}, ${elegido.hora}`;
  const mensaje = `Hola! Vi la página de ${nombre} y quiero ${quiere}.${elegido ? ` Me queda bien el ${diaSemana(elegido.fecha).toLowerCase()} ${diaYMes(elegido.fecha)} a las ${elegido.hora}.` : ""}`;
  return (
    <div className="lugares-semana">
      <ul className="grilla" style={{ "--dias": dias.length } as React.CSSProperties}>
        {dias.map(({ dia, suyos }, i) => (
          <li key={dia} style={{ "--col": i + 1 } as React.CSSProperties}>
            <h3><span aria-hidden="true">{dia.slice(0, 3)}</span><span className="oculto">{dia}</span></h3>
            {suyos.map((l) => {
              const style = { "--fila": horas.indexOf(l.hora) + 2 } as React.CSSProperties;
              return l.hay && whatsapp ? (
                <button key={l.fecha + l.hora} type="button" style={style} aria-pressed={l === elegido} onClick={() => setElegido(l === elegido ? null : l)}>
                  {l.hora}<span className="oculto">, {dia.toLowerCase()}, hay lugar</span>
                </button>
              ) : (
                <span key={l.fecha + l.hora} style={style} className={l.hay ? "con-lugar" : undefined}>
                  {l.hora}<span className="oculto">{l.hay ? ", hay lugar" : ", sin lugar"}</span>
                </span>
              );
            })}
          </li>
        ))}
      </ul>
      {whatsapp && (
        <div className="prueba pedir-prueba">
          <div aria-live="polite">
            <strong>{cuando ?? (prueba ? "Vení a probar una clase" : "¿No sabés qué horario elegir?")}</strong>
            {prueba?.detalle && <p>{prueba.detalle}</p>}
          </div>
          <a className="boton" href={`https://wa.me/${whatsapp.slice(1)}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer">
            {elegido ? (prueba ? "Pedir esta clase" : "Consultar por este horario") : prueba ? "Pedir clase de prueba" : "Consultar"}
          </a>
          <small>Se abre WhatsApp. El estudio te confirma si sigue habiendo lugar.</small>
        </div>
      )}
    </div>
  );
}
