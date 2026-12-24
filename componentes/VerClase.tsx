"use client";
import { useState } from "react";
import { cambiarProfe, cancelarClase, cargarFalta, quitarFalta, quitarRecuperacion, reabrirClase } from "@/lib/acciones";
import { fecha, diaSemana, diaYMes, comoEsta, enlaceCancelada, SEMANAS, type Clase, type Falta, type Profe } from "@/lib/formato";
import { Motivo } from "./Motivo";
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
  const [avisada, setAvisada] = useState(falta?.avisada ?? "");
  const ya = new Date().toLocaleString("sv-SE", { timeZone: ZONA }).slice(0, 16).replace(" ", "T");
  const aviso = elegido === "no" ? null : elegido === "antes" ? avisada : ya;
  // Si no se cambió la hora, vale lo que se decidió ese día, aunque la regla del estudio ya sea otra.
  const aTiempo = aviso === falta?.avisada && falta.aTiempo !== null ? falta.aTiempo : aviso !== null && clase.limite !== null && aviso <= clase.limite;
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
            value={avisada}
            onChange={(e) => setAvisada(e.target.value)}
            max={ya}
          />
        </label>
      )}
      {clase.limite && aviso !== "" && (
        <p role="status">
          {aviso === null ? "No avisó: pierde la clase." : aTiempo ? "Está a tiempo: no pierde la clase." : `Es tarde: pierde la clase. Tenía hasta el ${cuando(clase.limite)}.`}
        </p>
      )}
    </Accion>
  );
}

