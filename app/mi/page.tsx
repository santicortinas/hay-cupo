import type { Metadata } from "next";
import { Accion } from "@/componentes/Accion";
import { AvisosCelular, PonerEnInicio } from "@/componentes/AvisosCelular";
import { LugaresParaRecuperar } from "@/componentes/LugaresParaRecuperar";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { Reservar } from "@/componentes/Reservar";
import { Tema } from "@/componentes/Tema";
import { avisarFalta, pedirBaja } from "@/lib/acciones-alumna";
import { leerMarca, leerPanel, leerProgreso } from "@/lib/alumna";
import { CLAVE_AVISOS } from "@/lib/avisos";
import { diaSemana, diaYMes, enSueltas, fecha, LIBRE } from "@/lib/formato";

export const metadata: Metadata = { title: "Mis clases", robots: { index: false } };

export default async function MisClases() {
  const progreso = await leerProgreso();
  const p = progreso && (await leerPanel());
  if (!p) return <NoEsAlumna />;
  const marca = await leerMarca();
  const cuando = (c: { fecha: string; hora: string }) => `${diaSemana(c.fecha)} ${diaYMes(c.fecha)}, ${c.hora}`;
  const liberadas = p.opciones.filter((o) => o.alerta && o.libre);
  const horas = p.horas === 1 ? "1 hora" : `${p.horas} horas`;
  const n = p.recuperar.length;
  const s = p.sueltas.length;
  const libre = p.plan?.clases === LIBRE;
  const proxima = p.clases.find((c) => !c.cancelada && !c.falta);
  const dias = proxima && (Date.parse(proxima.fecha) - Date.parse(progreso.hoy)) / 86_400_000;
  const { hechas, anotadas, total } = progreso.mes;
  const quedan = anotadas - hechas;
  const esteMes = (f: string) => f.slice(0, 7) === progreso.hoy.slice(0, 7);
  // Congelada o en pausa no hay opciones: no se le promete lo que no puede hacer.
  const puedeEsteMes = p.opciones.some((o) => o.libre && esteMes(o.fecha));
  /** Si al devolver la clase de ese día le queda lugar en su plan. */
  const puedeOtra = (f: string) => !p.frenada && !!p.plan && (esteMes(f) ? p.plan.usadas : p.plan.proximo) <= p.plan.clases;
  return (
    <PantallaAlumna p={progreso} titulo={`Hola, ${p.nombre.split(" ")[0]}`}>
        {(proxima || total > 0) && (
          <section className="tarjeta" aria-label="Tu mes">
            {proxima && (
              <p>
                <small>Tu próxima clase</small>
                <strong className="grande">
                  {dias === 0 ? "Hoy" : dias === 1 ? "Mañana" : `${diaSemana(proxima.fecha)} ${diaYMes(proxima.fecha)}`}, {proxima.hora}
                </strong>
                Con {proxima.profe}
              </p>
            )}
            {total > 0 && (
              <div className="del-mes">
                <p>
                  Tus clases de {fecha(progreso.hoy, { month: "long" })}
                  <strong>
                    <span className="oculto">: estás anotada en {anotadas} de {total}</span>
                    <span aria-hidden="true">{anotadas}/{total}</span>
                  </strong>
                </p>
                <div className="barra" aria-hidden="true">
                  {Array.from({ length: total }, (_, i) => <i key={i} className={i < hechas ? "hecha" : i < anotadas ? "anotada" : undefined} />)}
                </div>
                {/* Qué es cada color. Solo los que están en la barra. */}
                <ul className="colores">
                  {([
                    ["hecha", "Ya fuiste", hechas],
                    // En un plan por mes, la que avisó tarde cuenta como usada.
                    ["anotada", p.plan ? "Reservadas o usadas" : "Te quedan", quedan],
                    ["", p.plan ? "Sin reservar" : "Faltaste o no vas", total - anotadas],
                  ] as const).filter(([, , n]) => n > 0).map(([color, nombre, n]) => (
                    <li key={nombre}>
                      <i className={color} aria-hidden="true" />
                      {nombre}: {n}
                    </li>
                  ))}
                </ul>
                {p.plan && !libre && (total <= anotadas || puedeEsteMes) && (
                  <small>{total <= anotadas ? "Ya reservaste todas." : `Podés reservar ${total - anotadas} más.`}</small>
                )}
              </div>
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
        {liberadas.map((o) => (
          <section key={o.clase} className="liberada" aria-label="Se liberó un lugar">
            <p>
              <strong>Se liberó un lugar</strong>
              {cuando(o)}, con {o.profe}
            </p>
            <Reservar o={o} />
          </section>
        ))}
        <section className="seccion" aria-labelledby="t-clases">
          <h2 id="t-clases">Tus próximas clases</h2>
          {p.clases.length === 0 && <p>No tenés clases en las próximas cuatro semanas.</p>}
          {[p.clases.slice(0, 4), p.clases.slice(4)].map((grupo, i) => {
            const lista = (
          <ul className="mis-clases">
            {grupo.map((c) => (
              <li key={c.lugar}>
                <span className="quien">
                  <strong className={c.cancelada || c.falta ? "anulado" : undefined}>{diaSemana(c.fecha)} {diaYMes(c.fecha)}</strong>
                  <small>
                    {c.hora}, con {c.profe}
                    {c.recupera && (c.suelta ? ". Clase suelta" : ". Recuperás una clase")}
                    {c.delPlan && ". De tu plan del mes"}
                  </small>
                </span>
                {c.cancelada ? (
                  <span className="estado">Cancelada</span>
                ) : c.falta ? (
                  <span className="estado">
                    {c.cubierta ? "Otra tiene tu lugar" : "Avisaste que no vas"}
                    <small>{c.cubierta ? "Ya estaba cubierto por tu pausa. Te dimos una clase para recuperar." : "Si fue un error, escribile a tu estudio."}</small>
                  </span>
                ) : (
                  <Accion
                    accion={avisarFalta}
                    ocultos={c.delPlan ? { lugar: c.lugar, plan: p.plan ? "si" : "antes" } : { lugar: c.lugar }}
                    boton={<>No puedo ir<span className="oculto"> el {cuando(c)}</span></>}
                    confirmar="Sí, avisar que no voy"
                  >
                    <p>
                      {c.delPlan
                        ? c.aTiempo
                          ? !p.plan
                            ? "La reservaste con tu plan anterior. Avisanos igual y hablá con tu estudio por esta clase."
                            : `Estás a tiempo: la clase vuelve a tu plan${puedeOtra(c.fecha) ? " y podés reservar otra del mismo mes" : ""}.`
                          : `Falta menos de ${horas}, así que cuenta como usada. Igual avisá: otra puede usar tu lugar.`
                        : c.aTiempo
                        ? `Estás a tiempo: ${p.frenada ? "la clase te queda para recuperar, pero tus reservas están congeladas. Para usarla, hablá con tu estudio." : "vas a poder recuperar esta clase otro día."} Tu lugar queda libre para otra.`
                        : `Falta menos de ${horas}, así que no la vas a poder recuperar. Igual avisá: otra puede usar tu lugar.`}
                    </p>
                    <p>Después no lo podés deshacer desde acá.</p>
                  </Accion>
                )}
              </li>
            ))}
          </ul>
            );
            if (!grupo.length) return null;
            return i === 0 ? <div key="cerca">{lista}</div> : (
              <details key="lejos" className="plegable">
                <summary>{grupo.length === 1 ? "Ver 1 clase más" : `Ver ${grupo.length} clases más`}</summary>
                {lista}
              </details>
            );
          })}
        </section>
        <section className="seccion" aria-labelledby="t-recuperar">
          <h2 id="t-recuperar">{p.plan || s > 0 ? "Reservar una clase" : "Para recuperar"}</h2>
          {libre && <p>Tenés pase libre: reservá todas las que quieras, de este mes y del que viene.</p>}
          {p.plan && !libre && (
            <p>
              Tu plan es de {p.plan.clases === 1 ? "1 clase" : `${p.plan.clases} clases`} por mes. Este mes {p.plan.usadas === 0 ? "no usaste ninguna" : `usaste o reservaste ${p.plan.usadas}`}
              {p.plan.proximo > 0 && `, y del próximo reservaste ${p.plan.proximo}`}. Las que no uses no pasan al mes siguiente.
            </p>
          )}
          {p.plan && !p.frenada && p.plan.usadas >= p.plan.clases && <p className="nota">Ya usaste o reservaste todas las de este mes. Lo que reserves ahora sale de tu plan del mes que viene.</p>}
          {p.frenada && <p>Tus reservas están congeladas. Para volver a reservar, hablá con tu estudio.</p>}
          {s > 0 && (
            <p>
              <strong>Te {s === 1 ? "queda" : "quedan"} {enSueltas(s)}, {s === 1 ? "hasta" : "y la primera vence"} el {diaYMes(p.sueltas[0])}.</strong>
              {(p.plan || n > 0) && " Se usan al final, después de lo demás."}
            </p>
          )}
          {n === 0 && (p.plan || s > 0) ? (
            !p.frenada && <LugaresParaRecuperar opciones={p.opciones} hoy={progreso.hoy} />
          ) : n === 0 ? (
            <p>No tenés clases para recuperar. Si avisás con {horas} o más que no podés ir, la clase aparece acá.</p>
          ) : (
            <>
              <p>
                <strong>{n === 1 ? "Tenés 1 clase para recuperar, hasta" : `Tenés ${n} clases para recuperar. La primera vence`} el {diaYMes(p.recuperar[0])}.</strong>
              </p>
              <p className="nota">Hay un máximo de recuperaciones por mes: al llegar, ese mes ya no aparece.</p>
              {!p.frenada && <LugaresParaRecuperar opciones={p.opciones} hoy={progreso.hoy} />}
            </>
          )}
        </section>
        {(marca?.direccion || marca?.whatsapp) && (
          <section className="seccion contacto" aria-labelledby="t-contacto">
            <h2 id="t-contacto">Tu estudio</h2>
            <div className="tarjeta">
            {marca.direccion && <p>{marca.direccion}</p>}
            <div className="botones">
            {marca.direccion && (
                <a className="boton suave" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(marca.direccion)}`} target="_blank" rel="noopener noreferrer">
                  Ver en el mapa
                </a>
            )}
            {marca.whatsapp && (
              <a className="boton suave" href={`https://wa.me/${marca.whatsapp.slice(1)}`} target="_blank" rel="noopener noreferrer">
                Escribirle al estudio
              </a>
            )}
            </div>
            </div>
          </section>
        )}
        <section className="seccion" aria-labelledby="t-pantalla">
          <h2 id="t-pantalla">Avisos y pantalla</h2>
          <div className="tarjeta-ajustes">
            {CLAVE_AVISOS && <AvisosCelular clave={CLAVE_AVISOS}>Te recordamos tu clase el día antes, y te avisamos si se cancela o si se libera un lugar en una clase con alerta.</AvisosCelular>}
            <PonerEnInicio />
            <details>
              <summary className="ajuste">
                <span className="quien">
                  <h3>Colores de la pantalla</h3>
                  <small>Claro, oscuro o como el dispositivo</small>
                </span>
              </summary>
              <div className="ajuste-abierto">
                <Tema />
              </div>
            </details>
          </div>
        </section>
        {!p.baja && (
          <section className="seccion" aria-label="Dejar el estudio">
            <Accion accion={pedirBaja} ocultos={{ pedir: "si" }} boton="Quiero dejar el estudio" confirmar="Sí, pedir la baja">
              <p>Le avisamos a tu estudio y ellos la confirman. Hasta entonces seguís teniendo tu lugar y tu cuota.</p>
              <p>Si es por un tiempo, pediles una pausa.</p>
            </Accion>
          </section>
        )}
    </PantallaAlumna>
  );
}
