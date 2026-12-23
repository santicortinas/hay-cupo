import { diaSemana, diaYMes, type Clase } from "@/lib/formato";
import { Detalle } from "./Detalle";
import { OcuparLugar } from "./OcuparLugar";

export function Camas({ clase, duena }: { clase: Clase; duena: boolean }) {
  return (
    <ul className="camas">
      {clase.camas.map((k, i) =>
        k.estado === "libre" && duena && !clase.empezo ? (
          <li key={i}>
            <Detalle
              id={`ocupar-${clase.id}-${i}`}
              titulo="Ocupar un lugar"
              subtitulo={`${diaSemana(clase.fecha)} a las ${clase.hora}, con ${clase.profe}`}
              perezoso
              className="cama libre"
              contenido={<OcuparLugar clase={clase.id} cuando={`${diaSemana(clase.fecha).toLowerCase()} ${diaYMes(clase.fecha)} a las ${clase.hora}`} cama={i + 1} />}
            >
              <strong>Libre</strong>
              {k.falta && <small>Falta {k.falta}</small>}
              <span className="ocupar">
                Ocupar<span className="oculto"> la cama {i + 1} de las {clase.hora}</span>
              </span>
            </Detalle>
          </li>
        ) : (
          <li key={i} className={`cama ${k.estado}`}>
            <strong>{k.estado === "libre" ? "Libre" : k.nombre}</strong>
            {k.estado === "recupera" && <small>Recupera</small>}
            {(k.estado === "plan" || k.estado === "suelta") && <small>Reservó</small>}
            {k.estado === "libre" && k.falta && <small>Falta {k.falta}</small>}
          </li>
        ),
      )}
    </ul>
  );
}
