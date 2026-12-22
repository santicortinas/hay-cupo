"use client";
import { useState } from "react";
import { cambiarHorario, crearHorario, ponerFija, sacarFija, terminarHorario } from "@/lib/acciones";
import { DIAS, type Alumna, type Horario, type Profe } from "@/lib/formato";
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
            const libres = horarios.filter((h) => h.dia === i + 1).reduce((n, h) => n + h.camas.filter((k) => !k).length, 0);
            const texto = libres === 0 ? "Completo" : libres === 1 ? "1 libre" : `${libres} libres`;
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
              const ocupante = cama ? h.camas[cama - 1] : null;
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
                          className={k ? "cama" : "cama libre"}
                          aria-pressed={cama === j + 1}
                          onClick={() => setElegida(cama === j + 1 ? null : { horario: h.id, cama: j + 1 })}
                        >
                          <strong>{k ? k.nombre : "Libre"}</strong>
                          <span className="oculto">, cama {j + 1}, {h.hora}</span>
                          {k?.enPausa && <small>En pausa</small>}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {cama > 0 && (
                    <div className="seleccion">
                      {ocupante ? (
                        <Accion
                          key={`sacar-${h.id}-${cama}`}
                          accion={sacarFija}
                          ocultos={{ horario: h.id, alumna: ocupante.alumnaId }}
                          boton={`Liberar la cama ${cama}`}
                          confirmar="Sí, liberar la cama"
                        >
                          <p>
                            {ocupante.nombre} deja de tener esta cama fija de acá en adelante. Las clases que vienen quedan con la
                            cama libre.
                          </p>
                        </Accion>
                      ) : (
                        <Accion
                          key={`${h.id}-${cama}`}
                          accion={ponerFija}
                          ocultos={{ horario: h.id, cama: String(cama) }}
                          boton="Dejar como fija"
                        >
                          <label>
                            Alumna fija en la cama {cama}
                            <select name="alumna" required defaultValue="">
                              <option value="" disabled>
                                Elegí una alumna
                              </option>
                              {alumnas
                                .filter((a) => !a.horarios.some((x) => x.id === h.id))
                                .map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.nombre}
                                  </option>
                                ))}
                            </select>
                          </label>
                        </Accion>
                      )}
                    </div>
                  )}
                  <details className="plegable">
                    <summary>Editar este horario</summary>
                    <Accion accion={cambiarHorario} ocultos={{ horario: h.id }} boton="Guardar cambios">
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
