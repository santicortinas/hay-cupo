"use client";
import { Fragment, useState } from "react";
import { cambiarHorario, crearHorario, ponerFija, sacarFija, terminarHorario } from "@/lib/acciones";
import { arranque, DIAS, losDias, quedaLibre, SEMANAS, type Alumna, type Horario, type Profe, type Semanas } from "@/lib/formato";
import { Accion } from "./Accion";
import { Avisos } from "./Avisos";

const Profes = ({ profes, valor }: { profes: Profe[]; valor?: string }) => (
  <select name="profe" defaultValue={valor} required>
    {profes.map((p) => (
      <option key={p.id} value={p.id}>
        {p.nombre}
      </option>
    ))}
  </select>
);

/** Lo que muestra la pantalla: si al guardar ya es otra cosa, la base no lo pisa (sin_cambios). */
const antes = (h: Horario) => [h.dia, h.hora, h.profeId, h.camas.length].join("|");

const queda = (k: Horario["camas"][number]) => {
  const q = quedaLibre(k);
  return q ? SEMANAS[q] : null;
};

export const CuandoViene = ({ hay = ["", "1", "2"], ...p }: { /** Las opciones que tienen lugar. */ hay?: string[]; value?: string; onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void }) => (
  <label>
    Cuándo viene
    <select name="semanas" {...p}>
      {hay.includes("") && <option value="">Todas las semanas</option>}
      {hay.includes("1") && <option value="1">{SEMANAS[1]} del mes</option>}
      {hay.includes("2") && <option value="2">{SEMANAS[2]} del mes</option>}
    </select>
  </label>
);

/** Antes de confirmar: desde cuándo tiene su cama, y qué días la clase ya está completa. */
export function ComoArranca({ h, semanas, alumna }: { h: Horario; semanas: string; alumna?: Alumna }) {
  const { arranca, llenas } = arranque(h, (Number(semanas) || null) as Semanas | null, alumna);
  return (
    <>
      {arranca && <p>Arranca {losDias([arranca])}.</p>}
      {llenas.length > 0 && (
        <p>Sin lugar {losDias(llenas)}: la clase ya está completa. {llenas.length === 1 ? "Le va a quedar una clase para acomodarla" : `Le van a quedar ${llenas.length} clases para acomodarlas`} en otro horario.</p>
      )}
    </>
  );
}

