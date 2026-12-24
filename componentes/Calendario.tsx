"use client";
import { useEffect, useState } from "react";
import { buscarMes, ponerFija } from "@/lib/acciones";
import { arranque, camaPara, comoEsta, DIAS, diaSemana, diaYMes, fecha, libresPorTipo, losDias, luzDeHora, MOMENTOS, quedaLibre, SEMANAS, type Alumna, type Clase, type Horario, type Profe } from "@/lib/formato";
import { useAncha } from "./ancha";
import { Accion } from "./Accion";
import { Avisos } from "./Avisos";
import { Copiar } from "./Copiar";
import { ComoArranca, CuandoViene } from "./Horarios";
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
  const [quien, setQuien] = useState("");
  return (
    <Accion accion={ponerFija} ocultos={{ horario: h.id, cama: String(camaPara(h, semanas)), ...(alumna && { alumna: alumna.id }) }} boton="Dar turno fijo" onHecho={onHecho}>
      {!alumna && (
        <label>
          Alumna
          <select name="alumna" required value={quien} onChange={(e) => setQuien(e.target.value)}>
            <option value="" disabled>Elegí una alumna</option>
            {alumnas.filter((a) => !a.horarios.some((x) => x.id === h.id)).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </label>
      )}
      <CuandoViene hay={hay} value={semanas} onChange={(e) => pedir(e.target.value)} />
      <ComoArranca h={h} semanas={semanas} alumna={alumna ?? alumnas.find((a) => a.id === quien)} />
    </Accion>
  );
}

/** Los horarios de un día de la semana con cama para dar. Con `alumna`, son para ella. */
function TurnosFijos({ dia, horarios, alumnas = [], alumna, onHecho }: { dia: number; horarios: Horario[]; alumnas?: Alumna[] } & Pick<React.ComponentProps<typeof DarFijo>, "alumna" | "onHecho">) {
  const conLugar = horarios.filter((h) => h.dia === dia && quedan(h).length > 0);
  return (
    <section aria-labelledby={`fijos-${dia}`}>
      <h2 id={`fijos-${dia}`}>Turnos fijos libres de {enPlural(dia)}</h2>
      {conLugar.length === 0 ? <p>No queda ninguno. Para liberar una cama o sumar otra, andá a Horarios.</p> : (
        <ul className="turnos-fijos">
          {conLugar.map((h) => {
            const suyas = quedan(h);
            const enteras = suyas.filter((q) => q === 0).length;
            const medias = ([1, 2] as const).filter((s) => suyas.includes(s));
            const { arranca } = arranque(h, enteras ? null : medias[0], alumna);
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

/** Todos los turnos fijos libres en la semana, para ofrecerle a alguien. Se toca uno y se ve desde cuándo puede arrancar. */
export function ParaOfrecer({ horarios, alumnas }: { horarios: Horario[]; alumnas: Alumna[] }) {
  const ancha = useAncha();
  const libres = horarios.filter((h) => quedan(h).length > 0);
  const [pedido, pedir] = useState("");
  const [elegido, elegir] = useState("");
  const momentos = (Object.keys(MOMENTOS) as (keyof typeof MOMENTOS)[]).filter((m) => libres.some((h) => luzDeHora(h.hora) === m));
  const momento = momentos.find((m) => m === pedido);
  const visibles = libres.filter((h) => !momento || luzDeHora(h.hora) === momento);
  const h = visibles.find((x) => x.id === elegido) ?? visibles[0];
  if (!h) return null;
  const horas = [...new Set(visibles.map((x) => x.hora))].sort();
  const dias = DIAS.slice(0, horarios.some((x) => x.dia === 7) ? 7 : 6);
  const cuantas = (x: Horario) => {
    const suyas = quedan(x);
    const enteras = suyas.filter((q) => q === 0).length;
    const medias = ([1, 2] as const).filter((s) => suyas.includes(s));
    const texto = [enteras && (enteras === 1 ? "1 cama libre" : `${enteras} camas libres`), ...medias.map((s) => `${suyas.filter((q) => q === s).length} libre ${SEMANAS[s]}`)].filter(Boolean).join(", ");
    return { enteras, medias, texto, n: enteras || suyas.length };
  };
  const { enteras, medias, texto } = cuantas(h);
  const { arranca } = arranque(h, enteras ? null : medias[0]);
  const formulario = <DarFijo key={`${h.id}-${quedan(h).join()}`} h={h} alumnas={alumnas} />;
  return (
    <Avisos>
      <div className="semana-libre">
        <div>
          {momentos.length > 1 && (
            <div className="pestanas" role="group" aria-label="A qué hora">
              <button type="button" aria-pressed={!momento} onClick={() => pedir("")}>Todo</button>
              {momentos.map((m) => <button key={m} type="button" aria-pressed={m === momento} onClick={() => pedir(m)}>{MOMENTOS[m]}</button>)}
            </div>
          )}
          <div className="lugares-fijos" style={{ "--dias": dias.length } as React.CSSProperties}>
            {dias.map((d, i) => <span key={d} className="dia" style={{ gridColumn: i + 2 }} aria-hidden="true">{d.slice(0, 3)}</span>)}
            {horas.map((hora, i) => <span key={hora} className={`hora ${luzDeHora(hora)}`} style={{ gridRow: i + 2 }} aria-hidden="true">{hora}</span>)}
            {horas.flatMap((hora, i) => dias.map((d, j) => {
              const x = visibles.find((y) => y.hora === hora && y.dia === j + 1);
              const donde = { gridRow: i + 2, gridColumn: j + 2 };
              if (!x) return <span key={`${d}${hora}`} style={donde} aria-hidden="true" />;
              const suyo = cuantas(x);
              return (
                <button key={x.id} type="button" style={donde} className={suyo.enteras ? undefined : "media"} aria-pressed={x === h} onClick={() => elegir(x.id)}>
                  <span aria-hidden="true">{suyo.n}</span>
                  <span className="oculto">{d} {hora}, {suyo.texto}</span>
                </button>
              );
            }))}
          </div>
          {visibles.some((x) => !cuantas(x).enteras) && <p className="nota">Con el borde cortado, la cama está libre solo dos semanas por mes.</p>}
        </div>
        <section className="turno-elegido" aria-labelledby="t-turno">
          <h2 id="t-turno">{DIAS[h.dia - 1]} {h.hora}</h2>
          <p role="status">Con {h.profe}. {texto[0].toUpperCase() + texto.slice(1)}.{arranca && <> Puede arrancar <strong>{losDias([arranca])}</strong>.</>}</p>
          {ancha ? formulario : (
            <details key={`dar-${h.id}`} className="plegable">
              <summary className="boton">Dar este turno</summary>
              {formulario}
            </details>
          )}
          <Copiar key={`copiar-${h.id}`} texto={`Tengo un turno fijo ${enPlural(h.dia)} a las ${h.hora}, con ${h.profe}${enteras ? "" : ` (${medias.map((s) => SEMANAS[s]).join(" o ")} del mes)`}.${arranca ? ` Podés arrancar ${losDias([arranca])}.` : ""} ¿Te sirve?`}>Copiar mensaje</Copiar>
        </section>
      </div>
    </Avisos>
  );
}
