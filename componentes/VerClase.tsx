"use client";
import { useState } from "react";
import { cambiarProfe, cancelarClase, cargarFalta, quitarFalta, quitarRecuperacion, reabrirClase } from "@/lib/acciones";
import { fecha, diaSemana, diaYMes, libres, textoLibres, type Clase, type Falta, type Profe } from "@/lib/formato";
import { Accion } from "./Accion";
import { BuscarLugar } from "./BuscarLugar";
import { Detalle } from "./Detalle";
import { OcuparLugar } from "./OcuparLugar";

const ZONA = "America/Argentina/Buenos_Aires";
// "2026-12-21T14:05" a partes. El día se corta a mano: pasarlo por Date lo correría según la zona de quien mira.
const cuando = (iso: string) => `${diaYMes(iso.slice(0, 10))} a las ${iso.slice(11, 16)}`;

const Flecha = () => (
  <svg className="flecha" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

function FormFalta({ clase, lugar, falta, nombre, alCargar }: { clase: Clase; lugar: string; falta?: Falta; nombre: string; alCargar: () => void }) {
  const [elegido, setElegido] = useState(falta ? (falta.avisada ? "antes" : "no") : clase.empezo ? "no" : "ahora");
  const opciones = [
    ...(clase.empezo ? [] : [["ahora", "Avisó ahora"]]),
    ["antes", "Avisó antes"],
    ...(clase.empezo ? [["no", "No avisó"]] : []),
  ];
  return (
    <Accion accion={cargarFalta} ocultos={{ lugar, corrige: falta ? "si" : "no" }} boton="Guardar falta" onHecho={(r) => r.aviso && alCargar()}>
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

function Contenido({ clase, duena, profes }: { clase: Clase; duena: boolean; profes?: Profe[] }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const alternar = (clave: string) => setAbierto(abierto === clave ? null : clave);
  const sinEmpezar = !clase.cancelada && !clase.empezo;
  // Al cargar una falta que da recuperación, queda abierto el panel de esa falta.
  const trasFalta = (lugar: string) => () => setAbierto(duena ? `buscar-${lugar}` : null);
  return (
    <>
      {clase.cambiable && <p className="ayuda">Tocá a una alumna para cargar su falta{duena && sinEmpezar && ", o un lugar libre para ocuparlo"}.</p>}
      <ul className="lista-camas">
        {clase.camas.map((k, i) => {
          const libre = k.estado === "libre";
          const clave = libre ? `ocupar-${i}` : `falta-${k.lugar}`;
          const quien = (
            <>
              <span className={`numero ${k.estado}`}>{i + 1}</span>
              <span className="quien">
                <strong>{libre ? "Libre" : k.nombre}</strong>
                {k.estado === "recupera" && <small>Recupera una clase</small>}
                {k.estado === "plan" && <small>Reservó con su plan del mes</small>}
                {libre && k.falta && <small>{k.falta} avisó que falta</small>}
              </span>
            </>
          );
          return (
            <li key={i}>
              {(libre ? duena && sinEmpezar : clase.cambiable) ? (
                <button type="button" className="tocable" aria-expanded={abierto === clave} onClick={() => alternar(clave)}>
                  {quien}
                  {libre && <span className="ocupar">Ocupar</span>}
                  <Flecha />
                </button>
              ) : (
                quien
              )}
              {abierto === clave && (
                <div className="panel-cama">
                  {libre ? (
                    <OcuparLugar clase={clase.id} cama={i + 1} alHacer={() => setAbierto(null)} />
                  ) : (
                    <>
                      <FormFalta clase={clase} lugar={k.lugar} nombre={k.nombre} alCargar={trasFalta(k.lugar)} />
                      {duena && sinEmpezar && k.estado !== "fija" && (
                        <Accion
                          accion={quitarRecuperacion}
                          ocultos={k.estado === "plan" ? { lugar: k.lugar, plan: "si" } : { lugar: k.lugar }}
                          boton={<>Sacar de esta clase<span className="oculto"> a {k.nombre}</span></>}
                          confirmar="Sí, sacarla de esta clase"
                        >
                          <p>{k.estado === "plan" ? "La clase vuelve a su plan del mes." : "Su recuperación sigue disponible."}</p>
                        </Accion>
                      )}
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {clase.faltas.length > 0 && (
        <section className="seccion" aria-labelledby={`faltas-${clase.id}`}>
          <h3 id={`faltas-${clase.id}`}>Faltas</h3>
          <ul className="lista-camas">
            {clase.faltas.map((f) => {
              const quien = (
                <>
                  <span className="numero">{f.cama}</span>
                  <span className="quien">
                    <strong>{f.nombre}</strong>
                    <small>{f.avisada ? `Avisó el ${cuando(f.avisada)}` : "No avisó"}</small>
                    {duena && f.aTiempo !== null && <small>{f.aTiempo ? "A tiempo" : clase.cancelada ? "Tarde" : "Tarde: no la recupera"}</small>}
                  </span>
                </>
              );
              const buscar = duena && f.recuperacion;
              const abierta = [`mas-${f.lugar}`, `falta-${f.lugar}`, `buscar-${f.lugar}`].includes(abierto ?? "");
              return (
                <li key={f.lugar}>
                  {clase.cambiable || buscar ? (
                    <button type="button" className="tocable" aria-expanded={abierta} onClick={() => setAbierto(abierta ? null : `mas-${f.lugar}`)}>
                      {quien}
                      <Flecha />
                    </button>
                  ) : (
                    quien
                  )}
                  {abierta && (
                    <div className="panel-cama">
                      <div className="botones">
                        {buscar && (
                          <button
                            type="button"
                            className="boton"
                            aria-expanded={abierto === `buscar-${f.lugar}`}
                            onClick={() => setAbierto(abierto === `buscar-${f.lugar}` ? `mas-${f.lugar}` : `buscar-${f.lugar}`)}
                          >
                            Buscar lugar<span className="oculto"> para {f.nombre}</span>
                          </button>
                        )}
                        {clase.cambiable && (
                          <>
                            <button
                              type="button"
                              className="boton suave"
                              aria-expanded={abierto === `falta-${f.lugar}`}
                              onClick={() => setAbierto(abierto === `falta-${f.lugar}` ? `mas-${f.lugar}` : `falta-${f.lugar}`)}
                            >
                              Corregir aviso<span className="oculto"> de {f.nombre}</span>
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
                      </div>
                      {abierto === `falta-${f.lugar}` && (
                        <FormFalta clase={clase} lugar={f.lugar} falta={f} nombre={f.nombre} alCargar={trasFalta(f.lugar)} />
                      )}
                      {buscar && abierto === `buscar-${f.lugar}` && <BuscarLugar recuperacion={buscar} />}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {duena && (sinEmpezar || clase.cancelada || clase.cambios.length > 0) && (
        <details className="plegable" open={Boolean(clase.cancelada)}>
        <summary>Más opciones</summary>
        <div className="acciones-clase">
          {sinEmpezar && profes && (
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
          {sinEmpezar && (
            <Accion key="cancelar" accion={cancelarClase} ocultos={{ clase: clase.id }} boton="Cancelar esta clase" confirmar="Sí, cancelar la clase">
              <p>Cada alumna fija gana una clase para recuperar, y quien venía a recuperar no la pierde. A quien reservó con su plan del mes, no se le cuenta.</p>
              <label>
                Motivo
                <input name="motivo" maxLength={80} required />
              </label>
            </Accion>
          )}
          {clase.cancelada && !clase.empezo && (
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
        </details>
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
