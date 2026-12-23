"use client";
import { startTransition, useState, ViewTransition } from "react";
import { comoEsta, diaSemana, fecha, libres, textoLibres, type Clase, type Profe } from "@/lib/formato";
import { VerClase } from "./VerClase";

export function Semana({ dias, hoy, clases, duena, profes }: { dias: string[]; hoy: string; clases: Clase[]; duena: boolean; profes?: Profe[] }) {
  const [elegido, setElegido] = useState(dias.includes(hoy) ? hoy : dias[0]);
  const horas = [...new Set(clases.map((c) => c.hora))].sort();
  return (
    <>
      <div className="dias" role="group" aria-label="Elegir día">
        {dias.map((d) => {
          const suyas = clases.filter((c) => c.fecha === d);
          const n = suyas.reduce((s, c) => s + libres(c), 0);
          return (
            <button key={d} type="button" aria-pressed={d === elegido} onClick={() => startTransition(() => setElegido(d))}>
              <span>{diaSemana(d).slice(0, 3)}</span>
              <strong>{fecha(d, { day: "numeric" })}</strong>
              <small>{!suyas.length ? "Sin clases" : suyas.every((c) => c.cancelada) ? "Cerrado" : suyas.every((c) => c.cancelada || c.termino) ? "Terminó" : suyas.every((c) => c.cancelada || c.empezo) ? "En curso" : n ? textoLibres(n) : "Sin lugar"}</small>
            </button>
          );
        })}
      </div>
      <ViewTransition>
        <div className="semana" style={{ "--dias": dias.length } as React.CSSProperties}>
          {horas.map((h, i) => (
            <span key={h} className="hora" style={{ gridRow: i + 2 }} aria-hidden="true">
              {h}
            </span>
          ))}
          {dias.map((d, i) => {
            const suyas = clases.filter((c) => c.fecha === d);
            return (
              <section key={d} className={d === elegido ? "dia elegido" : "dia"} aria-labelledby={`dia-${d}`}>
                {i > 0 && <span className="columna" aria-hidden="true" style={{ "--col": i + 2, gridRow: `1 / ${horas.length + 2}` } as React.CSSProperties} />}
                <h2
                  id={`dia-${d}`}
                  className={d === hoy ? "es-hoy" : undefined}
                  style={{ "--col": i + 2 } as React.CSSProperties}
                >
                  {diaSemana(d)} {fecha(d, { day: "numeric" })}
                  {d === hoy && <span className="oculto">, hoy</span>}
                </h2>
                {suyas.length === 0 && <p className="sin-clases">No hay clases este día.</p>}
                {suyas.map((c) => {
                  const n = libres(c);
                  return (
                    <div
                      key={c.id}
                      className="celda"
                      style={{ "--col": i + 2, "--fila": horas.indexOf(c.hora) + 2 } as React.CSSProperties}
                    >
                      <VerClase
                        clase={c}
                        duena={duena}
                        profes={profes}
                        className={`turno ${c.cancelada ? "cancelada" : c.termino ? "termino" : ""}`}
                      >
                        <span className="turno-datos">
                          <strong>{c.hora}</strong> {c.profe}
                        </span>
                        <span className={n ? "hay" : "estado"}>
                          {c.cancelada ? `Cancelada: ${c.cancelada}` : comoEsta(c)}
                        </span>
                        {!c.cancelada && !c.termino && (
                          <span className="mini" aria-hidden="true">
                            {c.camas.map((k, j) => (
                              <i
                                key={j}
                                className={k.estado}
                                data-nombre={k.estado === "libre" ? "Libre" : k.estado === "recupera" ? `${k.nombre} recupera` : k.nombre}
                              />
                            ))}
                          </span>
                        )}
                      </VerClase>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      </ViewTransition>
      <ul className="referencias mini" aria-label="Referencias">
        <li><i className="libre" /> Libre</li>
        <li><i className="fija" /> Ocupada</li>
        {/* La profe no ve quién recupera. */}
        {duena && <li><i className="recupera" /> Recupera</li>}
      </ul>
    </>
  );
}
