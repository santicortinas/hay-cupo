"use client";
import { useState } from "react";
import { DIAS } from "@/lib/formato";

/** Arma el mensaje con el horario elegido. No guarda nada: sigue en WhatsApp. */
export function PedirPrueba({ nombre, whatsapp, horarios }: { nombre: string; whatsapp: string; horarios: { dia: number; horas: string[] }[] }) {
  const [cuando, setCuando] = useState("");
  const mensaje = `Hola! Vi la página de ${nombre} y quiero tomar una clase de prueba.${cuando && ` Me queda bien el ${cuando}.`}`;
  return (
    <div className="pedir-prueba">
      {horarios.length > 0 && (
        <label>
          ¿Qué horario te queda bien?
          <select value={cuando} onChange={(e) => setCuando(e.target.value)}>
            <option value="">Todavía no sé</option>
            {horarios.map(({ dia, horas }) => (
              <optgroup key={dia} label={DIAS[dia - 1]}>
                {horas.map((h) => (
                  <option key={h} value={`${DIAS[dia - 1].toLowerCase()} a las ${h}`}>
                    {DIAS[dia - 1]} {h}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      <a className="boton" href={`https://wa.me/${whatsapp.slice(1)}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer">
        Pedir clase de prueba
      </a>
      <small>Se abre WhatsApp. El estudio te confirma si hay lugar.</small>
    </div>
  );
}
