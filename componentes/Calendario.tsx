"use client";
import { useEffect, useState } from "react";
import { buscarMes, ponerFija } from "@/lib/acciones";
import { arranque, camaPara, comoEsta, DIAS, diaSemana, diaYMes, fecha, libresPorTipo, losDias, quedaLibre, SEMANAS, type Alumna, type Clase, type Horario, type Profe, type Semanas } from "@/lib/formato";
import { Accion } from "./Accion";
import { Avisos } from "./Avisos";
import { CuandoViene } from "./Horarios";
import { VerClase } from "./VerClase";

const enFijos = (n: number) => (n === 1 ? "1 fijo" : `${n} fijos`);
const enSueltos = (n: number) => (n === 1 ? "1 suelto" : `${n} sueltos`);
/** "lunes" ya es plural; "sábado" no. */
const enPlural = (dia: number) => `los ${DIAS[dia - 1].toLowerCase()}${dia > 5 ? "s" : ""}`;
const columna = (f: string) => ((new Date(f).getUTCDay() + 6) % 7) + 1;
const quedan = (h: Horario) => h.camas.map(quedaLibre).filter((q) => q !== null);
const fijosDel = (horarios: Horario[], dia: number) => horarios.filter((h) => h.dia === dia).reduce((s, h) => s + quedan(h).length, 0);
/** El primer día con turnos fijos libres, empezando por hoy. */
const primerDia = (horarios: Horario[], hoy: string) => {
  const orden = DIAS.map((_, i) => ((columna(hoy) - 1 + i) % 7) + 1);
  return orden.find((d) => fijosDel(horarios, d)) ?? orden.find((d) => horarios.some((h) => h.dia === d)) ?? 1;
};

type DelMes = { hoy: string; mes: string; clases: Clase[] };

/** Arriba de cada columna, los turnos fijos libres de ese día de la semana. En cada fecha, los fijos y los sueltos. */
function Mes({ hoy, mes, clases, horarios, elegido, elegir }: DelMes & { horarios: Horario[]; elegido: number | string; elegir: (que: number | string) => void }) {
  const total = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
  const fechas = Array.from({ length: total }, (_, i) => `${mes.slice(0, 8)}${String(i + 1).padStart(2, "0")}`);
  const conDomingo = horarios.some((h) => h.dia === 7) || clases.some((c) => columna(c.fecha) === 7);
  const dias = DIAS.map((_, i) => i + 1).slice(0, conDomingo ? 7 : 6);
  return (
    <>
      <div className="calendario" style={{ "--dias": dias.length } as React.CSSProperties}>
        {dias.map((d) => {
          const n = fijosDel(horarios, d);
          return horarios.some((h) => h.dia === d) ? (
            <button key={d} type="button" className="cabeza" aria-pressed={elegido === d} onClick={() => elegir(d)}>
              <span aria-hidden="true">{DIAS[d - 1].slice(0, 3)}</span>
              <small aria-hidden="true" className={n ? "hay" : undefined}>{n ? enFijos(n) : "Lleno"}</small>
              <span className="oculto">{DIAS[d - 1]}, {n ? `${enFijos(n)} ${n === 1 ? "libre" : "libres"}` : "sin turnos fijos libres"}</span>
            </button>
          ) : <span key={d} className="cabeza">{DIAS[d - 1].slice(0, 3)}</span>;
        })}
        {fechas.filter((f) => columna(f) <= dias.length).map((f) => {
          const suyas = clases.filter((c) => c.fecha === f);
          const { fijos, sueltos } = libresPorTipo(suyas);
          const col = columna(f);
          const estado = suyas.every((c) => c.cancelada) ? "Cerrado" : suyas.every((c) => c.cancelada || c.empezo) ? "" : "Lleno";
          const clase = `fecha${f === hoy ? " es-hoy" : ""}${f < hoy ? " pasada" : ""}${col === elegido && f >= hoy ? " de-columna" : ""}`;
          const numero = Number(f.slice(8));
          return suyas.length ? (
            <button key={f} type="button" className={clase} style={{ gridColumn: col }} aria-pressed={elegido === f} onClick={() => elegir(f)}>
              <strong aria-hidden="true">{numero}</strong>
              <span className="tipos" aria-hidden="true">
                {fijos > 0 && <small className="hay">{fijos}<span className="largo"> {fijos === 1 ? "fijo" : "fijos"}</span></small>}
                {sueltos > 0 && <small className="hay suelto">{sueltos}<span className="largo"> {sueltos === 1 ? "suelto" : "sueltos"}</span></small>}
                {fijos + sueltos === 0 && f >= hoy && estado && <small>{estado}</small>}
              </span>
              <span className="oculto">
                {diaSemana(f)} {diaYMes(f)}{f === hoy && ", hoy"}
                {fijos + sueltos > 0 ? `, libres: ${[fijos && enFijos(fijos), sueltos && enSueltos(sueltos)].filter(Boolean).join(" y ")}` : f >= hoy && estado && `, ${estado.toLowerCase()}`}
              </span>
            </button>
          ) : <span key={f} className={`${clase} nada`} style={{ gridColumn: col }}>{numero}</span>;
        })}
      </div>
      <ul className="ayuda-calendario">
        <li><small className="hay">Fijo</small> No tiene alumna fija: se la podés dar a una para todas las semanas.</li>
        <li><small className="hay suelto">Suelto</small> Libre solo ese día, por ejemplo porque su alumna fija no va. Sirve para recuperar o para una clase suelta.</li>
      </ul>
    </>
  );
}

