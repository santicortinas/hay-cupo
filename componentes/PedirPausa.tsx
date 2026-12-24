"use client";
import { useState } from "react";
import { diaYMes, escribirle } from "@/lib/formato";

/** Arma el pedido. La pausa la carga el estudio. */
export function PedirPausa({ whatsapp, nombre, hoy }: { whatsapp: string; nombre: string; hoy: string }) {
  const [desde, setDesde] = useState("");
  const [vuelve, setVuelve] = useState("");
  const listo = desde >= hoy && vuelve > desde;
  return (
    <div className="formulario">
      <label>
        ¿Desde cuándo no venís?
        <input type="date" min={hoy} value={desde} onChange={(e) => setDesde(e.target.value)} />
      </label>
      <label>
        ¿Qué día volvés?
        <input type="date" min={desde || hoy} value={vuelve} onChange={(e) => setVuelve(e.target.value)} />
      </label>
      {listo ? (
        <a className="boton" target="_blank" rel="noopener noreferrer"
          href={escribirle(whatsapp, `Soy ${nombre.replace(/\.$/, "")}. No voy a poder ir desde el ${diaYMes(desde)} y vuelvo el ${diaYMes(vuelve)}. ¿Me cargás una pausa?`)}>
          Pedirla por WhatsApp
        </a>
      ) : <p>{desde && vuelve ? "El día que volvés tiene que ser posterior al primero." : "Elegí las dos fechas y te armamos el mensaje."}</p>}
      <p>Hasta que tu estudio la cargue, tus clases siguen igual. Preguntales cómo queda la cuota.</p>
    </div>
  );
}
