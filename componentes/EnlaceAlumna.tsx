"use client";
import { startTransition, useActionState, useState } from "react";
import { crearEnlace, quitarEnlace } from "@/lib/acciones";
import type { Alumna } from "@/lib/formato";
import { Accion } from "./Accion";

/** El enlace con el que la alumna entra a ver sus clases. */
export function EnlaceAlumna({ a }: { a: Alumna }) {
  const [resultado, crear, creando] = useActionState(crearEnlace, null);
  const [copiado, setCopiado] = useState(false);
  const enlace = resultado?.aviso;
  if (enlace && a.enlace) {
    const mensaje = `Hola ${a.nombre.split(" ")[0]}! Con este enlace podés ver tus clases, avisar si no venís y elegir cuándo recuperar. Es personal, no lo compartas: ${enlace}`;
    return (
      <div className="formulario">
        <p role="status">Enlace listo. Mandáselo ahora: por seguridad no lo volvemos a mostrar.</p>
        {a.telefono && (
          <a className="boton" href={`https://wa.me/${a.telefono.replace(/\D/g, "")}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer">
            Mandarlo por WhatsApp
          </a>
        )}
        <label>
          Enlace de {a.nombre}
          <input readOnly value={enlace} onFocus={(e) => e.target.select()} />
        </label>
        <button type="button" className="boton suave" onClick={() => navigator.clipboard.writeText(enlace).then(() => setCopiado(true), () => {})}>
          {copiado ? "Copiado" : "Copiar"}
        </button>
      </div>
    );
  }
  return (
    <>
      <p>Entra con un enlace personal, sin contraseña. Ve sus clases, avisa si no viene, elige cuándo recuperar y pone alertas en clases completas.</p>
      {a.enlace && <p>Ya tiene uno. Si lo perdió, hacé otro: el anterior deja de funcionar.</p>}
      <form
        className="formulario"
        onSubmit={(e) => {
          e.preventDefault();
          const datos = new FormData(e.currentTarget);
          startTransition(() => crear(datos));
        }}
      >
        <input type="hidden" name="alumna" value={a.id} />
        <p role="alert">{resultado?.error}</p>
        <button className="boton" disabled={creando}>
          {creando ? "Creando" : a.enlace ? "Hacer otro enlace" : "Crear enlace"}
        </button>
      </form>
      {a.enlace && (
        <Accion accion={quitarEnlace} ocultos={{ alumna: a.id }} boton="Anular enlace" confirmar="Sí, anular">
          <p>{a.nombre} deja de poder entrar. Sus clases no cambian.</p>
        </Accion>
      )}
    </>
  );
}
