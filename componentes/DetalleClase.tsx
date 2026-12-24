"use client";
import { diaSemana, diaYMes, fechaDe, horaDe, mapa, type EstudioAlumna } from "@/lib/formato";
import { Detalle } from "./Detalle";

/** Lo que conviene saber antes de ir. Nunca dice quién más va. */
export function DetalleClase({ id, fecha, hora, profe, horas, queLlevar, direccion, calendario, children, className }: {
  id: string; fecha: string; hora: string; profe?: EstudioAlumna["profes"][number]; horas: number; queLlevar: string | null; direccion?: string | null;
  /** Solo si ya va a esa clase. */
  calendario?: string;
  children: React.ReactNode; className?: string;
}) {
  const limite = Date.parse(`${fecha}T${hora}-03:00`) - horas * 3_600_000;
  const dia = fechaDe(limite);
  return (
    <Detalle
      id={id}
      perezoso
      className={className}
      titulo={`${diaSemana(fecha)} ${diaYMes(fecha)}, ${hora}`}
      contenido={
        <dl className="ficha-clase">
          {profe && (
            <div>
              <dt>Quién la da</dt>
              <dd className="ficha-profe">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {profe.foto && <img src={`/api/profe/${profe.id}?v=${profe.foto}`} alt="" />}
                <span>
                  <strong>{profe.nombre}</strong>
                  {profe.frase && <small>{profe.frase}</small>}
                </span>
              </dd>
            </div>
          )}
          {queLlevar && (
            <div>
              <dt>Qué llevar</dt>
              <dd className="con-saltos">{queLlevar}</dd>
            </div>
          )}
          <div>
            <dt>Si no podés ir</dt>
            <dd>
              {limite > Date.now()
                ? `Avisá antes del ${diaSemana(dia).toLowerCase()} ${diaYMes(dia)} a las ${horaDe(limite)} y no perdés la clase.`
                : "Ya pasó el límite para avisar: si faltás, perdés la clase y se cobra igual. Avisá de todos modos, así otra puede usar tu lugar."}
            </dd>
          </div>
          {direccion && (
            <div>
              <dt>Dónde</dt>
              <dd>
                {direccion}
                <a className="boton suave" href={mapa(direccion)} target="_blank" rel="noopener noreferrer">Cómo llegar</a>
              </dd>
            </div>
          )}
          {calendario && <div><a className="boton suave" href={calendario}>Agregar al calendario</a></div>}
        </dl>
      }
    >
      {children}
    </Detalle>
  );
}
