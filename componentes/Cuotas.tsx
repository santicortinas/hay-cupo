"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import { anularPago, anularSueltas, cambiarCuota, cargarPago, marcarRecordada } from "@/lib/acciones";
import { diaYMes, enlaceRecordatorio, enPesos, fecha, pesos, type Cuota } from "@/lib/formato";
import { Motivo } from "./Motivo";
import { Accion } from "./Accion";
import { Detalle } from "./Detalle";

const cuando = (iso: string) => `${diaYMes(iso.slice(0, 10))} a las ${iso.slice(11, 16)}`;
const nombreMes = (iso: string) => fecha(iso, { month: "long", year: "numeric" });

function estado(q: Cuota) {
  if (q.anulada) return "Venta anulada";
  if (q.monto === 0) return q.suelta ? "Sin cargo" : "No paga este mes";
  return q.pagado < q.monto ? `Debe ${pesos(q.monto - q.pagado)}` : `Pagó ${pesos(q.monto)}`;
}

function Datos({ q, hoy, siguiente, alPagar }: { q: Cuota; hoy: string; /** En computadora, a quién se pasa después de cobrar. */ siguiente?: string; alPagar?: () => void }) {
  const debe = q.monto - q.pagado;
  return (
    <div className="acciones-clase">
      {q.plan && !q.suelta && <p>Plan: {q.plan}</p>}
      {debe > 0 &&
        (q.telefono ? (
          <a className="boton suave" href={enlaceRecordatorio(q.telefono, q)} target="_blank" rel="noopener noreferrer" onClick={() => void marcarRecordada(q.id).catch(() => {})}>
            {q.recordada ? "Recordarle de nuevo por WhatsApp" : "Recordarle por WhatsApp"}
          </a>
        ) : (
          q.activa && <p>Cargá su teléfono en Alumnas para mandarle un recordatorio.</p>
        ))}
      {debe > 0 && q.recordada && <p>Último recordatorio: {diaYMes(q.recordada)}.</p>}
      {debe > 0 && (
        // La clave cambia con cada pago: el monto sugerido vuelve a ser lo que falta.
        <Accion key={`pago-${debe}`} accion={cargarPago} ocultos={{ cuota: q.id, debe: String(debe), ...(siguiente && { de: q.nombre }) }} quieta
          boton={siguiente ? `Cargar pago y pasar a ${siguiente}` : "Cargar pago"} onHecho={(r) => r.aviso && !r.viejo && alPagar?.()}>
          <label>
            Cuánto pagó
            <input name="monto" inputMode="numeric" defaultValue={enPesos(debe)} autoComplete="off" required />
          </label>
          <fieldset className="grupo medios">
            <legend>Cómo pagó</legend>
            {["Efectivo", "Transferencia", "Tarjeta"].map((m) => (
              <label key={m}>
                <input type="radio" name="medio" value={m.toLowerCase()} required />
                {m}
              </label>
            ))}
          </fieldset>
          <label>
            Qué día pagó
            <input name="fecha" type="date" max={hoy} defaultValue={hoy} required />
          </label>
        </Accion>
      )}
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
        <Accion key={`monto-${q.monto}`} accion={cambiarCuota} ocultos={{ cuota: q.id }} boton="Guardar monto">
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
    </div>
  );
}

const Titulo = ({ q }: { q: Cuota }) => (
  <>
    {q.suelta ? q.plan : `Cuota de ${nombreMes(q.mes)}`}: {pesos(q.monto)}. {estado(q)}
    {q.telefono && <><br />{q.telefono}</>}
  </>
);

type Lista = { titulo: string; cuotas: Cuota[]; hoy: string; conMes?: boolean; plegadas?: boolean; /** La cuota que se abre sola. */ abrir?: string; /** En computadora: cuál se ve al costado, y cómo elegir otra. */ cual?: string; elegir?: (id: string) => void };

