import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ViewTransition } from "react";
import { Camas } from "@/componentes/Camas";
import { Avisos } from "@/componentes/Avisos";
import { BuscarLugar } from "@/componentes/BuscarLugar";
import { Detalle } from "@/componentes/Detalle";
import { EnCuanto } from "@/componentes/EnCuanto";
import { Propuesta } from "@/componentes/Propuesta";
import { VerClase } from "@/componentes/VerClase";
import { contarDeudas, contarSinCuota, leerOpciones, leerPrimerosPasos, leerProfes, leerRecuperaciones, leerSemana } from "@/lib/consultas";
import { claseCama, diaSemana, diaYMes, fecha, libres, comoEsta, pesos } from "@/lib/formato";
import { exigirMiembro } from "@/lib/ingreso";
import cama from "./cama.jpg";

export const metadata: Metadata = { title: "Hoy" };

export default async function Hoy() {
  const { usuarioId, rol, nombre } = await exigirMiembro();
  const duena = rol === "duena";
  const [{ hoy, clases }, recuperan, profes, deben, pasos, sinCuota] = await Promise.all([
    leerSemana(usuarioId, 0),
    duena ? leerRecuperaciones(usuarioId) : [],
    duena ? leerProfes(usuarioId) : undefined,
    duena ? contarDeudas(usuarioId) : { n: 0, falta: 0 },
    duena ? leerPrimerosPasos(usuarioId) : null,
    duena ? contarSinCuota(usuarioId) : [],
  ]);
  const deHoy = clases.filter((c) => c.fecha === hoy);
  const vienen = deHoy.filter((c) => !c.termino);
  const terminadas = deHoy.filter((c) => c.termino);
  const total = vienen.reduce((n, c) => n + libres(c), 0);
  const quedan = vienen.filter((c) => !c.cancelada).length;
  const proxima = vienen.find((c) => !c.cancelada);
  const despues = vienen.filter((c) => c !== proxima);

  if (pasos && !(pasos.horarios && pasos.alumnas && pasos.lugares)) return <PrimerosPasos nombre={nombre} pasos={pasos} />;
  // Para las que vencen esta semana ya se busca dónde pueden venir.
  const urgentes = recuperan.filter((r) => r.pronto).slice(0, 3);
  const propuestas = (await Promise.all(urgentes.map(async (r) => ({ id: r.id, datos: await leerOpciones(usuarioId, r.id) })))).flatMap(({ id, datos }) => (datos ? [{ id, ...datos }] : []));
  const resto = recuperan.filter((r) => !propuestas.some((x) => x.id === r.id));
  return (
    <ViewTransition>
      <div>
        <header className="titulo">
          <h1>
            {diaSemana(hoy)} {diaYMes(hoy)}
          </h1>
          <p>
            Hola, {nombre}.{" "}
            {quedan > 0 && (
              <>
                {quedan === 1 ? "Queda 1 clase" : `Quedan ${quedan} clases`}
                {duena && total > 0 && <> y <span className="con-lugar">{total === 1 ? "1 lugar libre" : `${total} lugares libres`}</span></>}.
              </>
            )}
          </p>
        </header>
        <Avisos>
        <div className={duena ? "hoy" : undefined}>
          <section id="clases" aria-label="Clases que vienen">
            {proxima && (
              <article className="clase proxima" data-clase>
                <header>
                  <div>
                    <h2>{proxima.hora}</h2>
                    <p>
                      Con {proxima.profe}
                      {!proxima.empezo && <>, <EnCuanto key={proxima.id} inicio={Date.parse(`${proxima.fecha}T${proxima.hora}-03:00`)} ahora={Date.now()} /></>}
                    </p>
                  </div>
                  <span className={libres(proxima) ? "hay" : "estado"}>{comoEsta(proxima)}</span>
                  <VerClase clase={proxima} duena={duena} profes={profes} className="abrir" aria-label={`Ver clase de las ${proxima.hora}`}>
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m9 6 6 6-6 6" />
                    </svg>
                  </VerClase>
                </header>
                <Camas clase={proxima} duena={duena} profes={profes} />
                {proxima.cambiable && <p className="ayuda">Tocá a una alumna para cargar su falta{duena && libres(proxima) > 0 && ", o un lugar libre para ocuparlo"}.</p>}
              </article>
            )}
            {despues.length > 0 && (
              <section className="despues" aria-labelledby="t-despues">
                <h2 id="t-despues">{proxima ? "Después" : "Hoy"}</h2>
                <ul className="tarjeta-ajustes">
                  {despues.map((c) => (
                    <li key={c.id}>
                      <VerClase clase={c} duena={duena} profes={profes} className="renglon">
                        <span className="quien"><strong>{c.hora}</strong> {c.profe}</span>
                        {!c.cancelada && (
                          <span className="mini" aria-hidden="true">
                            {c.camas.map((k, i) => <i key={i} className={claseCama(k)} />)}
                          </span>
                        )}
                        <span className={c.cancelada || !libres(c) ? "estado" : "con-lugar"}>{c.cancelada ? "Cancelada" : comoEsta(c)}</span>
                      </VerClase>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {vienen.length === 0 && (
              <div className="vacio">
                <Image src={cama} alt="" placeholder="blur" sizes="420px" />
                <h2>{terminadas.length ? "Terminaron las clases de hoy" : "Hoy no hay clases"}</h2>
                <p>Mirá qué viene en los próximos días.</p>
                <Link href="/panel/semana" className="boton">
                  Ver la semana
                </Link>
              </div>
            )}
            {terminadas.length > 0 && (
              <details className="terminadas">
                <summary>{terminadas.length === 1 ? "1 clase terminada" : `${terminadas.length} clases terminadas`}</summary>
                <ul>
                  {terminadas.map((c) => (
                    <li key={c.id}>
                      <strong>{c.hora}</strong> {c.profe}
                      <VerClase clase={c} duena={duena} profes={profes} className="boton suave" aria-label={`Ver clase de las ${c.hora}`}>
                        Ver
                      </VerClase>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
          {duena && (
            <section className="resolver" aria-labelledby="t-resolver">
              <h2 id="t-resolver">Para resolver</h2>
              {!recuperan.length && !deben.n && !sinCuota.length && <p>Estás al día: no hay cuotas vencidas ni clases para recuperar.</p>}
              {(recuperan.length > 0 || deben.n > 0 || sinCuota.length > 0) && (
              <ul className="tarjeta-ajustes">
                {propuestas.map((r) => <Propuesta key={r.id} r={r} hoy={hoy} />)}
                {sinCuota.map(({ mes, n }) => (
                  <li key={mes}>
                    <Link className="ajuste" href={mes > hoy ? "/panel/cuotas?mes=1" : "/panel/cuotas"}>
                      <span className="quien">
                        <strong>Falta crear las cuotas de {fecha(mes, { month: "long" })}</strong>
                        <small>{n === 1 ? "1 alumna con plan no la tiene" : `${n} alumnas con plan no la tienen`}. Sin la cuota no les podés cargar el pago</small>
                      </span>
                    </Link>
                  </li>
                ))}
                {deben.n > 0 && (
                  <li>
                    <Link className="ajuste" href="/panel/cuotas">
                      <span className="quien">
                        <strong>{deben.n === 1 ? "1 alumna tiene la cuota vencida" : `${deben.n} alumnas tienen la cuota vencida`}</strong>
                        <small>Faltan {pesos(deben.falta)}</small>
                      </span>
                    </Link>
                  </li>
                )}
                {resto.length > 0 && (
                  <li>
                    <details>
                      <summary className="ajuste">
                        <span className="quien">
                          <strong>{resto.length}{propuestas.length > 0 && " más"} para recuperar</strong>
                          <small>{resto.length === 1 ? "Vence" : "La primera vence"} el {diaYMes(resto[0].vence)}</small>
                        </span>
                      </summary>
                      <ul className="recuperan">
                        {resto.map((r) => (
                          <li key={r.id}>
                            <div>
                              <strong>{r.nombre}</strong>
                              {r.falta && <p>{r.cancelada ? "Cancelamos la clase del" : "Falta del"} {diaYMes(r.falta)}</p>}
                              <p className={r.pronto ? "pronto" : undefined}>Vence el {diaYMes(r.vence)}</p>
                            </div>
                            <Detalle
                              id={`buscar-${r.id}`}
                              titulo={`Buscar lugar para ${r.nombre}`}
                              perezoso
                              className="boton suave"
                              aria-label={`Buscar lugar para ${r.nombre}`}
                              contenido={<BuscarLugar recuperacion={r.id} />}
                            >
                              Buscar lugar
                            </Detalle>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                )}
              </ul>
              )}
              <p className="ir-resumen">
                <Link href="/panel/turnos">Turnos fijos libres</Link>
                <Link href="/panel/calendario">Ver el calendario</Link>
                <Link href="/panel/resumen">Ver el resumen del mes</Link>
              </p>
            </section>
          )}
        </div>
        </Avisos>
      </div>
    </ViewTransition>
  );
}

function PrimerosPasos({ nombre, pasos }: { nombre: string; pasos: { horarios: boolean; alumnas: boolean; lugares: boolean } }) {
  const lista = [
    { hecho: pasos.horarios, titulo: "Cargá tus horarios", que: "Qué días y a qué hora hay clase, y cuántas camas tenés.", ir: "/panel/horarios", boton: "Ir a Horarios" },
    { hecho: pasos.alumnas, titulo: "Agregá a tus alumnas", que: "Alcanza con el nombre. El teléfono sirve para escribirles.", ir: "/panel/alumnas", boton: "Ir a Alumnas" },
    { hecho: pasos.lugares, titulo: "Dale a cada una su lugar", que: "En Horarios, tocá una cama libre y elegí quién la tiene fija. Si trabajás por clases al mes, dale su plan en Alumnas.", ir: "/panel/horarios", boton: "Dar lugares" },
  ];
  const sigue = lista.findIndex((p) => !p.hecho);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo portada-hoy">
          <div>
            <p>Hola, {nombre}</p>
            <h1>Armá tu estudio en tres pasos</h1>
          </div>
          <Image src={cama} alt="" preload placeholder="blur" sizes="(min-width: 960px) 320px, 40vw" />
        </header>
        <ol className="pasos">
          {lista.map((p, i) => (
            <li key={p.titulo} aria-current={i === sigue ? "step" : undefined}>
              <h2>
                {p.titulo} {p.hecho && <small>Listo</small>}
              </h2>
              {!p.hecho && <p>{p.que}</p>}
              {i === sigue && (
                <Link className="boton" href={p.ir}>
                  {p.boton}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </div>
    </ViewTransition>
  );
}
