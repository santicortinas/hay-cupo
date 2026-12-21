"use client";
import { useEffect, useState } from "react";
import { asignar, buscarCandidatas, cambiarProfe, cancelarClase, cargarFalta, quitarFalta, quitarRecuperacion, reabrirClase } from "@/lib/acciones";
import { fecha, diaSemana, diaYMes, libres, textoLibres, type Candidata, type Clase, type Falta, type Profe } from "@/lib/formato";
import { Accion } from "./Accion";
import { BuscarLugar } from "./BuscarLugar";
import { Detalle } from "./Detalle";

const ZONA = "America/Argentina/Buenos_Aires";
// "2026-12-21T14:05" a partes. El día se corta a mano: pasarlo por Date lo correría según la zona de quien mira.
const cuando = (iso: string) => `${diaYMes(iso.slice(0, 10))} a las ${iso.slice(11, 16)}`;

function FormFalta({ clase, lugar, falta, nombre, alCargar }: { clase: Clase; lugar: string; falta?: Falta; nombre: string; alCargar: () => void }) {
  const [elegido, setElegido] = useState(falta ? (falta.avisada ? "antes" : "no") : clase.empezo ? "no" : "ahora");
  const opciones = [
    ["ahora", "Avisó ahora"],
    ["antes", "Avisó antes"],
    ...(clase.empezo ? [["no", "No avisó"]] : []),
  ];
  return (
    <Accion accion={cargarFalta} ocultos={{ lugar }} boton="Guardar falta" onHecho={(r) => r.aviso && alCargar()}>
      <fieldset className="grupo">
        <legend>¿Cuándo avisó? <span className="oculto">{nombre}</span></legend>
        {opciones.map(([valor, texto]) => (
          <label key={valor} className="opcion">
            <input type="radio" name="cuando" value={valor} checked={elegido === valor} onChange={() => setElegido(valor)} />
            {texto}
          </label>
        ))}
      </fieldset>
      {elegido === "antes" && (
        <label>
          ¿Cuándo avisó?
          <input
            type="datetime-local"
            name="avisada"
            required
            defaultValue={falta?.avisada ?? ""}
            max={new Date().toLocaleString("sv-SE", { timeZone: ZONA }).slice(0, 16).replace(" ", "T")}
          />
        </label>
      )}
    </Accion>
  );
}

function ElegirAlumna({ clase, cama, alHacer }: { clase: string; cama: number; alHacer: () => void }) {
  const [candidatas, setCandidatas] = useState<Candidata[] | undefined>();
  const [fallo, setFallo] = useState(false);
  useEffect(() => {
    let vigente = true;
    buscarCandidatas(clase).then((c) => vigente && setCandidatas(c), () => vigente && setFallo(true));
    return () => {
      vigente = false;
    };
  }, [clase]);
  if (fallo) return <p role="alert">No pudimos conectarnos. Cerrá este panel y probá de nuevo.</p>;
  if (!candidatas) return <p role="status">Cargando alumnas</p>;
  if (!candidatas.length) return <p>Nadie puede recuperar en esta clase.</p>;
  return (
    <Accion accion={asignar} ocultos={{ clase, cama: String(cama) }} boton={`Asignar cama ${cama}`} onHecho={(r) => r.aviso && alHacer()}>
      <label>
        Alumna que recupera
        <select name="recuperacion" required defaultValue="">
          <option value="" disabled>
            Elegí una alumna
          </option>
          {candidatas.map((c) => (
            <option key={c.recuperacion} value={c.recuperacion}>
              {c.nombre}, vence el {diaYMes(c.vence)}
            </option>
          ))}
        </select>
      </label>
    </Accion>
  );
}

