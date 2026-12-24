"use client";
import { useEffect, useState } from "react";
import { cancelarDia, cancelarDias, contarCierre, reabrirDia } from "@/lib/acciones";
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

const HOY = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

function VariosDias() {
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [cierre, setCierre] = useState<{ de: string; n: Awaited<ReturnType<typeof contarCierre>> }>();
  const rango = desde && hasta >= desde ? `${desde}|${hasta}` : "";
  useEffect(() => {
    if (!rango) return;
    let vigente = true;
    const [a, b] = rango.split("|");
    contarCierre(a, b).then((n) => vigente && setCierre({ de: rango, n }), () => {});
    return () => {
      vigente = false;
    };
  }, [rango]);
  const n = cierre?.de === rango ? cierre.n : null;
  const tope = new Date(Date.parse(HOY()) + 56 * 86_400_000).toISOString().slice(0, 10);
  return (
    <Accion accion={cancelarDias} boton="Cerrar varios días seguidos" confirmar="Sí, cerrar esos días" limpiar onHecho={(r) => r.aviso && !r.viejo && (setDesde(""), setHasta(""))}>
      <p>Por ejemplo, por vacaciones o una mudanza. Se cancelan todas las clases de esos días.</p>
      <label>
        Desde
        <input name="desde" type="date" min={HOY()} max={tope} value={desde} onChange={(e) => setDesde(e.target.value)} required />
      </label>
      <label>
        Hasta
        <input name="hasta" type="date" min={desde || HOY()} max={tope} value={hasta} onChange={(e) => setHasta(e.target.value)} required />
      </label>
      <fieldset className="grupo">
        <legend>¿Las alumnas fijas recuperan esas clases?</legend>
        <label className="opcion"><input type="radio" name="recuperan" value="si" required /> Sí, ganan una clase por cada una</label>
        <label className="opcion"><input type="radio" name="recuperan" value="no" required /> No, el estudio cierra y no se recuperan</label>
      </fieldset>
      <p>La que venía a recuperar o reservó con su plan del mes no pierde su clase en ningún caso. La cuota no cambia.</p>
      <Motivo />
      <p role="status">{n && (n.clases === 0 ? "En esos días no quedan clases para cancelar." : <strong>{n.clases === 1 ? "Se cancela 1 clase" : `Se cancelan ${n.clases} clases`}. Si se recuperan, {n.recuperan === 1 ? "es 1 clase" : `son ${n.recuperan} clases`} para dar.</strong>)}</p>
    </Accion>
  );
}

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
        {cancelables.length > 0 && <VariosDias />}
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
