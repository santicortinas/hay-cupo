"use client";
import { useState } from "react";
import { enPesos, fecha, leerMonto, mensajePrecio, pesos, primeroDe, type PlanEstudio } from "@/lib/formato";
import { Detalle } from "./Detalle";

const mes = (iso: string) => fecha(iso, { month: "long" });
const son = (n: number, una: string, varias: string) => (n === 1 ? `1 alumna ${una}` : `${n} alumnas ${varias}`);

/** El precio de un plan que ya tienen alumnas: antes de guardar dice quiénes pagan qué, y desde cuándo. */
export function PrecioPlan({ p, hoy }: { p: PlanEstudio; hoy: string }) {
  const [escrito, setEscrito] = useState(enPesos(p.nuevo?.precio ?? p.precio));
  const meses = [primeroDe(hoy, 1), primeroDe(hoy, 2)];
  const [desde, setDesde] = useState(p.nuevo?.desde ?? meses[0]);
  const precio = leerMonto(escrito);
  const cambia = precio !== null && precio > 0 && precio !== p.precio;
  return (
    <>
      <label>
        Precio por mes
        <input name="precio" inputMode="numeric" autoComplete="off" value={escrito} onChange={(e) => setEscrito(e.target.value)} required />
      </label>
      {cambia && (
        <fieldset className="grupo">
          <legend>¿Desde qué mes se paga {pesos(precio)}?</legend>
          {meses.map((m) => (
            <label key={m} className="opcion">
              <input type="radio" name="desde" value={m} checked={m === desde} onChange={() => setDesde(m)} />
              Desde {mes(m)}
            </label>
          ))}
        </fieldset>
      )}
      <div className="que-pasa" role="status">
        {cambia ? (
          <>
            <p><strong>Hasta {mes(primeroDe(desde, -1))}:</strong> {son(p.alumnas, "paga", "pagan")} {pesos(p.precio)}.</p>
            <p><strong>Desde {mes(desde)}:</strong> {p.alumnas === 1 ? "paga" : "pagan"} {pesos(precio)}.</p>
            <p>Si alguna ya pagó {mes(desde)}, o le pusiste un monto a mano, esa cuota no cambia.</p>
          </>
        ) : p.nuevo && precio === p.precio ? (
          <p>Si guardás, el precio no cambia: {son(p.alumnas, "sigue", "siguen")} pagando {pesos(p.precio)}.</p>
        ) : (
          <p>{son(p.alumnas, "paga", "pagan")} {pesos(p.precio)} por mes. Si lo cambiás, vas a elegir desde qué mes.</p>
        )}
      </div>
    </>
  );
}

/** A las que no tienen cuenta el aviso no les llega: se les escribe una por una. */
export function AvisarPrecio({ p }: { p: PlanEstudio }) {
  if (!p.nuevo || !p.sinCuenta.length) return null;
  const { precio } = p.nuevo;
  return (
    <Detalle id={`avisar-${p.id}`} titulo="Avisarles el precio nuevo" subtitulo="No tienen cuenta en la app. Tocá una por una: se abre WhatsApp con el mensaje escrito." perezoso className="boton suave" contenido={
      <ul className="lista-camas">
        {p.sinCuenta.map((a) => (
          <li key={a.id}>
            <span className="quien">
              <strong>{a.nombre}</strong>
              <small>{a.telefono ? `Desde ${mes(a.desde)} paga ${pesos(precio)}` : "Sin teléfono cargado"}</small>
            </span>
            {a.telefono && (
              <a className="boton suave" target="_blank" rel="noopener noreferrer"
                href={`https://wa.me/${a.telefono.replace(/\D/g, "")}?text=${encodeURIComponent(mensajePrecio(a.nombre, p.nombre, p.precio, precio, a.desde))}`}>
                Avisarle<span className="oculto"> a {a.nombre} por WhatsApp</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    }>
      Avisarles a {p.sinCuenta.length === 1 ? "1 alumna" : `${p.sinCuenta.length} alumnas`} sin cuenta<span className="oculto"> que cambia {p.nombre}</span>
    </Detalle>
  );
}
