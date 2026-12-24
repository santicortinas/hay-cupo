import { type Cama, type Clase, type Profe } from "@/lib/formato";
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

/** La luz de la ventana a la hora de la clase: entra de un lado a la mañana, del otro a la tarde, y de noche no hay. */
export function luzDe(hora: string) {
  const h = Number(hora.slice(0, 2)) + Number(hora.slice(3)) / 60;
  const dia = Math.min(1, Math.max(0, (h - 7) / 12));
  return { "--luz": h < 6 || h >= 20 ? 0 : h >= 19 ? 0.5 : 1, "--sesgo": `${Math.round(34 - 68 * dia)}deg`, "--desde": `${Math.round(6 + 46 * dia)}%`, ...(h >= 17 && { "--rayo": "var(--tarde)" }) } as React.CSSProperties;
}

/** El salón visto de arriba: un reformer por cama. */
export function Camas({ clase, duena, profes }: { clase: Clase; duena: boolean; profes?: Profe[] }) {
  const n = clase.camas.length;
  // Hasta seis, en una fila. Con más, en filas parejas.
  const porFila = Math.ceil(n / Math.ceil(n / 6));
  return (
    <ul className={clase.empezo && !clase.termino ? "salon en-curso" : "salon"} style={{ "--por-fila": porFila, ...luzDe(clase.hora) } as React.CSSProperties}>
      {clase.camas.map((k, i) => {
        const className = `lugar ${k.estado}`;
        if (k.estado === "libre")
          return (
            <li key={i}>
              {duena && !clase.empezo ? (
                <VerClase clase={clase} duena={duena} profes={profes} inicial={`ocupar-${i}`} className={className}>
                  <Reformer k={k} />
                  <span className="oculto">, ocupar la cama {i + 1} de las {clase.hora}</span>
                </VerClase>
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
