import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { luzDe } from "@/componentes/Camas";
import { Accion } from "@/componentes/Accion";
import { DetalleClase } from "@/componentes/DetalleClase";
import { Pestanas } from "@/componentes/Pestanas";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { Reservar } from "@/componentes/Reservar";
import { avisarFalta, pedirBaja, volverAVenir } from "@/lib/acciones-alumna";
import { leerEstudio, leerMarca, leerPanel, leerProgreso } from "@/lib/alumna";
import { DIAS, diaSemana, diaYMes, enSueltas, escribirle, fecha, LIBRE, porPagar, SEMANAS } from "@/lib/formato";

export const metadata: Metadata = { title: "Inicio", robots: { index: false } };

/** El día como en un almanaque. Para el lector de pantalla, la fecha entera. */
const Dia = ({ fecha: f }: { fecha: string }) => (
  <span className="dia-hoja">
    <span aria-hidden="true">{diaSemana(f).slice(0, 3)}<b>{Number(f.slice(8))}</b></span>
    <span className="oculto">{diaSemana(f)} {diaYMes(f)}, </span>
  </span>
);

export default async function MisClases() {
  const progreso = await leerProgreso();
  const p = progreso && (await leerPanel());
  if (!p) return <NoEsAlumna />;
  const [marca, estudio] = await Promise.all([leerMarca(), leerEstudio()]);
  const cuando = (c: { fecha: string; hora: string }) => `${diaSemana(c.fecha)} ${diaYMes(c.fecha)}, ${c.hora}`;
  const liberadas = p.opciones.filter((o) => o.alerta && o.libre);
  const horas = p.horas === 1 ? "1 hora" : `${p.horas} horas`;
  const whatsapp = marca?.whatsapp;
  const n = p.recuperar.length;
  const s = p.sueltas.length;
  const libre = p.plan?.clases === LIBRE;
  const proxima = p.clases.find((c) => !c.cancelada && !c.falta);
  const dias = proxima && (Date.parse(proxima.fecha) - Date.parse(progreso.hoy)) / 86_400_000;
  const { anotadas, total } = progreso.mes;
  const sinReservar = p.plan ? Math.max(0, total - anotadas) : 0;
  const nombres = { hecha: "Ya fuiste", anotada: "Por venir", falta: p.plan ? "Usada sin ir" : "Faltaste o no vas", cancelada: "La canceló tu estudio" };
  const esteMes = (f: string) => f.slice(0, 7) === progreso.hoy.slice(0, 7);
  // Congelada o en pausa no hay opciones: no se le promete lo que no puede hacer.
  const puedeEsteMes = p.opciones.some((o) => o.libre && esteMes(o.fecha));
  // Una por día, para que haya de dónde elegir. Las que se liberaron ya están arriba.
  const sugeridas = [...Map.groupBy(p.opciones.filter((o) => o.libre && !o.alerta), (o) => o.fecha).values()].slice(0, 3).map((g) => g[0]);
  /** Si no hay un pago pendiente que frene lo que reserva para ese día. */
  const pago = (f: string) => !p.impago?.vencida && !(p.plan && (esteMes(f) ? p.impago?.este : p.impago?.proximo));
  /** Si al devolver la clase de ese día le queda lugar en su plan. */
  const puedeOtra = (f: string) => pago(f) && !p.frenada && !!p.plan && (esteMes(f) ? p.plan.usadas : p.plan.proximo) <= p.plan.clases;
  // Con el lugar fijo no reserva: la cuota solo importa si tiene clases para usar.
  const falta = p.frenada || !(p.plan || p.recuperar.length || p.impago?.sueltas) ? [] : porPagar(p, progreso.hoy);
  const canceladas = p.clases.filter((c) => c.cancelada || c.falta);
  const agendadas = p.clases.filter((c) => c !== proxima && !c.cancelada && !c.falta);
  const deQue = (c: (typeof p.clases)[number]) => (c.delPlan ? ". De tu plan del mes" : !c.recupera ? "" : c.suelta ? ". Clase suelta" : ". Recuperás una clase");
  const noPuedoIr = (c: (typeof p.clases)[number]) => (
    // Con la clave, la confirmación abierta no queda para la clase que sigue.
    <Accion
      key={c.lugar}
      accion={avisarFalta}
      ocultos={{ lugar: c.lugar, ...(c.delPlan ? { plan: p.plan ? "si" : "antes" } : c.suelta && { suelta: "si" }) }}
      boton={<>No puedo ir<span className="oculto"> el {cuando(c)}</span></>}
      confirmar="Sí, avisar que no voy"
    >
      <p>
        {c.delPlan
          ? c.aTiempo
            ? !p.plan
              ? "La reservaste con tu plan anterior. Avisanos igual y hablá con tu estudio por esta clase."
              : `Estás a tiempo: la clase vuelve a tu plan${puedeOtra(c.fecha) ? " y podés reservar otra del mismo mes" : ""}.`
            : `${p.horas === 1 ? "Falta" : "Faltan"} menos de ${horas}, así que cuenta como usada. Igual avisá: otra puede usar tu lugar.`
          : c.aTiempo
          ? `Estás a tiempo: ${p.frenada ? "la clase te queda para recuperar, pero tus reservas están congeladas. Para usarla, hablá con tu estudio." : c.suelta ? "la clase vuelve a tus clases sueltas." : "vas a poder recuperar esta clase otro día."} Tu lugar queda libre para otra.`
          : `${p.horas === 1 ? "Falta" : "Faltan"} menos de ${horas}: perdés esta clase y se cobra igual. Avisá de todos modos, así otra puede usar tu lugar.`}
      </p>
      {(!c.delPlan || p.plan) && (!(c.recupera || c.delPlan) || (c.delPlan ? pago(c.fecha) : !p.impago?.vencida)) && <p>Si al final podés, tocá «Al final voy» mientras tu lugar siga libre.</p>}
    </Accion>
  );
  /** En `nombrado`, el mes que ya se tituló más arriba: no se repite. */
  const porMes = (clases: typeof p.clases, nombrado?: string) => [...Map.groupBy(clases, (c) => c.fecha.slice(0, 7))].map(([mes, suyas]) => (
    <Fragment key={mes}>
      {mes !== nombrado && <h3 className="mes">{fecha(`${mes}-01`, { month: "long" })}</h3>}
      <ul className="mis-clases">
        {suyas.map((c) => (
          <li key={c.lugar}>
            <Dia fecha={c.fecha} />
            <span className="quien">
              <strong className={c.cancelada || c.falta ? "anulado" : undefined}>{c.hora}</strong>
              <small>Con {c.profe}{deQue(c)}</small>
            </span>
            {c.cancelada || c.falta ? (
              <span className="estado">
                {c.cancelada ? "La canceló tu estudio" : c.cubierta ? "Otra tiene tu lugar" : "Avisaste que no vas"}
                <small>
                  {c.cubierta && !c.cancelada && c.puedeVolver ? "Te dimos una clase para recuperar."
                    : c.cubierta && !c.cancelada ? "Ese día tu lugar ya estaba ocupado. Te dimos una clase para recuperar."
                    : c.pierde ? "El estudio cierra ese día y no se recupera."
                    : c.sinPerder === false && !c.cancelada ? "Fue tarde: la clase se pierde."
                    : c.delPlan && c.falta && !p.plan ? "Era de tu plan anterior: hablalo con tu estudio." : "No la perdés."}
                  {c.falta && !c.cancelada && (c.puedeVolver ? (c.cubierta ? " Ahora tu lugar se liberó." : " Tu lugar sigue libre.") : !c.cubierta && ` ${c.motivo ?? "Si fue un error, escribile a tu estudio."}`)}
                </small>
                {c.puedeVolver && <Accion accion={volverAVenir} ocultos={{ lugar: c.lugar }} boton={<>Al final voy<span className="oculto"> el {cuando(c)}</span></>} />}
              </span>
            ) : (
              noPuedoIr(c)
            )}
          </li>
        ))}
      </ul>
    </Fragment>
  ));
  return (
    <PantallaAlumna p={progreso} titulo={`Hola, ${p.nombre.split(" ")[0]}`}>
        {liberadas.map((o) => (
          <section key={o.clase} className="liberada" aria-label="Se liberó un lugar">
            <p>
              <strong>Se liberó un lugar</strong>
              {cuando(o)}, con {o.profe}
            </p>
            <Reservar o={o} />
          </section>
        ))}
        {proxima && (
          <section className="mi-proxima" aria-label="Tu próxima clase">
            <div className="cuando">
              {/* Su cama, con la luz de esa hora. El carro avanza a medida que se acerca el día. */}
              <span className="mi-cama" style={{ "--cerca": 1 - Math.min(dias!, 7) / 7, ...luzDe(proxima.hora) } as React.CSSProperties} aria-hidden="true"><i className="reformer" /></span>
              <p>Te esperamos {dias === 0 ? "hoy" : dias === 1 ? "mañana" : `el ${diaSemana(proxima.fecha).toLowerCase()} ${diaYMes(proxima.fecha)}`}</p>
              <strong>{proxima.hora}</strong>
              <p>Con {proxima.profe}{dias! > 1 && `, en ${dias} días`}{deQue(proxima)}</p>
            </div>
            <div className="botones de-la-proxima">
              <DetalleClase
                id="t-proxima" className="boton" fecha={proxima.fecha} hora={proxima.hora} profe={estudio?.profes.find((x) => x.nombre === proxima.profe)}
                horas={p.horas} queLlevar={estudio?.queLlevar ?? null} direccion={marca?.direccion}
              >
                Ver la clase
              </DetalleClase>
              {noPuedoIr(proxima)}
              <a className="boton suave" href={`/mi/calendario/${proxima.lugar}`}>Agregar al calendario</a>
            </div>
          </section>
        )}
        {total > 0 && (
          <section className="seccion" aria-labelledby="t-mes">
            <div className="titulo-mes">
              <h2 id="t-mes">Tu {fecha(progreso.hoy, { month: "long" })}</h2>
              <strong>
                <span className="oculto">Estás anotada en {anotadas} de {total}</span>
                <span aria-hidden="true">Anotada en {anotadas}/{total}</span>
              </strong>
            </div>
            <ol className="dias-mes">
              {progreso.dias.map((d, i) => (
                <li key={i} className={d.estado}>
                  <i aria-hidden="true" />
                  {/* Una de este mes que recupera en el que viene lleva también el mes. */}
                  <span aria-hidden="true">{Number(d.fecha.slice(8))}{!esteMes(d.fecha) && `/${Number(d.fecha.slice(5, 7))}`}</span>
                  <span className="oculto">{diaYMes(d.fecha)}: {nombres[d.estado].toLowerCase()}</span>
                </li>
              ))}
              {Array.from({ length: sinReservar }, (_, i) => <li key={`sin-${i}`} aria-hidden="true"><i /></li>)}
            </ol>
            {/* Qué es cada cuadrado. Solo los que están. */}
            <ul className="colores">
              {([
                ...(["hecha", "anotada", "falta", "cancelada"] as const).map((e) => [e, nombres[e], progreso.dias.filter((d) => d.estado === e).length] as const),
                ["", "Sin reservar", sinReservar] as const,
              ]).filter(([, , n]) => n > 0).map(([estado, nombre, n]) => (
                <li key={nombre} className={estado || undefined}>
                  <i aria-hidden="true" />
                  {nombre}: {n}
                </li>
              ))}
            </ul>
            {p.plan && !libre && !p.impago?.este && !p.impago?.vencida && (total <= anotadas || puedeEsteMes) && (
              <p>{total <= anotadas ? "Ya reservaste todas." : `Podés reservar ${total - anotadas} más.`}</p>
            )}
          </section>
        )}
        {p.pausa && (
          <p className="que-pasa">
            {p.pausa.desde > progreso.hoy ? "Vas a estar" : "Estás"} en pausa desde el {diaYMes(p.pausa.desde)}. Volvés el {diaYMes(p.pausa.vuelve)}.
          </p>
        )}
        {p.baja && (
          <section className="que-pasa" aria-label="Pediste la baja">
            <p>Pediste dejar el estudio el {diaYMes(p.baja)}. Hasta que te lo confirmen, tu lugar y tu cuota siguen igual.</p>
            <Accion accion={pedirBaja} ocultos={{ pedir: "no" }} boton="Al final me quedo" />
          </section>
        )}
        {p.frenada && (
          <p className="que-pasa">Tu estudio congeló tus reservas. Escribiles para resolverlo. Las clases que ya tenés siguen igual.</p>
        )}
        {(falta.length > 0 || p.debeVencida) && (
          <div className="que-pasa">
            {falta.length > 0 ? falta.map((t) => <p key={t}>{t}</p>) : <p>Tenés una cuota vencida.</p>}
            {progreso.vePlan && <Link className="enlace" href="/mi/plan">Ver cuánto debo y cómo pagar</Link>}
          </div>
        )}
        {n + s > 0 && !p.frenada && !p.impago?.vencida && (
          <section className="seccion" aria-labelledby="t-usar">
            <h2 id="t-usar">{n > 0 ? `Tenés ${n === 1 ? "1 clase" : `${n} clases`} para recuperar` : `Te ${s === 1 ? "queda" : "quedan"} ${enSueltas(s)}`}</h2>
            <p>
              {(n || s) === 1 ? "Tenés hasta" : "La primera vence"} el {diaYMes((n ? p.recuperar : p.sueltas)[0])}.{sugeridas.length > 0 && " Hay lugar en:"}
            </p>
            {sugeridas.length > 0 && (
              <ul className="mis-clases sugeridas">
                {sugeridas.map((o) => (
                  <li key={o.clase}>
                    <Dia fecha={o.fecha} />
                    <span className="quien">
                      <strong>{o.hora}</strong>
                      <small>{o.fecha === progreso.hoy && "Hoy, "}{o.fecha === progreso.hoy ? "con" : "Con"} {o.profe}</small>
                    </span>
                    <Reservar o={o} />
                  </li>
                ))}
              </ul>
            )}
            <Link className="boton suave" href="/mi/reservar">Ver todos los horarios</Link>
          </section>
        )}
        <section className="seccion" aria-labelledby="t-clases">
          <h2 id="t-clases">Tus próximas clases</h2>
          {p.fijos.length > 0 && (
            <div className="tu-fijo">
              <p><strong>{p.fijos.length === 1 ? "Tu turno fijo" : "Tus turnos fijos"}:</strong> {p.fijos.map((f) => `${DIAS[f.dia - 1].toLowerCase()} ${f.hora}, con ${f.profe}${f.semanas ? ` (${SEMANAS[f.semanas]})` : ""}`).join("; ")}.</p>
              {whatsapp && (
                <a className="enlace" target="_blank" rel="noopener noreferrer" href={escribirle(whatsapp, `Soy ${p.nombre.replace(/\.$/, "")}. Quiero cambiar mi turno fijo (${p.fijos.map((f) => `${DIAS[f.dia - 1].toLowerCase()} ${f.hora}`).join(", ")}). ¿Qué otros horarios tenés?`)}>
                  Pedir otro horario
                </a>
              )}
            </div>
          )}
          <Pestanas
            cuantas={canceladas.length}
            agendadas={
              <>
                {agendadas.length === 0 && <p>{proxima ? "No tenés otras clases" : "No tenés clases"} en las próximas cuatro semanas.</p>}
                {(proxima || agendadas.length > 0) && !libre && (
                  <p>{p.horas ? `Si no podés ir, avisá al menos ${horas} antes. Con menos, perdés la clase y se cobra igual.` : "Si no podés ir, avisá antes de que empiece: después, perdés la clase y se cobra igual."}</p>
                )}
                {porMes(agendadas.slice(0, 3))}
                {agendadas.length > 3 && (
                  <details className="plegable">
                    <summary>{agendadas.length === 4 ? "Ver 1 clase más" : `Ver ${agendadas.length - 3} clases más`}</summary>
                    {porMes(agendadas.slice(3), agendadas[2].fecha.slice(0, 7))}
                  </details>
                )}
              </>
            }
            canceladas={porMes(canceladas)}
          />
        </section>
        {!!estudio?.novedades.length && (
          <section className="seccion" aria-labelledby="t-novedades">
            <h2 id="t-novedades">Novedades de tu estudio</h2>
            <div className="tarjeta novedades">
              {estudio.novedades.map((n) => <p key={n} className="con-saltos">{n}</p>)}
            </div>
          </section>
        )}
    </PantallaAlumna>
  );
}