function DarFijo({ h, alumnas, alumna, onHecho }: { h: Horario; alumnas: Alumna[]; alumna?: Alumna; onHecho?: React.ComponentProps<typeof Accion>["onHecho"] }) {
  const hay = ["", "1", "2"].filter((s) => camaPara(h, s));
  const [pedidas, pedir] = useState(hay[0]);
  const semanas = hay.includes(pedidas) ? pedidas : hay[0];
  const { arranca, llenas } = arranque(h, (Number(semanas) || null) as Semanas | null);
  return (
    <Accion accion={ponerFija} ocultos={{ horario: h.id, cama: String(camaPara(h, semanas)), ...(alumna && { alumna: alumna.id }) }} boton="Dar turno fijo" onHecho={onHecho}>
      {!alumna && (
        <label>
          Alumna
          <select name="alumna" required defaultValue="">
            <option value="" disabled>Elegí una alumna</option>
            {alumnas.filter((a) => !a.horarios.some((x) => x.id === h.id)).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </label>
      )}
      <CuandoViene hay={hay} value={semanas} onChange={(e) => pedir(e.target.value)} />
      {arranca && <p>Arranca {losDias([arranca])}.</p>}
      {llenas.length > 0 && (
        <p>Sin lugar {losDias(llenas)}: la clase ya está completa. Le va a quedar {llenas.length === 1 ? "una clase" : `${llenas.length} clases`} para acomodarla en otro horario.</p>
      )}
    </Accion>
  );
}

/** Los horarios de un día de la semana con cama para dar. Con `alumna`, son para ella. */
function TurnosFijos({ dia, titulo, horarios, alumnas = [], alumna, onHecho }: { dia: number; titulo?: string; horarios: Horario[]; alumnas?: Alumna[] } & Pick<React.ComponentProps<typeof DarFijo>, "alumna" | "onHecho">) {
  const conLugar = horarios.filter((h) => h.dia === dia && quedan(h).length > 0);
  return (
    <section aria-labelledby={`fijos-${dia}`}>
      <h2 id={`fijos-${dia}`}>{titulo ?? `Turnos fijos libres de ${enPlural(dia)}`}</h2>
      {conLugar.length === 0 ? <p>No queda ninguno. Para liberar una cama o sumar otra, andá a Horarios.</p> : (
        <ul className="turnos-fijos">
          {conLugar.map((h) => {
            const suyas = quedan(h);
            const enteras = suyas.filter((q) => q === 0).length;
            const medias = ([1, 2] as const).filter((s) => suyas.includes(s));
            const { arranca } = arranque(h, enteras ? null : medias[0]);
            const quien = <span className="quien"><strong>{h.hora}</strong><small>Con {h.profe}{arranca && `. Puede arrancar ${losDias([arranca])}`}</small></span>;
            return (
              <li key={h.id}>
                {alumna?.horarios.some((x) => x.id === h.id) ? <p className="ya-viene">{quien}<span className="estado">Ya viene a esta hora</span></p> : (
                  <details>
                    <summary>
                      {quien}
                      <span className="camas-libres">
                        {enteras > 0 && <strong className="hay">{enteras === 1 ? "1 cama libre" : `${enteras} camas libres`}</strong>}
                        {medias.map((s) => <small key={s} className="hay">{suyas.filter((q) => q === s).length} libre {SEMANAS[s]}</small>)}
                      </span>
                    </summary>
                    <DarFijo key={suyas.join()} h={h} alumnas={alumnas} alumna={alumna} onHecho={onHecho} />
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function Calendario({ alumnas, profes, ...delMes }: DelMes & { horarios: Horario[]; alumnas: Alumna[]; profes: Profe[] }) {
  const { hoy, clases, horarios } = delMes;
  const [elegido, elegir] = useState<number | string>(() => primerDia(horarios, hoy));
  return (
    <Avisos>
      <div className="mes-y-dia">
        <div><Mes {...delMes} elegido={elegido} elegir={elegir} /></div>
        {typeof elegido === "number" ? <TurnosFijos dia={elegido} horarios={horarios} alumnas={alumnas} /> : (
          <section aria-labelledby="t-elegido">
            <h2 id="t-elegido">{diaSemana(elegido)} {diaYMes(elegido)}</h2>
            <div className="turnos">
              {clases.filter((c) => c.fecha === elegido).map((c) => {
                const { fijos, sueltos } = libresPorTipo([c]);
                return (
                  <VerClase key={c.id} clase={c} duena profes={profes} className={`turno ${c.cancelada ? "cancelada" : c.termino ? "termino" : ""}`}>
                    <span className="turno-datos"><strong>{c.hora}</strong> {c.profe}</span>
                    {fijos + sueltos > 0 ? (
                      <span className="tipos">
                        {fijos > 0 && <span className="hay">{enFijos(fijos)}</span>}
                        {sueltos > 0 && <span className="hay suelto">{enSueltos(sueltos)}</span>}
                      </span>
                    ) : <span className="estado">{c.cancelada ? `Cancelada: ${c.cancelada}` : comoEsta(c)}</span>}
                  </VerClase>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </Avisos>
  );
}

/** El mismo calendario adentro de la ficha, para darle un turno fijo a esa alumna. Tocar una fecha elige su día de la semana. */
export function ElegirFijo({ a, horarios, alHacer }: { a: Alumna; horarios: Horario[]; alHacer: () => void }) {
  const [n, setN] = useState(0);
  const [datos, setDatos] = useState<DelMes>();
  const [fallo, setFallo] = useState(false);
  const [dia, setDia] = useState<number>();
  useEffect(() => {
    let vigente = true;
    buscarMes(n).then((d) => vigente && setDatos(d), () => vigente && setFallo(true));
    return () => {
      vigente = false;
    };
  }, [n]);
  if (!horarios.length) return <p>Todavía no hay horarios. Agregá el primero en Horarios.</p>;
  if (fallo) return <p role="alert">No pudimos conectarnos. Cerrá este panel y probá de nuevo.</p>;
  if (!datos) return <p role="status">Armando el calendario</p>;
  const nombre = fecha(datos.mes, { month: "long", year: "numeric" });
  const elegido = dia ?? primerDia(horarios, datos.hoy);
  return (
    <div className="mes-en-ficha">
      <div className="titulo-mes">
        <strong role="status">{nombre[0].toUpperCase() + nombre.slice(1)}</strong>
        <button type="button" className="boton suave" onClick={() => setN(1 - n)}>{n ? "Este mes" : "Mes que viene"}</button>
      </div>
      <Mes {...datos} horarios={horarios} elegido={elegido} elegir={(que) => setDia(typeof que === "number" ? que : columna(que))} />
      <TurnosFijos dia={elegido} horarios={horarios} alumna={a} onHecho={(r) => r.aviso && alHacer()} />
    </div>
  );
}

/** Todos los turnos fijos libres, día por día, para ofrecerle a alguien. */
export function ParaOfrecer({ horarios, alumnas }: { horarios: Horario[]; alumnas: Alumna[] }) {
  return (
    <Avisos>
      <div className="para-ofrecer">
        {DIAS.map((d, i) => fijosDel(horarios, i + 1) > 0 && <TurnosFijos key={d} dia={i + 1} titulo={d} horarios={horarios} alumnas={alumnas} />)}
      </div>
    </Avisos>
  );
}