/** Después de cancelar: a quiénes hay que escribirles. La marca dura mientras la pantalla está abierta. */
function Avisales({ clase }: { clase: Clase }) {
  const [escritas, setEscritas] = useState<string[]>([]);
  return (
    <section aria-labelledby={`avisar-${clase.id}`}>
      <h3 id={`avisar-${clase.id}`}>Avisales que se canceló</h3>
      <ul className="lista-camas">
        {clase.avisar.map((a) => (
          <li key={a.id}>
            <span className="quien">
              <strong>{a.nombre}</strong>
              {!a.telefono && <small>Sin teléfono cargado</small>}
              {a.pierde && <small>No la recupera</small>}
            </span>
            {a.telefono && (
              <a className="boton suave" href={enlaceCancelada(a.telefono, a.nombre, clase, a.pierde)} target="_blank" rel="noopener noreferrer" onClick={() => setEscritas([...escritas, a.id])}>
                {escritas.includes(a.id) ? "Escribirle de nuevo" : "Escribirle"}<span className="oculto"> a {a.nombre} por WhatsApp</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Contenido({ clase, duena, profes, inicial }: { clase: Clase; duena: boolean; profes?: Profe[]; inicial?: string }) {
  const [abierto, setAbierto] = useState<string | null>(inicial ?? null);
  const alternar = (clave: string) => setAbierto(abierto === clave ? null : clave);
  const sinEmpezar = !clase.cancelada && !clase.empezo;
  const avisar = Boolean(clase.cancelada) && !clase.empezo && clase.avisar.length > 0;
  const anotadas = clase.camas.filter((k) => k.estado !== "libre").length;
  const suya = profes?.find((p) => p.id === clase.profeId)?.duena;
  // Al cargar una falta que da recuperación, queda abierto el panel de esa falta.
  const trasFalta = (lugar: string) => () => setAbierto(duena ? `buscar-${lugar}` : null);
  return (
    <>
      {clase.cambiable && <p className="ayuda">Tocá a una alumna para cargar su falta{duena && sinEmpezar && ", o un lugar libre para ocuparlo"}.</p>}
      {avisar && <Avisales clase={clase} />}
      <ul className="lista-camas">
        {!avisar && clase.camas.map((k, i) => {
          const libre = k.estado === "libre";
          // Una clase cancelada no tiene lugares para ofrecer.
          if (libre && clase.cancelada) return null;
          const clave = libre ? `ocupar-${i}` : `falta-${k.lugar}`;
          const quien = (
            <>
              <span className={`numero ${k.estado}`}>{i + 1}</span>
              <span className="quien">
                <strong>{libre ? "Libre" : k.nombre}</strong>
                {k.estado === "recupera" && <small>Recupera una clase</small>}
                {k.estado === "plan" && <small>Reservó con su plan del mes</small>}
                {k.estado === "suelta" && <small>Usa una clase suelta</small>}
                {duena && k.estado === "fija" && <small>Turno fijo</small>}
                {libre && k.falta && <small>Falta {k.falta}</small>}
                {libre && k.fijo !== undefined && <small>{k.fijo ? `Sin alumna fija: la podés dar ${k.mitad ? `la ${SEMANAS[k.mitad]}` : "todas las semanas"}` : "Solo ese día: tiene alumna fija"}</small>}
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
                    <OcuparLugar clase={clase.id} cuando={`${diaSemana(clase.fecha).toLowerCase()} ${diaYMes(clase.fecha)} a las ${clase.hora}`} cama={i + 1} alHacer={() => setAbierto(null)} />
                  ) : (
                    <>
                      <FormFalta clase={clase} lugar={k.lugar} nombre={k.nombre} alCargar={trasFalta(k.lugar)} />
                      {duena && sinEmpezar && k.estado !== "fija" && (
                        <Accion
                          accion={quitarRecuperacion}
                          ocultos={k.estado === "plan" || k.estado === "suelta" ? { lugar: k.lugar, [k.estado]: "si" } : { lugar: k.lugar }}
                          boton={<>Sacar de esta clase<span className="oculto"> a {k.nombre}</span></>}
                          confirmar="Sí, sacarla de esta clase"
                        >
                          <p>{k.estado === "plan" ? "La clase vuelve a su plan del mes." : k.estado === "suelta" ? "Le queda para usar otro día." : "Su recuperación sigue disponible."}</p>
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
                    <small>{f.cubierta ? "Ese día otra ya tenía su lugar" : f.avisada ? `Avisó el ${cuando(f.avisada)}` : "No avisó"}</small>
                    {duena && !f.cubierta && f.aTiempo !== null && <small>{f.aTiempo ? "A tiempo" : clase.cancelada ? "Tarde" : "Tarde: no la recupera"}</small>}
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
            <Accion key="profe" accion={cambiarProfe} ocultos={{ clase: clase.id, antes: clase.profeId }} boton="Guardar profe">
              <label>
                Cambiar la profe de esta fecha
                <select key={clase.profeId} name="profe" defaultValue={clase.profeId}>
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
            <Accion key="cancelar" accion={cancelarClase} ocultos={{ clase: clase.id, ...(suya ? {} : { profe: clase.profe }) }} boton="Cancelar esta clase" confirmar="Sí, cancelar la clase">
              <p>Cada alumna fija gana una clase para recuperar, y quien venía a recuperar no la pierde. A quien reservó con su plan del mes, no se le cuenta.</p>
              {anotadas > 0 && <p>{anotadas === 1 ? "Hay 1 alumna anotada. Si tiene cuenta, le queda en sus avisos. Después te damos el mensaje para escribirle." : `Hay ${anotadas} alumnas anotadas. A las que tienen cuenta les queda en sus avisos. Después te damos el mensaje para escribirle a cada una.`}</p>}
              <Motivo />
            </Accion>
          )}
          {clase.cancelada && !clase.empezo && !clase.reabrible && <p>Este horario se dio de baja, así que la clase no se puede volver a abrir.</p>}
          {clase.reabrible && !clase.empezo && (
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
  inicial,
  children,
  ...props
}: { clase: Clase; duena: boolean; profes?: Profe[]; /** Lo que se ve desplegado al abrir. */ inicial?: string } & React.ComponentProps<"button">) {
  return (
    <Detalle
      {...props}
      id={`detalle-${clase.id}-${inicial ?? ""}`}
      perezoso
      titulo={
        <>
          {diaSemana(clase.fecha)} {fecha(clase.fecha, { day: "numeric" })}, {clase.hora}
        </>
      }
      subtitulo={
        <>
          Con {clase.profe}.{" "}
          {clase.cancelada ? `Cancelada: ${clase.cancelada}` : comoEsta(clase)}
        </>
      }
      contenido={<Contenido clase={clase} duena={duena} profes={profes} inicial={inicial} />}
    >
      {children}
    </Detalle>
  );
}