function DejarFija({ h, cama, libre, alumnas }: { h: Horario; cama: number; libre: Semanas | 0; alumnas: Alumna[] }) {
  const [quien, setQuien] = useState("");
  const [semanas, setSemanas] = useState(libre ? String(libre) : "");
  return (
    <Accion accion={ponerFija} ocultos={{ horario: h.id, cama: String(cama), ...(libre ? { semanas: String(libre) } : {}) }} boton="Dejar como fija">
      <label>
        Alumna fija en la cama {cama}{libre ? `, ${SEMANAS[libre]}` : ""}
        <select name="alumna" required value={quien} onChange={(e) => setQuien(e.target.value)}>
          <option value="" disabled>Elegí una alumna</option>
          {alumnas.filter((a) => !a.horarios.some((x) => x.id === h.id)).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
        </select>
      </label>
      {libre === 0 && <CuandoViene value={semanas} onChange={(e) => setSemanas(e.target.value)} />}
      {quien && <ComoArranca h={h} semanas={semanas} alumna={alumnas.find((a) => a.id === quien)} />}
    </Accion>
  );
}

export function Horarios({ horarios, alumnas, profes }: { horarios: Horario[]; alumnas: Alumna[]; profes: Profe[] }) {
  const [elegida, setElegida] = useState<{ horario: string; cama: number } | null>(null);
  const conClases = DIAS.map((_, i) => i).filter((i) => horarios.some((h) => h.dia === i + 1));
  // Empieza en el día de hoy; si hoy no hay clases, en el primero que tenga.
  const [pedido, setPedido] = useState(() => (new Date(new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" })).getUTCDay() + 6) % 7);
  const dia = conClases.includes(pedido) ? pedido : conClases[0];
  const [diaNuevo, setDiaNuevo] = useState(0);
  return (
    <Avisos>
      <details className="plegable">
        <summary className="boton">Agregar horario</summary>
        <Accion accion={crearHorario} boton="Guardar horario" limpiar onHecho={(x) => x.aviso && setPedido(diaNuevo)}>
          <label>
            Día
            <select name="dia" required value={diaNuevo + 1} onChange={(e) => setDiaNuevo(Number(e.target.value) - 1)}>
              {DIAS.map((d, i) => (
                <option key={d} value={i + 1}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label>
            Hora
            <input name="hora" type="time" required />
          </label>
          <label>
            Profe
            <Profes profes={profes} />
          </label>
          <label>
            Camas
            <input name="camas" type="number" inputMode="numeric" min={1} max={30} defaultValue={6} required />
          </label>
          <p>Si ya cancelaste algún día, por ejemplo un feriado, cancelá también la clase nueva de esa fecha.</p>
        </Accion>
      </details>
      {horarios.length === 0 && (
        <div className="vacio">
          <h2>Todavía no hay horarios</h2>
          <p>Agregá el primero con el botón de arriba.</p>
        </div>
      )}
      {conClases.length > 0 && (
        <div className="dias siempre" role="group" aria-label="Elegir día">
          {conClases.map((i) => {
            const quedan = horarios.filter((h) => h.dia === i + 1).flatMap((h) => h.camas.map(quedaLibre));
            const libres = quedan.filter((q) => q === 0).length;
            const texto = libres === 0 ? (quedan.some((q) => q) ? "Unas semanas" : "Completo") : libres === 1 ? "1 libre" : `${libres} libres`;
            return (
              <button key={i} type="button" aria-pressed={i === dia} onClick={() => setPedido(i)}>
                <span className="oculto">{DIAS[i]}</span>
                <strong aria-hidden="true">{DIAS[i].slice(0, 3)}</strong>
                <small>{texto}</small>
              </button>
            );
          })}
        </div>
      )}
      {conClases.filter((i) => i === dia).map((i) => {
        const delDia = horarios.filter((h) => h.dia === i + 1);
        return (
          <section key={i} className="dia-horarios" aria-labelledby={`dia-${i}`}>
            <h2 id={`dia-${i}`}>{DIAS[i]}</h2>
            {delDia.map((h) => {
              const cama = elegida?.horario === h.id ? elegida.cama : 0;
              const ocupantes = cama ? h.camas[cama - 1] : [];
              const libre = quedaLibre(ocupantes);
              return (
                <article key={h.id} className="clase">
                  <header>
                    <h3>{h.hora}</h3>
                    <p>Con {h.profe}</p>
                  </header>
                  <ul className="camas">
                    {h.camas.map((k, j) => (
                      <li key={j}>
                        <button
                          type="button"
                          className={k.length ? "cama" : "cama libre"}
                          aria-pressed={cama === j + 1}
                          onClick={() => setElegida(cama === j + 1 ? null : { horario: h.id, cama: j + 1 })}
                        >
                          <i className="reformer" aria-hidden="true" />
                          <span className="de-quien">
                          {k.length === 0 && <strong>Libre</strong>}
                          {k.map((f) => (
                            <span key={f.alumnaId}>
                              <strong>{f.nombre}</strong>
                              {f.semanas && <small> {SEMANAS[f.semanas]}</small>}
                              {f.enPausa && <small> En pausa</small>}{" "}
                            </span>
                          ))}
                          {queda(k) && <small className="queda">Libre {queda(k)}</small>}
                          <span className="oculto">, cama {j + 1}, {h.hora}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {cama > 0 && (
                    <div className="seleccion">
                      {ocupantes.map((f) => (
                        <Accion
                          key={`sacar-${h.id}-${cama}-${f.alumnaId}`}
                          accion={sacarFija}
                          ocultos={{ horario: h.id, alumna: f.alumnaId }}
                          boton={`Liberar el lugar de ${f.nombre}`}
                          confirmar="Sí, liberar la cama"
                        >
                          <p>
                            {f.nombre} deja de tener esta cama fija de acá en adelante{f.semanas && ` (${SEMANAS[f.semanas]})`}. Las clases que vienen quedan con la
                            cama libre.
                          </p>
                        </Accion>
                      ))}
                      {libre !== null && (
                        <DejarFija key={`${h.id}-${cama}-${libre}`} h={h} cama={cama} libre={libre} alumnas={alumnas} />
                      )}
                    </div>
                  )}
                  <details className="plegable">
                    <summary>Editar este horario</summary>
                    <Accion accion={cambiarHorario} ocultos={{ horario: h.id, antes: antes(h) }} boton="Guardar cambios">
                      <Fragment key={antes(h)}>
                      <label>
                        Día
                        <select name="dia" defaultValue={h.dia} required>
                          {DIAS.map((d, j) => (
                            <option key={d} value={j + 1}>
                              {d}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Hora
                        <input name="hora" type="time" defaultValue={h.hora} required />
                      </label>
                      <label>
                        Profe
                        <Profes profes={profes} valor={h.profeId} />
                      </label>
                      <label>
                        Camas
                        <input name="camas" type="number" inputMode="numeric" min={1} max={30} defaultValue={h.camas.length} required />
                      </label>
                      <p>Si cambiás el día o la hora, las clases que vienen se mudan dentro de su semana. Si el día nuevo ya pasó, la de esta semana queda como estaba.</p>
                      <p>Si lo pasás a un día que ya cancelaste, por ejemplo un feriado, cancelá también la clase de esa fecha.</p>
                      </Fragment>
                    </Accion>
                    <Accion accion={terminarHorario} ocultos={{ horario: h.id }} boton="Dar de baja este horario" confirmar="Sí, dar de baja">
                      <p>
                        Se borran las clases que vienen y las alumnas fijas quedan sin este horario. Las clases que ya pasaron
                        no se tocan.
                      </p>
                    </Accion>
                  </details>
                </article>
              );
            })}
          </section>
        );
      })}
    </Avisos>
  );
}
