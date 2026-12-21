import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ViewTransition } from "react";
import { Camas } from "@/componentes/Camas";
import { Avisos } from "@/componentes/Avisos";
import { BuscarLugar } from "@/componentes/BuscarLugar";
import { Detalle } from "@/componentes/Detalle";
import { VerClase } from "@/componentes/VerClase";
import { leerProfes, leerRecuperaciones, leerSemana } from "@/lib/consultas";
import { diaSemana, diaYMes, libres, textoLibres } from "@/lib/formato";
import { exigirMiembro } from "@/lib/ingreso";
import cama from "./cama.jpg";

export const metadata: Metadata = { title: "Hoy" };

export default async function Hoy() {
  const { usuarioId, rol } = await exigirMiembro();
  const duena = rol === "duena";
  const [{ hoy, clases }, recuperan, profes] = await Promise.all([
    leerSemana(usuarioId, 0),
    duena ? leerRecuperaciones(usuarioId) : [],
    duena ? leerProfes(usuarioId) : undefined,
  ]);
  const deHoy = clases.filter((c) => c.fecha === hoy);
  const vienen = deHoy.filter((c) => !c.termino);
  const terminadas = deHoy.filter((c) => c.termino);
  const total = vienen.reduce((n, c) => n + libres(c), 0);
  const cantidad = recuperan.length === 1 ? "1 clase para recuperar" : `${recuperan.length} clases para recuperar`;

  return (
    <ViewTransition>
      <div>
        <header className="titulo">
          <h1>
            {diaSemana(hoy)} {diaYMes(hoy)}
          </h1>
          {vienen.length > 0 && (
            <p>
              {total === 0 ? "No quedan camas libres" : total === 1 ? "Queda 1 cama libre" : `Quedan ${total} camas libres`}{" "}
              en las clases que vienen.
            </p>
          )}
        </header>
        {recuperan.length > 0 && (
          <a href="#recuperan" className="atajo">
            {cantidad}
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 5v14M6 13l6 6 6-6" />
            </svg>
          </a>
        )}
        <Avisos>
        <div className={duena ? "hoy" : undefined}>
          <section aria-label="Clases que vienen">
            {vienen.map((c) => (
              <article key={c.id} className="clase" data-clase>
                <header>
                  <h2>{c.hora}</h2>
                  <p>{c.profe}</p>
                  <span className={libres(c) ? "hay" : "estado"}>{c.cancelada ? "Cancelada" : textoLibres(libres(c))}</span>
                  <VerClase clase={c} duena={duena} profes={profes} className="abrir" aria-label={`Ver clase de las ${c.hora}`}>
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m9 6 6 6-6 6" />
                    </svg>
                  </VerClase>
                </header>
                {c.cancelada ? <p className="estado">Motivo: {c.cancelada}</p> : <Camas camas={c.camas} />}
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
