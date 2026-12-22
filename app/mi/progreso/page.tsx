import type { Metadata } from "next";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { leerProgreso } from "@/lib/alumna";
import { diaSemana, diaYMes, fecha } from "@/lib/formato";

export const metadata: Metadata = { title: "Mi progreso", robots: { index: false } };

export default async function MiProgreso() {
  const p = await leerProgreso();
  if (!p) return <NoEsAlumna />;
  const proximo = [10, 25, 50, 100].find((n) => n > p.total) ?? (Math.floor(p.total / 100) + 1) * 100;
  const meses = Map.groupBy(p.historial, (c) => c.fecha.slice(0, 7));
  return (
    <PantallaAlumna p={p} titulo="Mi progreso">
      <dl className="numeros">
        <div>
          <dt>{p.anio === 1 ? "clase" : "clases"} en {p.hoy.slice(0, 4)}</dt>
          <dd>{p.anio}</dd>
        </div>
        <div>
          <dt>{p.racha === 1 ? "semana seguida" : "semanas seguidas"}</dt>
          <dd>{p.racha}</dd>
        </div>
      </dl>
      <section className="seccion" aria-labelledby="t-hitos">
        <h2 id="t-hitos">Logros</h2>
        <ul className="hitos">
          {p.hitos.map((h) => (
            <li key={h.n}>
              <strong>{h.n} clases</strong>
              <small>{fecha(h.fecha, { day: "numeric", month: "long", year: "numeric" })}</small>
            </li>
          ))}
          <li className="falta">
            <strong>{proximo} clases</strong>
            <small>{proximo - p.total === 1 ? "Te falta 1" : `Te faltan ${proximo - p.total}`}</small>
          </li>
        </ul>
      </section>
      <section className="seccion" aria-labelledby="t-historial">
        <h2 id="t-historial">Historial</h2>
        {!p.historial.length && <p>Acá vas a ver las clases a las que fuiste.</p>}
        {[...meses].map(([mes, clases], i) => {
          const n = clases.filter((c) => !c.falta && !c.cancelada).length;
          return (
            <details key={mes} className="plegable" open={i === 0}>
              <summary>
                <span className="mes">
                  {fecha(`${mes}-01`, { month: "long", year: "numeric" })}: {n === 1 ? "1 clase" : `${n} clases`}
                </span>
              </summary>
              <ul className="historial">
                {clases.map((c) => (
                  <li key={c.id}>
                    <span>
                      {diaSemana(c.fecha)} {diaYMes(c.fecha)}, {c.hora}
                      <small>Con {c.profe}</small>
                    </span>
                    <small>{c.cancelada ? "Cancelada" : c.falta ? "Faltaste" : c.recupera ? "Recuperaste" : "Fuiste"}</small>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </section>
    </PantallaAlumna>
  );
}
