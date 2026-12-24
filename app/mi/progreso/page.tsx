import type { Metadata } from "next";
import Link from "next/link";
import { TarjetaLogro } from "@/componentes/Compartir";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { leerPanel, leerProgreso } from "@/lib/alumna";
import { diaSemana, diaYMes, fecha, luzDeHora, MOMENTOS } from "@/lib/formato";

export const metadata: Metadata = { title: "Mi progreso", robots: { index: false } };

export default async function MiProgreso() {
  const p = await leerProgreso();
  if (!p) return <NoEsAlumna />;
  // En su lugar fijo ya va todas las semanas: ahí no hay nada para reservar.
  const fijas = new Set((await leerPanel())?.clases.filter((c) => !c.recupera && !c.delPlan).map((c) => `${diaSemana(c.fecha)} ${c.hora}`));
  const proximo = [10, 25, 50, 100].find((n) => n > p.total) ?? (Math.floor(p.total / 100) + 1) * 100;
  const meses = Map.groupBy(p.historial, (c) => c.fecha.slice(0, 7));
  const fuiste = (c: (typeof p.historial)[number]) => !c.falta && !c.cancelada;
  const [anio, mesHoy] = p.hoy.split("-").map(Number);
  const doce = Array.from({ length: 12 }, (_, i) => {
    const mes = new Date(Date.UTC(anio, mesHoy - 12 + i, 1)).toISOString().slice(0, 7);
    const suyas = (meses.get(mes) ?? []).filter(fuiste);
    return { mes, n: suyas.length, luces: suyas.map((c) => c.hora).sort().map(luzDeHora) };
  });
  // Los meses de antes de empezar no se dibujan, pero nunca menos de seis.
  const barras = doce.slice(Math.min(6, Math.max(0, doce.findIndex((b) => b.n > 0))));
  const mayor = Math.max(...barras.map((b) => b.n));
  const mejor = barras.findLast((b) => b.n === mayor)!;
  const ultimo = p.hitos.at(-1)?.n;
  // Las del último mes a las que fue, una vez cada horario.
  const repetibles = new Set<string>();
  const horarios = new Set<string>();
  for (const c of [...meses.values()][0] ?? []) {
    const cual = `${diaSemana(c.fecha)} ${c.hora}`;
    if (fuiste(c) && !horarios.has(cual) && !fijas.has(cual)) repetibles.add(c.id);
    if (fuiste(c)) horarios.add(cual);
  }
  const dadas = p.historial.filter((c) => !c.cancelada).length;
  const fui = p.historial.filter(fuiste).length;
  return (
    <PantallaAlumna p={p} titulo="Mi progreso">
      <p className="cifra">
        <strong>{p.anio}</strong>{" "}
        <span>
          {p.anio === 1 ? "clase" : "clases"} en {p.hoy.slice(0, 4)}.
          {p.racha > 1 && ` Hace ${p.racha} semanas que venís sin cortar.`}
        </span>
      </p>
      {mayor > 0 && (
        <section className="seccion" aria-labelledby="t-meses">
          <h2 id="t-meses">Tus clases por mes</h2>
          <div className="tarjeta">
            <ol className="pilas" style={{ "--alto": `${Math.min(10, 150 / mayor - 3)}px`, "--mayor": mayor } as React.CSSProperties}>
              {barras.map(({ mes, n, luces }) => (
                <li key={mes}>
                  <span className="oculto">
                    {fecha(`${mes}-01`, { month: "long", year: "numeric" })}: {n === 1 ? "1 clase" : `${n} clases`}
                  </span>
                  <div aria-hidden="true">{luces.map((luz, i) => <i key={i} className={luz} />)}</div>
                  <small aria-hidden="true">{fecha(`${mes}-01`, { month: "short" }).slice(0, 3)}</small>
                </li>
              ))}
            </ol>
            <ul className="colores luces">
              {Object.entries(MOMENTOS).map(([luz, nombre]) => <li key={luz}><i className={luz} /> {nombre}</li>)}
            </ul>
            <p>
              Cada marca es una clase. Tu mejor mes: {fecha(`${mejor.mes}-01`, { month: "long" })}, con {mejor.n}. En los últimos 12 meses fuiste a {fui} de {dadas === 1 ? "1 clase" : `${dadas} clases`} ({Math.round((fui / dadas) * 100)} %).
            </p>
          </div>
        </section>
      )}
      {ultimo && (
        <section className="seccion" aria-labelledby="t-logro">
          <h2 id="t-logro">Tu último logro</h2>
          <TarjetaLogro n={ultimo} quien={`${p.nombre}, en ${p.estudio}`} />
          {p.hitos.length > 1 && (
            <p>Antes llegaste a {p.hitos.slice(0, -1).reverse().map((h) => `${h.n} el ${fecha(h.fecha, { day: "numeric", month: "long", year: "numeric" })}`).join(", y a ")}.</p>
          )}
        </section>
      )}
      <section className="seccion" aria-labelledby="t-sigue">
        <h2 id="t-sigue">Lo que sigue</h2>
        <div className="tarjeta lo-que-sigue">
          <p>
            <strong>{proximo} clases</strong>
            <small>{proximo - p.total === 1 ? "Te falta 1" : `Te faltan ${proximo - p.total}`}</small>
          </p>
          <div className="avance" aria-hidden="true"><i style={{ width: `${(p.total / proximo) * 100}%` }} /></div>
        </div>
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
                    <span className={`dia-hoja ${luzDeHora(c.hora)}`} aria-hidden="true">{diaSemana(c.fecha).slice(0, 3)}<b>{Number(c.fecha.slice(8))}</b></span>
                    <span className="quien">
                      <span className="oculto">{diaSemana(c.fecha)} {diaYMes(c.fecha)}, </span>
                      <strong>{c.hora}</strong>
                      <small>Con {c.profe}</small>
                      {repetibles.has(c.id) && (
                        <Link className="enlace" href={`/mi/reservar?dia=${encodeURIComponent(diaSemana(c.fecha))}&hora=${c.hora}`}>
                          Reservar de nuevo<span className="oculto"> los {diaSemana(c.fecha).toLowerCase()} a las {c.hora}</span>
                        </Link>
                      )}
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
