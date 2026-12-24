"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { cargarAlumnas, leerPlantilla } from "@/lib/acciones";
import { comparar, normalizarTelefono, type FilaPlantilla } from "@/lib/formato";
import { Accion } from "./Accion";
import { Avisos } from "./Avisos";

/** `plan` es el elegido; `escrito`, lo que decía la planilla si no es uno de los suyos. */
type Fila = FilaPlantilla & { n: number; escrito: string; abierta: boolean; /** Ya la tenía al subir la planilla. */ repetida: boolean };
type Props = { alumnas: { nombre: string; telefono: string | null }[]; planes: { id: string; nombre: string }[] };

export function CargarAlumnas({ alumnas, planes }: Props) {
  const [filas, setFilas] = useState<Fila[]>([]);
  const [error, setError] = useState("");
  const [leyendo, setLeyendo] = useState(false);
  const [listas, setListas] = useState(0);
  // Las que ya estaban antes de cargar: al guardar, la lista nueva las incluye a todas.
  const [previas] = useState(alumnas);
  const titulo = useRef<HTMLHeadingElement>(null);

  const yaEsta = (f: { nombre: string }) => previas.some((a) => comparar(a.nombre) === comparar(f.nombre));
  /** Lo que impide cargarla. */
  const falla = (f: Fila, todas: Fila[]) =>
    !f.nombre.trim() ? "Falta el nombre."
      : f.nombre.trim().length > 80 ? "El nombre es muy largo: hasta 80 letras."
      : yaEsta(f) ? "Ya tenés una alumna con ese nombre. Si es otra persona, agregale el apellido o una inicial."
      : todas.some((x) => x.n !== f.n && comparar(x.nombre) === comparar(f.nombre)) ? "Este nombre está dos veces. Si son dos personas, agregale el apellido o una inicial."
      : f.telefono.trim() && !normalizarTelefono(f.telefono) ? "Revisá el teléfono: característica y número, sin 0 ni 15."
      : f.escrito ? `No tenés un plan que se llame «${f.escrito}». Elegí uno.`
      : "";
  /** No impide nada, pero conviene mirarlo. */
  const ojo = (f: Fila, todas: Fila[]) => {
    const t = f.telefono.trim() && normalizarTelefono(f.telefono);
    const otra = t && (previas.find((a) => a.telefono === t) ?? todas.find((x) => x.n !== f.n && normalizarTelefono(x.telefono) === t));
    return otra ? `Tiene el mismo teléfono que ${otra.nombre}. Si es la misma persona, sacala.` : "";
  };

  const subir = async (archivo: File | undefined) => {
    if (!archivo) return;
    setError("");
    setFilas([]);
    if (archivo.size > 900_000) return setError("Ese archivo es muy pesado para ser nuestra plantilla.");
    const d = new FormData();
    d.set("archivo", archivo);
    setLeyendo(true);
    try {
      const r = await leerPlantilla(d);
      if ("error" in r) return setError(r.error);
      const nuevas = r.filas.map((f, n) => {
        const plan = planes.find((p) => comparar(p.nombre) === comparar(f.plan));
        return { ...f, n, plan: plan?.id ?? "", escrito: plan ? "" : f.plan, abierta: false, repetida: yaEsta(f) };
      });
      const otras = nuevas.filter((f) => !f.repetida);
      setFilas(nuevas.map((f) => ({ ...f, abierta: !!falla(f, otras) || !!ojo(f, otras) })));
      requestAnimationFrame(() => titulo.current?.focus());
    } catch {
      setError("No pudimos leer el archivo. Revisá tu conexión y probá de nuevo.");
    } finally {
      setLeyendo(false);
    }
  };

  if (listas)
    return (
      <section className="tarjeta" aria-labelledby="listas">
        <h2 id="listas" ref={(h) => h?.focus()} tabIndex={-1}>Listo, cargamos {listas === 1 ? "1 alumna" : `${listas} alumnas`}</h2>
        <p>Ahora podés darles su turno fijo y mandarles la invitación para que creen su cuenta.</p>
        <div className="botones">
          <Link className="boton" href="/panel/turnos">Dar turnos fijos</Link>
          <Link className="boton suave" href="/panel/invitar">Invitarlas</Link>
        </div>
      </section>
    );

  const nuevas = filas.filter((f) => !f.repetida);
  const repetidas = filas.filter((f) => f.repetida);
  const revisar = nuevas.filter((f) => f.abierta), bien = nuevas.filter((f) => !f.abierta);
  const faltan = nuevas.filter((f) => falla(f, nuevas)).length;
  const cambiar = (n: number, c: Partial<Fila>) => setFilas((fs) => fs.map((f) => (f.n === n ? { ...f, ...c } : f)));
  const sacar = (n: number) => {
    setFilas((fs) => fs.filter((f) => f.n !== n));
    titulo.current?.focus();
  };

  return (
    <Avisos>
      <ol className="pasos">
        <li>
          <h2>Descargá la plantilla</h2>
          <p>Tiene tres columnas: nombre, teléfono y plan. Solo el nombre es obligatorio.</p>
          <a className="boton suave" href="/panel/plantilla" download>Descargar plantilla</a>
        </li>
        <li>
          <h2>Copiá ahí tus alumnas</h2>
          <p>Una por fila. No cambies los títulos de las columnas.</p>
        </li>
        <li>
          <h2>Subila</h2>
          <p>Todavía no se guarda nada: primero la revisás.</p>
          <label className="boton">
            {leyendo ? "Leyendo" : filas.length ? "Subir otra" : "Elegir archivo"}
            <input
              className="oculto" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={leyendo}
              onChange={(e) => {
                void subir(e.target.files?.[0]);
                // Para poder elegir el mismo archivo después de corregirlo.
                e.target.value = "";
              }}
            />
          </label>
        </li>
      </ol>
      <p role="alert">{error}</p>
      {filas.length > 0 && (
        <section className="seccion" aria-labelledby="revisar">
          <h2 id="revisar" ref={titulo} tabIndex={-1}>Revisá antes de cargar</h2>
          <p>{filas.length === 1 ? "Encontramos 1 alumna" : `Encontramos ${filas.length} alumnas`} en tu planilla.</p>
          {revisar.length > 0 && (
            <>
              <h3>Para revisar: {revisar.length}</h3>
              <ul className="por-cargar">
                {revisar.map((f) => {
                  const mal = falla(f, nuevas), mirar = ojo(f, nuevas);
                  return (
                    <li key={f.n} className="formulario">
                      <p id={`mal-${f.n}`} className={mal ? "que-falta" : undefined}>{mal || mirar || "Ya está bien."}</p>
                      <label>
                        Nombre
                        <input value={f.nombre} onChange={(e) => cambiar(f.n, { nombre: e.target.value })} aria-describedby={`mal-${f.n}`} autoComplete="off" />
                      </label>
                      <label>
                        Teléfono
                        <input value={f.telefono} onChange={(e) => cambiar(f.n, { telefono: e.target.value })} type="tel" autoComplete="off" />
                      </label>
                      <label>
                        Plan
                        <select value={f.plan} onChange={(e) => cambiar(f.n, { plan: e.target.value, escrito: "" })}>
                          <option value="">{f.escrito ? "Elegí un plan" : "Sin plan"}</option>
                          {planes.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                        </select>
                      </label>
                      <div className="botones">
                        {f.escrito && <button type="button" className="boton suave" onClick={() => cambiar(f.n, { escrito: "" })}>Dejarla sin plan</button>}
                        <button type="button" className="boton suave" onClick={() => sacar(f.n)}>No cargarla<span className="oculto"> a {f.nombre || "esta fila"}</span></button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {bien.length > 0 && (
            <>
              <h3>Están bien: {bien.length}</h3>
              <ul className="lista-camas">
                {bien.map((f) => (
                  <li key={f.n}>
                    <span className="quien">
                      <strong>{f.nombre}</strong>
                      <small>{f.telefono ? normalizarTelefono(f.telefono) : "Sin teléfono"}. {planes.find((p) => p.id === f.plan)?.nombre ?? "Sin plan"}</small>
                    </span>
                    <button type="button" className="boton suave" onClick={() => cambiar(f.n, { abierta: true })}>Corregir<span className="oculto"> a {f.nombre}</span></button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {repetidas.length > 0 && (
            <>
              <h3>Ya las tenés: {repetidas.length}</h3>
              <p>No las cargamos de nuevo ni les cambiamos nada: {repetidas.map((f) => f.nombre).join(", ")}. Si alguna es otra persona con el mismo nombre, agregale el apellido en la planilla y subila otra vez.</p>
            </>
          )}
          {nuevas.length > 0 && (faltan > 0 ? (
            <p role="status" className="que-pasa">{faltan === 1 ? "Falta corregir 1" : `Falta corregir ${faltan}`} para poder cargarlas.</p>
          ) : (
            <Accion
              accion={cargarAlumnas}
              ocultos={{ filas: JSON.stringify(nuevas.map(({ nombre, telefono, plan }) => ({ nombre, telefono, plan }))) }}
              boton={nuevas.length === 1 ? "Cargar 1 alumna" : `Cargar ${nuevas.length} alumnas`}
              onHecho={(r) => r.aviso && setListas(nuevas.length)}
            >
              {nuevas.some((f) => f.plan) && <p>Los planes valen desde la próxima cuota. Si también querés cobrar este mes desde la app, después creá las cuotas en Cuotas.</p>}
            </Accion>
          ))}
        </section>
      )}
    </Avisos>
  );
}
