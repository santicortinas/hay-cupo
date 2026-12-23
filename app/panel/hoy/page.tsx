import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ViewTransition } from "react";
import { Camas } from "@/componentes/Camas";
import { Avisos } from "@/componentes/Avisos";
import { BuscarLugar } from "@/componentes/BuscarLugar";
import { Detalle } from "@/componentes/Detalle";
import { VerClase } from "@/componentes/VerClase";
import { contarDeudas, leerPrimerosPasos, leerProfes, leerRecuperaciones, leerSemana } from "@/lib/consultas";
import { diaSemana, diaYMes, libres, comoEsta } from "@/lib/formato";
import { exigirMiembro } from "@/lib/ingreso";
import cama from "./cama.jpg";

export const metadata: Metadata = { title: "Hoy" };

export default async function Hoy() {
  const { usuarioId, rol, nombre } = await exigirMiembro();
  const duena = rol === "duena";
  const [{ hoy, clases }, recuperan, profes, deben, pasos] = await Promise.all([
    leerSemana(usuarioId, 0),
    duena ? leerRecuperaciones(usuarioId) : [],
    duena ? leerProfes(usuarioId) : undefined,
    duena ? contarDeudas(usuarioId) : 0,
    duena ? leerPrimerosPasos(usuarioId) : null,
  ]);
  const deHoy = clases.filter((c) => c.fecha === hoy);
  const vienen = deHoy.filter((c) => !c.termino);
  const terminadas = deHoy.filter((c) => c.termino);
  const total = vienen.filter((c) => !c.empezo && !c.cancelada).reduce((n, c) => n + libres(c), 0);

  if (pasos && !(pasos.horarios && pasos.alumnas && pasos.lugares)) return <PrimerosPasos nombre={nombre} pasos={pasos} />;
  return (
    <ViewTransition>
      <div>
        <header className="titulo portada-hoy">
          <div>
          <p>Hola, {nombre}</p>
          <h1>
            {diaSemana(hoy)} {diaYMes(hoy)}
          </h1>
          {!duena && vienen.length > 0 && (
            <p>{vienen.length === 1 ? "Te queda 1 clase" : `Quedan ${vienen.length} clases`} por dar hoy.</p>
          )}
          </div>
          <Image src={cama} alt="" preload placeholder="blur" sizes="(min-width: 960px) 320px, 40vw" />
        </header>
        {duena && (
          <nav className="resumen" aria-label="Para resolver">
            <a href="#clases" className={total ? "libres" : undefined}>
              <strong>{total}</strong> {total === 1 ? "lugar libre hoy" : "lugares libres hoy"}
            </a>
            <a href="#recuperan">
              <strong>{recuperan.length}</strong> para recuperar
            </a>
            <Link href="/panel/cuotas">
              <strong>{deben}</strong> {deben === 1 ? "tiene la cuota vencida" : "tienen la cuota vencida"}
            </Link>
          </nav>
        )}
        {duena && (
          <p className="ir-resumen">
            <Link href="/panel/resumen">Ver el resumen del mes</Link>
          </p>
        )}
        <Avisos>
        <div className={duena ? "hoy" : undefined}>
          <section id="clases" aria-label="Clases que vienen">
            {vienen.some((c) => c.cambiable) && <p className="ayuda">Tocá a una alumna para cargar su falta.</p>}
            {vienen.map((c) => (
              <article key={c.id} className="clase" data-clase>
                <header>
                  <h2>{c.hora}</h2>
                  <p>{c.profe}</p>
                  <span className={libres(c) ? "hay" : "estado"}>{c.cancelada ? "Cancelada" : comoEsta(c)}</span>
                  <VerClase clase={c} duena={duena} profes={profes} className="abrir" aria-label={`Ver clase de las ${c.hora}`}>
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m9 6 6 6-6 6" />
                    </svg>
                  </VerClase>
                </header>
                {c.cancelada ? <p className="estado">Motivo: {c.cancelada}</p> : <Camas clase={c} duena={duena} profes={profes} />}
              </article>
            ))}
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
            <section className="recuperan" id="recuperan" aria-labelledby="titulo-recuperan">
              <h2 id="titulo-recuperan">Para recuperar</h2>
              {recuperan.length === 0 && <p>Nadie tiene clases para recuperar. Cuando cargues una falta, aparece acá.</p>}
              <ul>
                {recuperan.map((r) => (
                  <li key={r.id}>
                    <div>
                      <strong>{r.nombre}</strong>
                      {r.falta && <p>{r.cancelada ? "Cancelamos la clase del" : "Falta del"} {diaYMes(r.falta)}</p>}
                      <p className={r.pronto ? "pronto" : undefined}>
                        {r.pronto ? "Vence pronto: " : "Vence el "}
                        {diaYMes(r.vence)}
                      </p>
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
