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
  const fuiste = (c: (typeof p.historial)[number]) => !c.falta && !c.cancelada;
  const [anio, mesHoy] = p.hoy.split("-").map(Number);
  const barras = Array.from({ length: 12 }, (_, i) => {
    const mes = new Date(Date.UTC(anio, mesHoy - 12 + i, 1)).toISOString().slice(0, 7);
    return { mes, n: (meses.get(mes) ?? []).filter(fuiste).length };
  });
  const mayor = Math.max(...barras.map((b) => b.n));
  const dadas = p.historial.filter((c) => !c.cancelada).length;
  const fui = p.historial.filter(fuiste).length;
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
      {mayor > 0 && (
        <section className="seccion" aria-labelledby="t-meses">
          <h2 id="t-meses">Tus clases por mes</h2>
          <ol className="meses">
            {barras.map(({ mes, n }) => (
              <li key={mes} className={n === mayor ? "mayor" : undefined}>
                <span className="oculto">
                  {fecha(`${mes}-01`, { month: "long", year: "numeric" })}: {n === 1 ? "1 clase" : `${n} clases`}
                </span>
                <b aria-hidden="true">{n || ""}</b>
                <i aria-hidden="true" style={{ height: `${(n / mayor) * 100}px` }} />
                <small aria-hidden="true">{fecha(`${mes}-01`, { month: "short" }).slice(0, 3)}</small>
              </li>
            ))}
          </ol>
          <p>
            En los últimos 12 meses fuiste a {fui} de {dadas === 1 ? "1 clase" : `${dadas} clases`} ({Math.round((fui / dadas) * 100)} %).
          </p>
        </section>
      )}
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
        {p.historial.length > 0 && <div className="tarjeta-ajustes">{[...meses].map(([mes, clases], i) => {
          const n = clases.filter(fuiste).length;
          return (
            <details key={mes} open={i === 0}>
              <summary className="ajuste">
                <span className="quien">
                  <h3 className="mes">{fecha(`${mes}-01`, { month: "long", year: "numeric" })}</h3>
                  <small>{n === 1 ? "1 clase" : `${n} clases`}</small>
                </span>
              </summary>
              <ul className="historial ajuste-abierto">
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
        })}</div>}
      </section>
    </PantallaAlumna>
  );
}
