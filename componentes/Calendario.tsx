"use client";
import { useState } from "react";
import { ponerFija } from "@/lib/acciones";
import { camaPara, comoEsta, DIAS, diaSemana, diaYMes, libres, quedaLibre, SEMANAS, type Alumna, type Clase, type Horario, type Profe } from "@/lib/formato";
import { Accion } from "./Accion";
import { Avisos } from "./Avisos";
import { CuandoViene } from "./Horarios";
import { VerClase } from "./VerClase";

const enFijos = (n: number) => (n === 1 ? "1 fijo" : `${n} fijos`);
const enLugares = (n: number) => (n === 1 ? "1 lugar libre" : `${n} lugares libres`);
/** "lunes" ya es plural; "sábado" no. */
const losDias = (dia: number) => `los ${DIAS[dia - 1].toLowerCase()}${dia > 5 ? "s" : ""}`;

function DarFijo({ h, alumnas }: { h: Horario; alumnas: Alumna[] }) {
  const hay = ["", "1", "2"].filter((s) => camaPara(h, s));
  const [pedidas, pedir] = useState(hay[0]);
  const semanas = hay.includes(pedidas) ? pedidas : hay[0];
  return (
    <Accion accion={ponerFija} ocultos={{ horario: h.id, cama: String(camaPara(h, semanas)) }} boton="Dar turno fijo">
      <label>
        Alumna
        <select name="alumna" required defaultValue="">
          <option value="" disabled>Elegí una alumna</option>
          {alumnas.filter((a) => !a.horarios.some((x) => x.id === h.id)).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
        </select>
      </label>
      <CuandoViene hay={hay} value={semanas} onChange={(e) => pedir(e.target.value)} />
    </Accion>
  );
}

/** Arriba de cada columna, los turnos fijos libres de ese día de la semana. En cada fecha, los lugares libres de ese día. */
export function Calendario({ hoy, mes, clases, horarios, alumnas, profes }: {
  hoy: string; mes: string; clases: Clase[]; horarios: Horario[]; alumnas: Alumna[]; profes: Profe[];
}) {
  const quedan = (h: Horario) => h.camas.map(quedaLibre).filter((q) => q !== null);
  const fijos = DIAS.map((_, i) => horarios.filter((h) => h.dia === i + 1).reduce((s, h) => s + quedan(h).length, 0));
  const columna = (f: string) => ((new Date(f).getUTCDay() + 6) % 7) + 1;
  const [elegido, elegir] = useState<number | string>(() => {
    const desde = columna(hoy) - 1;
    const orden = DIAS.map((_, i) => ((desde + i) % 7) + 1);
    return orden.find((d) => fijos[d - 1]) ?? orden.find((d) => horarios.some((h) => h.dia === d))!;
  });
  const total = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
  const fechas = Array.from({ length: total }, (_, i) => `${mes.slice(0, 8)}${String(i + 1).padStart(2, "0")}`);
  const conDomingo = horarios.some((h) => h.dia === 7) || clases.some((c) => columna(c.fecha) === 7);
  const dias = DIAS.map((_, i) => i + 1).slice(0, conDomingo ? 7 : 6);
  const delDia = typeof elegido === "string" ? clases.filter((c) => c.fecha === elegido) : [];
  const conLugar = horarios.filter((h) => h.dia === elegido && quedan(h).length > 0);
  return (
    <Avisos>
      <div className="mes-y-dia">
        <div>
          <div className="calendario" style={{ "--dias": dias.length } as React.CSSProperties}>
            {dias.map((d) => horarios.some((h) => h.dia === d) ? (
              <button key={d} type="button" className="cabeza" aria-pressed={elegido === d} onClick={() => elegir(d)}>
                <span aria-hidden="true">{DIAS[d - 1].slice(0, 3)}</span>
                <small aria-hidden="true" className={fijos[d - 1] ? "hay" : undefined}>{fijos[d - 1] ? enFijos(fijos[d - 1]) : "Lleno"}</small>
                <span className="oculto">{DIAS[d - 1]}, {fijos[d - 1] ? `${enFijos(fijos[d - 1])} ${fijos[d - 1] === 1 ? "libre" : "libres"}` : "sin turnos fijos libres"}</span>
              </button>
            ) : <span key={d} className="cabeza">{DIAS[d - 1].slice(0, 3)}</span>)}
            {fechas.filter((f) => columna(f) <= dias.length).map((f) => {
              const suyas = clases.filter((c) => c.fecha === f);
              const n = suyas.reduce((s, c) => s + libres(c), 0);
              const col = columna(f);
              const estado = !suyas.length ? "" : suyas.every((c) => c.cancelada) ? "Cerrado" : f < hoy || suyas.every((c) => c.cancelada || c.empezo) ? "" : n ? enLugares(n) : "Lleno";
              const clase = `fecha${f === hoy ? " es-hoy" : ""}${f < hoy ? " pasada" : ""}${col === elegido && f >= hoy ? " de-columna" : ""}`;
              const numero = Number(f.slice(8));
              return suyas.length ? (
                <button key={f} type="button" className={clase} style={{ gridColumn: col }} aria-pressed={elegido === f} onClick={() => elegir(f)}>
                  <strong aria-hidden="true">{numero}</strong>
                  {estado && <small aria-hidden="true" className={n ? "hay" : undefined}>{n ? <>{n}<span className="largo"> {n === 1 ? "libre" : "libres"}</span></> : estado}</small>}
                  <span className="oculto">{diaSemana(f)} {diaYMes(f)}{f === hoy && ", hoy"}{estado && `, ${estado.toLowerCase()}`}</span>
                </button>
              ) : <span key={f} className={`${clase} nada`} style={{ gridColumn: col }}>{numero}</span>;
            })}
          </div>
          <p className="ayuda-calendario">Arriba, los turnos fijos libres de cada día de la semana. En cada fecha, los lugares libres de ese día. Tocá lo que quieras ver.</p>
        </div>
        {typeof elegido === "number" ? (
          <section aria-labelledby="t-elegido">
            <h2 id="t-elegido">Turnos fijos libres de {losDias(elegido)}</h2>
            {conLugar.length === 0 ? <p>No queda ninguno. Para liberar una cama o sumar otra, andá a Horarios.</p> : (
              <ul className="turnos-fijos">
                {conLugar.map((h) => {
                  const suyas = quedan(h);
                  const enteras = suyas.filter((q) => q === 0).length;
                  const medias = ([1, 2] as const).filter((s) => suyas.includes(s));
                  return (
                    <li key={h.id}>
                      <details>
                        <summary>
                          <span className="quien"><strong>{h.hora}</strong><small>Con {h.profe}</small></span>
                          <span className="camas-libres">
                            {enteras > 0 && <strong className="hay">{enteras === 1 ? "1 cama libre" : `${enteras} camas libres`}</strong>}
                            {medias.map((s) => <small key={s} className="hay">{suyas.filter((q) => q === s).length} libre {SEMANAS[s]}</small>)}
                          </span>
                        </summary>
                        <DarFijo key={suyas.join()} h={h} alumnas={alumnas} />
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : (
          <section aria-labelledby="t-elegido">
            <h2 id="t-elegido">{diaSemana(elegido)} {diaYMes(elegido)}</h2>
            <div className="turnos">
              {delDia.map((c) => (
                <VerClase key={c.id} clase={c} duena profes={profes} className={`turno ${c.cancelada ? "cancelada" : c.termino ? "termino" : ""}`}>
                  <span className="turno-datos"><strong>{c.hora}</strong> {c.profe}</span>
                  <span className={libres(c) ? "hay" : "estado"}>{c.cancelada ? `Cancelada: ${c.cancelada}` : comoEsta(c)}</span>
                </VerClase>
              ))}
            </div>
          </section>
        )}
      </div>
    </Avisos>
  );
}
