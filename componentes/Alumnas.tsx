"use client";
import { useState } from "react";
import { borrarAlumna, cambiarVuelta, guardarAlumna, pausarAlumna } from "@/lib/acciones";
import { DIAS, diaYMes, type Alumna } from "@/lib/formato";
import { Accion } from "./Accion";
import { Avisos } from "./Avisos";
import { Detalle } from "./Detalle";

const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const textoHorarios = (a: Alumna) =>
  a.horarios.length ? a.horarios.map((h) => `${DIAS[h.dia - 1].slice(0, 3)} ${h.hora}`).join(", ") : "Sin horario fijo";

const textoPausa = (p: NonNullable<Alumna["pausa"]>) =>
  p.empezo ? `En pausa hasta el ${diaYMes(p.vuelve)}` : `Para el ${diaYMes(p.desde)}, vuelve el ${diaYMes(p.vuelve)}`;

function Datos({ a }: { a: Alumna }) {
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  return (
    <div className="acciones-clase">
      <Accion accion={guardarAlumna} ocultos={{ alumna: a.id }} boton="Guardar cambios">
        <label>
          Nombre
          <input name="nombre" defaultValue={a.nombre} required />
        </label>
        <label>
          Teléfono
          <input name="telefono" type="tel" defaultValue={a.telefono ?? ""} autoComplete="off" />
        </label>
      </Accion>
      {a.pausa ? (
        <Accion key="vuelta" accion={cambiarVuelta} ocultos={{ alumna: a.id }} boton="Cambiar la vuelta">
          <p>Para terminar la pausa hoy, elegí la fecha de hoy.</p>
          <label>
            Vuelve el
            <input name="vuelve" type="date" min={hoy} defaultValue={a.pausa.vuelve} required />
          </label>
        </Accion>
      ) : (
        <Accion key="pausar" accion={pausarAlumna} ocultos={{ alumna: a.id }} boton="Pausar">
          <p>Sus camas quedan libres esas fechas, conserva su horario y no pierde días para recuperar.</p>
          <label>
            Para desde
            <input name="desde" type="date" min={hoy} required />
          </label>
          <label>
            Vuelve el
            <input name="vuelve" type="date" min={hoy} required />
          </label>
        </Accion>
      )}
      <Accion key="borrar" accion={borrarAlumna} ocultos={{ alumna: a.id }} boton="Borrar alumna" confirmar="Sí, borrar">
        <p>
          Se borran su teléfono, su horario y lo que tenía para recuperar. Su nombre queda en las clases a las que ya vino y en sus
          cuotas. Lo que ya debe sigue en Cuotas.
        </p>
      </Accion>
    </div>
  );
}

export function Alumnas({ alumnas }: { alumnas: Alumna[] }) {
  const [buscar, setBuscar] = useState("");
  const vistas = alumnas.filter((a) => sinTildes(a.nombre).includes(sinTildes(buscar.trim())));
  return (
    <Avisos>
      <div className="titulo con-acciones">
        <h1>Alumnas</h1>
        <Detalle
          id="alumna-nueva"
          titulo="Agregar alumna"
          perezoso
          className="boton"
          contenido={
            <Accion accion={guardarAlumna} boton="Guardar alumna" limpiar>
              <label>
                Nombre
                <input name="nombre" required />
              </label>
              <label>
                Teléfono (opcional)
                <input name="telefono" type="tel" autoComplete="off" />
              </label>
            </Accion>
          }
        >
          Agregar alumna
        </Detalle>
      </div>
      <div className="formulario buscador">
        <label>
          Buscar por nombre
          <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} autoComplete="off" />
        </label>
      </div>
      {vistas.length === 0 && (
        <div className="vacio">
          <h2>{alumnas.length ? "Ninguna alumna se llama así" : "Todavía no hay alumnas"}</h2>
        </div>
      )}
      <ul className="alumnas">
        {vistas.map((a) => (
          <li key={a.id}>
            <Detalle
              id={`alumna-${a.id}`}
              titulo={a.nombre}
              subtitulo={textoHorarios(a)}
              perezoso
              className="fila"
              contenido={<Datos a={a} />}
            >
              <strong>{a.nombre}</strong>
              <small>{textoHorarios(a)}</small>
              {a.pausa && <small>{textoPausa(a.pausa)}</small>}
            </Detalle>
          </li>
        ))}
      </ul>
    </Avisos>
  );
}
