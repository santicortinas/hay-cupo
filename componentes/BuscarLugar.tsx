"use client";
import { useEffect, useState } from "react";
import { asignar, buscarLugares } from "@/lib/acciones";
import { diaSemana, diaYMes, enlaceWhatsApp } from "@/lib/formato";
import { Accion } from "./Accion";

type Datos = Awaited<ReturnType<typeof buscarLugares>>;

export function BuscarLugar({ recuperacion }: { recuperacion: string }) {
  const [datos, setDatos] = useState<Datos | undefined>();
  const [error, setError] = useState("");
  const [todas, setTodas] = useState(false);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    buscarLugares(recuperacion).then((d) => vigente && setDatos(d), () => vigente && setError("No pudimos conectarnos. Cerrá este panel y probá de nuevo."));
    return () => {
      vigente = false;
    };
  }, [recuperacion, intento]);

  if (datos === undefined) return error ? <p role="alert">{error}</p> : <p role="status">Cargando lugares</p>;
  if (datos === null) return <p>Esa recuperación ya no está disponible.</p>;
  const { nombre, telefono, vence, suelta, cancelada, opciones } = datos;
  const vistas = todas ? opciones : opciones.slice(0, 6);
  return (
    <div className="formulario">
      <p>
        {nombre} {suelta ? "puede usar su clase suelta" : "puede recuperar"} hasta el {diaSemana(vence).toLowerCase()} {diaYMes(vence)}
      </p>
      {telefono ? (
        <a
          className="boton suave"
          href={enlaceWhatsApp(telefono, { nombre, vence, suelta, cancelada, opciones })}
          target="_blank"
          rel="noopener noreferrer"
        >
          Escribirle por WhatsApp
        </a>
      ) : (
        <p>Cargá su teléfono en Alumnas para escribirle.</p>
      )}
      <p role="alert">{error}</p>
      {opciones.length === 0 ? (
        <p>No hay clases donde la pueda usar antes de esa fecha: están completas{suelta ? "" : ", o ya llegó al máximo de recuperaciones por mes"}.</p>
      ) : (
        <ul className="lista-camas opciones">
          {vistas.map((o) => (
            <li key={o.clase}>
              <span className="quien">
                <strong>
                  {diaSemana(o.fecha)} {diaYMes(o.fecha)}, {o.hora}
                </strong>
                <small>Con {o.profe}</small>
              </span>
              <span className="hay">{o.libres === 1 ? "1 libre" : `${o.libres} libres`}</span>
              <Accion
                accion={asignar}
                ocultos={{ recuperacion, clase: o.clase, para: `${nombre} viene el ${diaSemana(o.fecha).toLowerCase()} ${diaYMes(o.fecha)} a las ${o.hora}` }}
                boton={
                  <>
                    Asignar<span className="oculto"> {diaSemana(o.fecha)} {o.hora}</span>
                  </>
                }
                onHecho={(r) => {
                  setError(r.error ?? "");
                  // Otra persona pudo ocupar la cama: se vuelven a pedir los lugares.
                  if (r.error || r.viejo) setIntento((n) => n + 1);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {!todas && opciones.length > 6 && (
        <button type="button" className="boton suave" onClick={() => setTodas(true)}>
          Ver más
        </button>
      )}
    </div>
  );
}