function Lista({ titulo, cuotas, hoy, conMes, plegadas, abrir, cual, elegir }: Lista) {
  if (!cuotas.length) return null;
  // Si a todas les venció el mismo día, se dice una vez arriba.
  const vencio = cuotas.length > 1 && cuotas.every((q) => q.vencida && q.vence === cuotas[0].vence) ? cuotas[0].vence : null;
  const lista = (
      <ul className="cuotas">
        {cuotas.map((q) => {
          const fila = (
            <>
              <strong>{q.nombre}</strong>
              <strong>{estado(q)}</strong>
              <small>
                {[
                  q.suelta ? q.plan : conMes ? nombreMes(q.mes) : q.pagado > 0 && q.pagado < q.monto ? `Pagó ${pesos(q.pagado)}` : "",
                  q.pagado < q.monto && q.recordada && `Recordada el ${diaYMes(q.recordada)}`,
                ].filter(Boolean).join(". ")}
              </small>
              {q.pagado < q.monto && !vencio && (
                <small className={q.vencida ? "pronto" : undefined}>
                  {q.vencida ? "Venció el " : "Vence el "}
                  {diaYMes(q.vence)}
                </small>
              )}
            </>
          );
          return (
            <li key={q.id}>
              {elegir ? (
                <button type="button" id={`fila-${q.id}`} className="fila" aria-current={q.id === cual || undefined} onClick={() => elegir(q.id)}>
                  {fila}
                </button>
              ) : (
                <Detalle id={`cuota-${q.id}`} titulo={q.nombre} subtitulo={<Titulo q={q} />} perezoso yaAbierto={q.id === abrir} className="fila" contenido={<Datos q={q} hoy={hoy} />}>
                  {fila}
                </Detalle>
              )}
            </li>
          );
        })}
      </ul>
  );
  return (
    <section className="seccion" aria-label={titulo}>
      <h2>
        {titulo} <span className="cantidad">{cuotas.length}</span>
      </h2>
      {vencio && <p className="vencio">Vencieron el {diaYMes(vencio)}.</p>}
      {plegadas ? (
        <details className="plegable">
          <summary>{cuotas.length === 1 ? "Ver la alumna al día" : `Ver las ${cuotas.length} alumnas al día`}</summary>
          {lista}
        </details>
      ) : lista}
    </section>
  );
}

const ANCHA = "(min-width: 1100px)";
const alCambiar = (f: () => void) => {
  const m = matchMedia(ANCHA);
  m.addEventListener("change", f);
  return () => m.removeEventListener("change", f);
};

/** En el celular cada cuota se abre en una ventana. En computadora se cobra al costado, y al cargar un pago se pasa a la que sigue. */
export function Cuotas({ anteriores, deben, alDia, hoy, abrir }: { anteriores: Cuota[]; deben: Cuota[]; alDia: Cuota[]; hoy: string; abrir?: string }) {
  // null: todavía no se sabe. Sin esto, llegar desde una ficha abriría la ventana también en computadora.
  const ancha = useSyncExternalStore<boolean | null>(alCambiar, () => matchMedia(ANCHA).matches, () => null);
  const [cual, setCual] = useState(abrir);
  const titulo = useRef<HTMLHeadingElement>(null);
  const orden = [...anteriores, ...deben];
  const q = [...orden, ...alDia].find((x) => x.id === cual) ?? orden[0] ?? alDia[0];
  if (!q) return null;
  const elegir = (id: string) => {
    setCual(id);
    // El foco sigue a lo que se eligió. Escape vuelve a la lista.
    setTimeout(() => titulo.current?.focus());
  };
  const debe = q.pagado < q.monto;
  const sigue = debe ? (orden[orden.indexOf(q) + 1] ?? (orden[0] === q ? undefined : orden[0])) : undefined;
  const comun = { hoy, ...(ancha ? { cual: q.id, elegir } : { abrir: ancha === false ? abrir : undefined }) };
  return (
    <div className="cobros" key={String(ancha)}>
      <div>
        <Lista titulo="Deben de meses anteriores" cuotas={anteriores} conMes {...comun} />
        <Lista titulo="Deben" cuotas={deben} {...comun} />
        <Lista titulo="Al día" cuotas={alDia} plegadas={orden.length > 0} {...comun} />
      </div>
      {ancha && (
        <section className="cobro" aria-labelledby="t-cobro" onKeyDown={(e) => e.key === "Escape" && document.getElementById(`fila-${q.id}`)?.focus()}>
          <h2 id="t-cobro" ref={titulo} tabIndex={-1}>{q.nombre}</h2>
          <p><Titulo q={q} /></p>
          <Datos key={q.id} q={q} hoy={hoy} siguiente={sigue?.nombre} alPagar={sigue && (() => elegir(sigue.id))} />
        </section>
      )}
    </div>
  );
}
