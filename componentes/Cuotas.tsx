"use client";
import { useEffect, useRef, useState } from "react";
import { anularPago, anularSueltas, cambiarCuota, cargarPago, marcarRecordada } from "@/lib/acciones";
import { diaYMes, enlaceRecordatorio, enPesos, fecha, leerMonto, pesos, type Cuota } from "@/lib/formato";
import { useAncha } from "./ancha";
import { Motivo } from "./Motivo";
import { Accion } from "./Accion";
import { Detalle } from "./Detalle";

const cuando = (iso: string) => `${diaYMes(iso.slice(0, 10))} a las ${iso.slice(11, 16)}`;
const nombreMes = (iso: string) => fecha(iso, { month: "long", year: "numeric" });
const debe = (q: Cuota) => q.pagado < q.monto;
const sumar = (cuotas: Cuota[], que: (q: Cuota) => number) => cuotas.reduce((s, q) => s + que(q), 0);
const resta = (q: Cuota) => q.monto - q.pagado;

/** Todo lo de una alumna junto: si debe dos meses, es una sola fila. Primero lo más viejo. */
type DeAlumna = { id: string; nombre: string; cuotas: Cuota[]; debidas: Cuota[] };

function estado(q: Cuota) {
  if (q.anulada) return "Venta anulada";
  if (q.monto === 0) return q.suelta ? "Sin cargo" : "No paga este mes";
  return debe(q) ? `Debe ${pesos(resta(q))}` : `Pagó ${pesos(q.monto)}`;
}

/** `aLaVista`: en computadora el monto y el día se ven siempre. En el celular se abren solo si pagó otra cosa. */
function Cobrar({ q, hoy, aLaVista, siguiente, alPagar }: { q: Cuota; hoy: string; aLaVista: boolean; /** A quién se pasa después de cobrar. */ siguiente?: string; alPagar?: () => void }) {
  const [escrito, escribir] = useState(enPesos(resta(q)));
  const monto = leerMonto(escrito);
  const campos = (
    <>
      <label>
        Cuánto pagó
        <input name="monto" inputMode="numeric" value={escrito} onChange={(e) => escribir(e.target.value)} autoComplete="off" />
      </label>
      <label>
        Qué día pagó
        <input name="fecha" type="date" max={hoy} defaultValue={hoy} />
      </label>
    </>
  );
  return (
    <Accion accion={cargarPago} ocultos={{ cuota: q.id, debe: String(resta(q)), ...(siguiente && { de: q.nombre }) }} quieta
      boton={`Cobrar${monto ? ` ${pesos(monto)}` : ""}${siguiente ? ` y pasar a ${siguiente}` : ""}`} onHecho={(r) => r.aviso && !r.viejo && alPagar?.()}>
      {aLaVista && campos}
      <fieldset className="grupo medios">
        <legend>Cómo pagó</legend>
        {["Efectivo", "Transferencia", "Tarjeta"].map((m) => (
          <label key={m}>
            <input type="radio" name="medio" value={m.toLowerCase()} required />
            {m}
          </label>
        ))}
      </fieldset>
      {!aLaVista && (
        <details className="plegable">
          <summary>Pagó otra cantidad u otro día</summary>
          {campos}
        </details>
      )}
    </Accion>
  );
}

