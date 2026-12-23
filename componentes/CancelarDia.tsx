"use client";
import { cancelarDia, reabrirDia } from "@/lib/acciones";
import { diaSemana, diaYMes } from "@/lib/formato";
import { Motivo } from "./Motivo";
import { Accion } from "./Accion";
import { Detalle } from "./Detalle";

const Dias = ({ dias }: { dias: string[] }) => (
  // Si los días cambian, se vuelve a elegir: el navegador pasaría solo al que sigue.
  <select key={dias.join()} name="dia" required defaultValue="">
    <option value="" disabled>
      Elegí un día
    </option>
    {dias.map((d) => (
      <option key={d} value={d}>
        {diaSemana(d)} {diaYMes(d)}
      </option>
    ))}
  </select>
);

/** `cancelables`: días de la semana con clases por venir. `cerrados`: días con clases por venir canceladas. */
export function CancelarDia({ cancelables, cerrados }: { cancelables: string[]; cerrados: string[] }) {
  const titulo = cancelables.length ? "Cancelar un día" : "Volver a abrir un día";
  return (
    <Detalle id="cancelar-dia" titulo={titulo} perezoso className="boton suave" contenido={
      <div className="acciones-clase">
        {cancelables.length > 0 && (
          <Accion accion={cancelarDia} boton="Cancelar el día" confirmar="Sí, cancelar el día" limpiar>
            <p>Se cancelan todas las clases que quedan ese día y cada alumna fija gana una clase para recuperar. A quien reservó con su plan del mes, no se le cuenta.</p>
            <p>A las profes y a las alumnas con cuenta les queda en sus avisos, pero pueden tardar en verlo. Después, en cada clase cancelada tenés el mensaje para escribirle a cada una.</p>
            <label>
              Día
              <Dias dias={cancelables} />
            </label>
            <Motivo />
          </Accion>
        )}
        {cerrados.length > 0 && (
          <details className="plegable" open={!cancelables.length}>
          <summary>{cerrados.length === 1 ? "Volver a abrir el día cancelado" : "Volver a abrir un día cancelado"}</summary>
          <Accion accion={reabrirDia} boton="Volver a abrir el día" limpiar>
            <p>Se abren todas las clases de ese día, también las que hayas cancelado por separado.</p>
            <label>
              Día
              <Dias dias={cerrados} />
            </label>
          </Accion>
          </details>
        )}
      </div>
    }>
      {titulo}
    </Detalle>
  );
}
