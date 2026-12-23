import { diaSemana, diaYMes, type Cama, type Clase, type Profe } from "@/lib/formato";
import { Detalle } from "./Detalle";
import { OcuparLugar } from "./OcuparLugar";
import { VerClase } from "./VerClase";

function Reformer({ k }: { k: Cama }) {
  return (
    <>
      <i className="reformer" aria-hidden="true" />
      <strong>{k.estado === "libre" ? "Libre" : k.nombre}</strong>
      {k.estado === "recupera" && <small>Recupera</small>}
      {(k.estado === "plan" || k.estado === "suelta") && <small>Reservó</small>}
      {k.estado === "libre" && (k.falta ? <small>Falta {k.falta}</small> : k.fijo !== undefined && <small>{k.fijo ? "Para fijo" : "Solo hoy"}</small>)}
    </>
  );
}

/** El salón visto de arriba: un reformer por cama. */
export function Camas({ clase, duena, profes }: { clase: Clase; duena: boolean; profes?: Profe[] }) {
  const n = clase.camas.length;
  // Hasta seis, en una fila. Con más, en filas parejas.
  const porFila = Math.ceil(n / Math.ceil(n / 6));
  return (
    <ul className="salon" style={{ "--por-fila": porFila } as React.CSSProperties}>
      {clase.camas.map((k, i) => {
        const className = `lugar ${k.estado}`;
        if (k.estado === "libre")
          return (
            <li key={i}>
              {duena && !clase.empezo ? (
                <Detalle
                  id={`ocupar-${clase.id}-${i}`}
                  titulo="Ocupar un lugar"
                  subtitulo={`${diaSemana(clase.fecha)} a las ${clase.hora}, con ${clase.profe}`}
                  perezoso
                  className={className}
                  contenido={<OcuparLugar clase={clase.id} cuando={`${diaSemana(clase.fecha).toLowerCase()} ${diaYMes(clase.fecha)} a las ${clase.hora}`} cama={i + 1} />}
                >
                  <Reformer k={k} />
                  <span className="oculto">, ocupar la cama {i + 1} de las {clase.hora}</span>
                </Detalle>
              ) : (
                <div className={className}><Reformer k={k} /></div>
              )}
            </li>
          );
        return (
          <li key={i}>
            {clase.cambiable ? (
              <VerClase clase={clase} duena={duena} profes={profes} inicial={`falta-${k.lugar}`} className={className}>
                <Reformer k={k} />
                <span className="oculto">, cargar su falta en la clase de las {clase.hora}</span>
              </VerClase>
            ) : (
              <div className={className}><Reformer k={k} /></div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
