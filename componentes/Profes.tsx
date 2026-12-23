"use client";
import { useEffect, useRef, useState } from "react";
import { agregarProfe, claveNueva, sacarProfe } from "@/lib/profes";
import type { Profe } from "@/lib/formato";
import { Accion } from "./Accion";

type Clave = { para?: string; mail?: string; clave: string };

// La contraseña vive solo acá, en memoria: no se guarda en ningún lado y se pierde al recargar.
function ClaveNueva({ c, cerrar }: { c: Clave; cerrar: () => void }) {
  const caja = useRef<HTMLDivElement>(null);
  const [copiada, setCopiada] = useState("");
  useEffect(() => caja.current?.focus(), []);
  const copiar = async () => {
    try {
      // Sin https el navegador no deja copiar.
      await navigator.clipboard.writeText(c.clave);
      setCopiada("Copiada.");
    } catch {
      setCopiada("No pudimos copiarla. Seleccionala y copiala a mano.");
    }
  };
  return (
    <div className="clave-nueva" ref={caja} tabIndex={-1}>
      {c.para && <p>Contraseña nueva de {c.para}</p>}
      {c.mail && <p>Mail: {c.mail}</p>}
      <code>{c.clave}</code>
      <p>Pasásela a la profe. No la vamos a volver a mostrar.</p>
      <div className="botones">
        <button type="button" className="boton" onClick={copiar}>
          Copiar
        </button>
        <button type="button" className="boton suave" onClick={cerrar}>
          Ya la anoté
        </button>
      </div>
      <p role="status">{copiada}</p>
    </div>
  );
}

export function Profes({ profes }: { profes: Profe[] }) {
  const [clave, setClave] = useState<Clave | null>(null);
  return (
    <>
      {clave && <ClaveNueva c={clave} cerrar={() => setClave(null)} />}
      {profes.length === 0 && <p>Todavía no agregaste profes.</p>}
      <ul className="profes">
        {profes.map((p) => (
          <li key={p.id}>
            <span className="quien">
              <strong>{p.nombre}</strong>
              {p.provisoria && <small>Todavía usa la contraseña provisoria</small>}
            </span>
            <div className="botones">
              <Accion
                accion={(antes, d) => {
                  // Si falla, no queda a la vista la de otra profe.
                  setClave(null);
                  return claveNueva(antes, d);
                }}
                ocultos={{ profe: p.id }}
                boton={<>Darle una contraseña nueva<span className="oculto"> a {p.nombre}</span></>}
                confirmar="Sí, darle una contraseña nueva"
                onHecho={(r) => r.clave && setClave({ para: p.nombre, ...r.clave })}
              >
                <p>La contraseña anterior deja de servir.</p>
              </Accion>
              <Accion
                accion={sacarProfe}
                ocultos={{ profe: p.id }}
                boton={<>Sacar del estudio<span className="oculto"> a {p.nombre}</span></>}
                confirmar="Sí, sacar del estudio"
              >
                <p>Deja de poder ingresar. Las clases que ya dio quedan con su nombre.</p>
              </Accion>
            </div>
          </li>
        ))}
      </ul>
      <Accion accion={agregarProfe} boton="Agregar profe" limpiar onHecho={(r) => r.clave && setClave(r.clave)}>
        <label>
          Nombre
          <input name="nombre" required maxLength={80} autoComplete="off" />
        </label>
        <label>
          Mail
          <input name="mail" type="email" required maxLength={200} autoComplete="off" />
        </label>
      </Accion>
    </>
  );
}