/** Los pagos cargados y lo que se puede corregir. */
function Registro({ q }: { q: Cuota }) {
  return (
    <>
      {q.pagos.length > 0 && (
        <section aria-labelledby={`pagos-${q.id}`}>
          <h3 id={`pagos-${q.id}`}>Pagos</h3>
          <ul className="lista-camas">
            {q.pagos.map((p) => (
              <li key={p.id}>
                <span className="quien">
                  <strong className={p.anulado ? "anulado" : undefined}>
                    {pesos(p.monto)}, {p.medio}
                  </strong>
                  <small>
                    {diaYMes(p.fecha)}
                    {p.quien && `. Lo cargó ${p.quien}`}
                  </small>
                  {p.anulado && (
                    <small>
                      Anulado: {p.anulado.motivo}. {p.anulado.quien}, {cuando(p.anulado.cuando)}
                    </small>
                  )}
                </span>
                {!p.anulado && (
                  <div className="panel-cama">
                    <Accion
                      accion={anularPago}
                      ocultos={{ pago: p.id }}
                      boton={<>Anular<span className="oculto"> el pago de {pesos(p.monto)}</span></>}
                      confirmar="Sí, anular el pago"
                    >
                      <p>Deja de contar, pero queda en el registro. Si estaba mal cargado, después cargalo de nuevo.</p>
                      <Motivo />
                    </Accion>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!q.anulada && <details className="plegable">
        <summary>{q.suelta ? "Cambiar el monto" : "Cambiar el monto de esta cuota"}</summary>
        <Accion key={`monto-${q.monto}`} accion={cambiarCuota} ocultos={{ cuota: q.id, antes: String(q.monto) }} boton="Guardar monto">
          <p>{q.suelta ? "Cambia solo esta venta." : "Cambia solo este mes."} Con 0, no la paga.</p>
          <label>
            Monto
            <input name="monto" inputMode="numeric" defaultValue={enPesos(q.monto)} autoComplete="off" required />
          </label>
          <Motivo />
        </Accion>
      </details>}
      {q.suelta && q.pagado === 0 && q.monto > 0 && (
        <Accion accion={anularSueltas} ocultos={{ cuota: q.id }} boton="Anular la venta" confirmar="Sí, anular la venta">
          <p>Le saca esas clases y no las debe más. Sirve si la cargaste por error y todavía no usó ninguna.</p>
        </Accion>
      )}
      {q.cambios.length > 0 && (
        <details className="plegable">
          <summary>Cambios de monto</summary>
          <ul className="lista-camas">
            {q.cambios.map((c, i) => (
              <li key={i}>
                <span className="quien">
                  <strong>
                    De {pesos(c.antes)} a {pesos(c.despues)}
                  </strong>
                  <small>
                    {c.motivo}. {c.quien}, {cuando(c.cuando)}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const Titulo = ({ q }: { q: Cuota }) => (
  <>
    {q.suelta ? q.plan : `Cuota de ${nombreMes(q.mes)}${q.plan ? ` (${q.plan})` : ""}`}: {pesos(q.monto)}{(!debe(q) || q.pagado > 0) && `. ${estado(q)}`}
  </>
);

function Datos({ a, hoy, alias, aLaVista, siguiente, alPagar }: { a: DeAlumna; alias: string | null } & Omit<React.ComponentProps<typeof Cobrar>, "q">) {
  const [q] = a.debidas;
  const ultima = a.debidas.map((x) => x.recordada ?? "").sort().at(-1);
  // Con dos deudas se queda en ella hasta que las pague.
  const pasar = a.debidas.length === 1 ? { siguiente, alPagar } : {};
  return (
    <div className="acciones-clase">
      {a.debidas.map((x) => (
        <div key={x.id} className="acciones-clase">
          <p><Titulo q={x} /></p>
          {/* La clave cambia con cada pago: el monto sugerido vuelve a ser lo que falta. */}
          <Cobrar key={resta(x)} q={x} hoy={hoy} aLaVista={aLaVista} {...pasar} />
        </div>
      ))}
      {q &&
        (q.telefono ? (
          <a className="boton suave" href={enlaceRecordatorio(q.telefono, a.debidas, alias)} target="_blank" rel="noopener noreferrer" onClick={() => a.debidas.forEach((x) => void marcarRecordada(x.id).catch(() => {}))}>
            {ultima ? "Recordarle de nuevo por WhatsApp" : "Recordarle por WhatsApp"}
          </a>
        ) : (
          q.activa && <p>Cargá su teléfono en Alumnas para mandarle un recordatorio.</p>
        ))}
      {ultima && <p>Último recordatorio: {diaYMes(ultima)}.</p>}
      {a.cuotas.length === 1 ? (
        <>
          {!q && <p><Titulo q={a.cuotas[0]} /></p>}
          <Registro q={a.cuotas[0]} />
        </>
      ) : a.cuotas.map((x) => (
        <details key={x.id} className="plegable">
          <summary>{x.suelta ? x.plan : `Cuota de ${nombreMes(x.mes)}`}: pagos y monto</summary>
          <div className="acciones-clase">
            {!debe(x) && <p><Titulo q={x} /></p>}
            <Registro q={x} />
          </div>
        </details>
      ))}
    </div>
  );
}

/** Una por una, sin entrar a cada cuota. Si debe más de una, va todo en el mismo mensaje. */
function RecordarTodas({ cuotas, alias }: { cuotas: Cuota[]; alias: string | null }) {
  const quienes = [...Map.groupBy(cuotas, (q) => q.alumna).values()];
  if (quienes.length < 2) return null;
  return (
    <Detalle id="recordar-todas" titulo="Recordarles a todas" subtitulo="Tocá una por una: se abre WhatsApp con el mensaje escrito." perezoso className="boton suave" contenido={
      <ul className="lista-camas">
        {quienes.map((suyas) => {
          const [q] = suyas;
          const ultima = suyas.map((x) => x.recordada ?? "").sort()[0];
          return (
            <li key={q.alumna}>
              <span className="quien">
                <strong>{q.nombre}</strong>
                <small>Debe {pesos(suyas.reduce((s, x) => s + x.monto - x.pagado, 0))}{ultima && `. Recordada el ${diaYMes(ultima)}`}</small>
                {!q.telefono && <small>Sin teléfono cargado</small>}
              </span>
              {q.telefono && (
                <a className="boton suave" href={enlaceRecordatorio(q.telefono, suyas, alias)} target="_blank" rel="noopener noreferrer"
                  onClick={() => suyas.forEach((x) => void marcarRecordada(x.id).catch(() => {}))}>
                  {ultima ? "Recordarle de nuevo" : "Recordarle"}<span className="oculto"> a {q.nombre} por WhatsApp</span>
                </a>
              )}
            </li>
          );
        })}
      </ul>
    }>
      Recordarles<span className="oculto"> a las {quienes.length}</span>
    </Detalle>
  );
}

/** Se cobra ahí mismo: en el celular, abajo de su fila; en computadora, al costado, y al cargar un pago se pasa a la que sigue. */
export function Cuotas({ cuotas, mes, hoy, alias, abrir }: { alias: string | null; /** Las del mes y, antes, las que quedaron debiendo. */ cuotas: Cuota[]; mes: string; hoy: string; /** La alumna que se abre sola. */ abrir?: string }) {
  const ancha = useAncha();
  const todas: DeAlumna[] = [...Map.groupBy(cuotas, (q) => q.alumna).values()].map((suyas) => ({ id: suyas[0].alumna, nombre: suyas[0].nombre, cuotas: suyas, debidas: suyas.filter(debe) }));
  const deben = todas.filter((a) => a.debidas.length > 0);
  const alDia = todas.filter((a) => a.debidas.length === 0);
  const [cual, setCual] = useState(abrir);
  // Sin elegir pestaña, se ven las que deben. Se calcula cada vez: al crear las cuotas del mes pasan a deber.
  const [pestana, setVerAlDia] = useState<boolean | undefined>(alDia.some((a) => a.id === abrir) || undefined);
  const verAlDia = pestana ?? deben.length === 0;
  const [buscar, setBuscar] = useState("");
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (ancha === false && abrir) document.getElementById(`fila-${abrir}`)?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [ancha, abrir]);
  const orden = [...deben, ...alDia];
  // En computadora siempre hay una al costado. En el celular arrancan todas cerradas.
  const a = orden.find((x) => x.id === cual) ?? (ancha ? orden[0] : undefined);
  // La elegida queda fija: si la lista cambia de orden, el cobro no salta a otra alumna.
  if (a && cual !== a.id) setCual(a.id);
  if (!orden.length) return null;
  const elegir = (id: string) => {
    if (!ancha) {
      setCual(id === cual ? undefined : id);
      // Que se vea cómo cobrar aunque haya tocado la última fila.
      setTimeout(() => document.getElementById(`fila-${id}`)?.nextElementSibling?.scrollIntoView({ block: "nearest" }));
      return;
    }
    setCual(id);
    // El foco sigue a lo que se eligió. Escape vuelve a la lista.
    setTimeout(() => titulo.current?.focus());
  };
  const plano = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const filtrar = (l: DeAlumna[]) => l.filter((x) => plano(x.nombre).includes(plano(buscar.trim())));
  const [debenVer, alDiaVer] = [filtrar(deben), filtrar(alDia)];
  const lista = verAlDia ? alDiaVer : debenVer;
  const otras = verAlDia ? debenVer : alDiaVer;
  const sigue = a?.debidas.length ? (deben[deben.indexOf(a) + 1] ?? (deben[0] === a ? undefined : deben[0])) : undefined;
  // Si a las de este mes les venció el mismo día, se dice una vez arriba.
  const delMes = deben.flatMap((x) => x.debidas).filter((q) => q.mes === mes);
  const vencio = delMes.length > 1 && delMes.every((q) => q.vencida && q.vence === delMes[0].vence) ? delMes[0].vence : null;
  const detalle = (x: DeAlumna) => {
    const [q, mas] = x.debidas;
    if (!q) return x.cuotas.length === 1 && x.cuotas[0].suelta ? x.cuotas[0].plan : "";
    const que = x.debidas.map((d) => (d.suelta ? d.plan : fecha(d.mes, { month: "long" })));
    const ultima = x.debidas.map((d) => d.recordada ?? "").sort().at(-1);
    return [
      mas || q.suelta || q.mes !== mes ? `Debe ${new Intl.ListFormat("es").format(que as string[])}` : "",
      !mas && q.pagado > 0 && `Pagó ${pesos(q.pagado)} de ${pesos(q.monto)}`,
      ultima && `Recordada el ${diaYMes(ultima)}`,
    ].filter(Boolean).join(". ");
  };
  return (
    <div className="cobros">
      <div>
        <div className="pestanas" role="group" aria-label="Qué cuotas ver">
          <button type="button" aria-pressed={!verAlDia} onClick={() => setVerAlDia(false)}>Deben <span>{debenVer.length}</span></button>
          <button type="button" aria-pressed={verAlDia} onClick={() => setVerAlDia(true)}>Al día <span>{alDiaVer.length}</span></button>
        </div>
        <div className="formulario buscador">
          <label>
            Buscar por nombre
            <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} autoComplete="off" />
          </label>
        </div>
        <section aria-label={verAlDia ? "Al día" : "Deben"}>
          {!verAlDia && lista.length > 0 && (
            <div className="recordar">
              {vencio && <p className="vencio">Vencieron el {diaYMes(vencio)}.</p>}
              {!buscar && <RecordarTodas cuotas={deben.flatMap((x) => x.debidas)} alias={alias} />}
            </div>
          )}
          {lista.length === 0 && (
            <p role="status">
              {!buscar.trim() ? (verAlDia ? "Todavía no pagó ninguna." : "No te debe nadie.") : otras.length ? `Con ese nombre hay ${otras.length} en «${verAlDia ? "Deben" : "Al día"}».` : "No hay ninguna alumna con ese nombre."}
            </p>
          )}
          {lista.length > 0 && <ul className="cuotas">
            {lista.map((x) => {
              const [q] = x.debidas;
              const abierta = x.id === a?.id;
              const chico = detalle(x);
              return (
                <li key={x.id}>
                  <button type="button" id={`fila-${x.id}`} className="fila" aria-current={(ancha && abierta) || undefined} aria-expanded={ancha ? undefined : abierta} onClick={() => elegir(x.id)}>
                    <strong>{x.nombre}</strong>
                    <strong>{q ? <><span className="oculto">Debe </span>{pesos(sumar(x.debidas, resta))}</> : x.cuotas.length === 1 ? estado(x.cuotas[0]) : `Pagó ${pesos(sumar(x.cuotas, (c) => c.pagado))}`}</strong>
                    {(chico || (q && q.vence !== vencio)) && <small>{chico}</small>}
                    {q && q.vence !== vencio && <small className={q.vencida ? "pronto" : undefined}>{q.vencida ? "Venció el " : "Vence el "}{diaYMes(q.vence)}</small>}
                  </button>
                  {ancha === false && abierta && (
                    <section className="cobro" aria-label={x.nombre}>
                      <Datos a={x} hoy={hoy} alias={alias} aLaVista={false} />
                    </section>
                  )}
                </li>
              );
            })}
          </ul>}
        </section>
      </div>
      {ancha && a && (
        <section className="cobro" aria-labelledby="t-cobro" onKeyDown={(e) => e.key === "Escape" && document.getElementById(`fila-${a.id}`)?.focus()}>
          <h2 id="t-cobro" ref={titulo} tabIndex={-1}>{a.nombre}</h2>
          <Datos key={a.id} a={a} hoy={hoy} alias={alias} aLaVista siguiente={sigue?.nombre} alPagar={sigue && (() => elegir(sigue.id))} />
        </section>
      )}
    </div>
  );
}