function Contenido({ clase, duena, profes }: { clase: Clase; duena: boolean; profes?: Profe[] }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const alternar = (clave: string) => setAbierto(abierto === clave ? null : clave);
  const editable = !clase.cancelada && !clase.termino;
  const sinEmpezar = !clase.cancelada && !clase.empezo;
  // Al cargar una falta que da recuperación, queda abierto el panel de esa falta.
  const trasFalta = (lugar: string) => () => setAbierto(duena ? `buscar-${lugar}` : null);
  return (
    <>
      <ul className="lista-camas">
        {clase.camas.map((k, i) => (
          <li key={i}>
            <span className={`numero ${k.estado}`}>{i + 1}</span>
            <span className="quien">
              <strong>{k.estado === "libre" ? "Libre" : k.nombre}</strong>
              {k.estado === "recupera" && <small>Recupera una clase</small>}
              {k.estado === "libre" && k.falta && <small>{k.falta} avisó que falta</small>}
            </span>
            {clase.cambiable && k.estado !== "libre" && (
              <button
                type="button"
                className="boton suave"
                aria-expanded={abierto === `falta-${k.lugar}`}
                aria-label={`Cargar falta de ${k.nombre}`}
                onClick={() => alternar(`falta-${k.lugar}`)}
              >
                Cargar falta
              </button>
            )}
            {sinEmpezar && duena && k.estado === "libre" && (
              <button
                type="button"
                className="boton"
                aria-expanded={abierto === `asignar-${i}`}
                aria-label={`Asignar la cama ${i + 1}`}
                onClick={() => alternar(`asignar-${i}`)}
              >
                Asignar
              </button>
            )}
            {k.estado !== "libre" && abierto === `falta-${k.lugar}` && (
              <div className="panel-cama">
                <FormFalta clase={clase} lugar={k.lugar} nombre={k.nombre} alCargar={trasFalta(k.lugar)} />
              </div>
            )}
            {k.estado === "libre" && abierto === `asignar-${i}` && (
              <div className="panel-cama">
                <ElegirAlumna clase={clase.id} cama={i + 1} alHacer={() => setAbierto(null)} />
              </div>
            )}
            {duena && sinEmpezar && k.estado === "recupera" && (
              <div className="panel-cama">
                <Accion
                  accion={quitarRecuperacion}
                  ocultos={{ lugar: k.lugar }}
                  boton={<>Sacar de esta clase<span className="oculto"> a {k.nombre}</span></>}
                  confirmar="Sí, sacarla de esta clase"
                >
                  <p>Su recuperación sigue disponible.</p>
                </Accion>
              </div>
            )}
          </li>
        ))}
      </ul>
      {clase.faltas.length > 0 && (
        <section className="seccion" aria-labelledby={`faltas-${clase.id}`}>
          <h3 id={`faltas-${clase.id}`}>Faltas</h3>
          <ul className="lista-camas">
            {clase.faltas.map((f) => (
              <li key={f.lugar}>
                <span className="numero">{f.cama}</span>
                <span className="quien">
                  <strong>{f.nombre}</strong>
                  <small>{f.avisada ? `Avisó el ${cuando(f.avisada)}` : "No avisó"}</small>
                  {duena && f.aTiempo !== null && <small>{f.aTiempo ? "A tiempo" : "Tarde: no la recupera"}</small>}
                </span>
                <div className="panel-cama botones">
                  {clase.cambiable && (
                    <>
                      <button
                        type="button"
                        className="boton suave"
                        aria-expanded={abierto === `falta-${f.lugar}`}
                        aria-label={`Corregir aviso de ${f.nombre}`}
                        onClick={() => alternar(`falta-${f.lugar}`)}
                      >
                        Corregir aviso
                      </button>
                      <Accion
                        accion={quitarFalta}
                        ocultos={{ lugar: f.lugar }}
                        boton={<>Quitar la falta<span className="oculto"> de {f.nombre}</span></>}
                        confirmar="Sí, quitar la falta"
                      >
                        <p>Vuelve a su cama, o a otra libre si ya se ocupó.</p>
                      </Accion>
                    </>
                  )}
                  {duena && f.recuperacion && (
                    <button
                      type="button"
                      className="boton suave"
                      aria-expanded={abierto === `buscar-${f.lugar}`}
                      aria-label={`Buscar lugar para ${f.nombre}`}
                      onClick={() => alternar(`buscar-${f.lugar}`)}
                    >
                      Buscar lugar
                    </button>
                  )}
                </div>
                {abierto === `falta-${f.lugar}` && (
                  <div className="panel-cama">
                    <FormFalta clase={clase} lugar={f.lugar} falta={f} nombre={f.nombre} alCargar={trasFalta(f.lugar)} />
                  </div>
                )}
                {duena && f.recuperacion && abierto === `buscar-${f.lugar}` && (
                  <div className="panel-cama">
                    <BuscarLugar recuperacion={f.recuperacion} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {duena && (
        <div className="acciones-clase">
          {editable && profes && (
            <Accion key="profe" accion={cambiarProfe} ocultos={{ clase: clase.id }} boton="Guardar profe">
              <label>
                Cambiar la profe de esta fecha
                <select name="profe" defaultValue={clase.profeId}>
                  {profes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
              </label>
            </Accion>
          )}
          {editable && (
            <Accion key="cancelar" accion={cancelarClase} ocultos={{ clase: clase.id }} boton="Cancelar esta clase" confirmar="Sí, cancelar la clase">
              <p>Cada alumna fija gana una clase para recuperar, y quien venía a recuperar no la pierde.</p>
              <label>
                Motivo
                <input name="motivo" maxLength={80} required />
              </label>
            </Accion>
          )}
          {clase.cancelada && !clase.termino && (
            <Accion key="abrir" accion={reabrirClase} ocultos={{ clase: clase.id }} boton="Volver a abrir la clase" />
          )}
          {clase.cambios.length > 0 && (
            <details className="plegable">
              <summary>Registro de cambios</summary>
              <ul className="lista-camas">
                {clase.cambios.map((c, i) => (
                  <li key={i}>
                    <span className="quien">
                      <strong>
                        {c.que}: {c.alumna}
                      </strong>
                      <small>
                        {c.quien}, {cuando(c.cuando)}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </>
  );
}

export function VerClase({
  clase,
  duena,
  profes,
  children,
  ...props
}: { clase: Clase; duena: boolean; profes?: Profe[] } & React.ComponentProps<"button">) {
  return (
    <Detalle
      {...props}
      id={`detalle-${clase.id}`}
      titulo={
        <>
          {diaSemana(clase.fecha)} {fecha(clase.fecha, { day: "numeric" })}, {clase.hora}
        </>
      }
      subtitulo={
        <>
          Con {clase.profe}.{" "}
          {clase.cancelada ? `Cancelada: ${clase.cancelada}` : clase.termino ? "Terminó" : textoLibres(libres(clase))}
        </>
      }
      contenido={<Contenido clase={clase} duena={duena} profes={profes} />}
    >
      {children}
    </Detalle>
  );
}
