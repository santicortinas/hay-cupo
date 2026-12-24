import { Fragment } from "react";
import { activarPlan, guardarPlan, mostrarPlan } from "@/lib/acciones";
import { enDias, enPesos, fecha, fechaDe, nombrePlan, pesos, tipoDe, type PlanEstudio, type TipoPlan } from "@/lib/formato";
import { Accion } from "./Accion";
import { Cantidad } from "./Cantidad";
import { AvisarPrecio, PrecioPlan } from "./PrecioPlan";

const cuantas = (n: number) => (n === 1 ? "1 alumna" : `${n} alumnas`);

const TIPOS: { tipo: TipoPlan; titulo: string; que: string; etiqueta: string; opciones: number[]; max: number }[] = [
  { tipo: "semana", titulo: "Por semana", que: "Tiene su turno fijo, por ejemplo todos los lunes a las 16:00, y paga todos los meses.", etiqueta: "Veces por semana", opciones: [1, 2, 3], max: 7 },
  { tipo: "mes", titulo: "Por mes", que: "Paga todos los meses y reserva donde haya lugar. Las que no usa se pierden al terminar el mes.", etiqueta: "Clases por mes", opciones: [4, 8, 12], max: 60 },
  { tipo: "sueltas", titulo: "Clases sueltas", que: "Paga una sola vez y las usa cuando quiere, hasta que vencen. Se pueden sumar a cualquier plan.", etiqueta: "Cuántas clases", opciones: [1, 2, 3, 4, 5], max: 60 },
  { tipo: "libre", titulo: "Pase libre", que: "Paga todos los meses y reserva todas las que quiera, donde haya lugar.", etiqueta: "", opciones: [], max: 0 },
];

/** Lo que muestra la pantalla: si al guardar ya es otra cosa, la base no lo pisa (sin_cambios). */
const antes = (p: PlanEstudio) => [p.nombre, p.descripcion ?? "", p.veces ?? "", p.clases ?? "", p.precio, p.sueltas ?? "", p.dias ?? "", p.nuevo ? `${p.nuevo.precio} ${p.nuevo.desde}` : ""].join("|");

function Campos({ t, p }: { t: (typeof TIPOS)[number]; p?: PlanEstudio }) {
  return (
    <>
      {t.max > 0 && <Cantidad etiqueta={t.etiqueta} opciones={t.opciones} max={t.max} inicial={p?.veces ?? p?.clases ?? p?.sueltas ?? undefined} />}
      {p && !p.sueltas && p.alumnas > 0 ? <PrecioPlan p={p} hoy={fechaDe(new Date().getTime())} /> : (
        <label>
          {t.tipo === "sueltas" ? "Precio" : "Precio por mes"}
          <input name="precio" inputMode="numeric" autoComplete="off" defaultValue={p && enPesos(p.precio)} required />
        </label>
      )}
      {t.tipo === "sueltas" && (
        <label>
          Días para usarlas
          <input name="dias" type="number" inputMode="numeric" min={1} max={365} defaultValue={p?.dias ?? 30} required />
        </label>
      )}
      <label>
        {p ? "Nombre" : "Nombre (opcional)"}
        <input name="nombre" maxLength={60} autoComplete="off" defaultValue={p?.nombre} required={!!p} />
      </label>
      <label>
        Descripción (opcional)
        <input name="descripcion" maxLength={200} autoComplete="off" defaultValue={p?.descripcion ?? ""} />
      </label>
    </>
  );
}

function Fila({ t, p }: { t: (typeof TIPOS)[number]; p: PlanEstudio }) {
  return (
    <li>
      <details className="plegable">
        <summary>
          <span className="quien">
            <strong>{p.nombre}</strong>
            <small>
              {pesos(p.precio)}
              {p.dias ? `. Vencen a los ${enDias(p.dias)}` : ` por mes. ${cuantas(p.alumnas)}`}
              {!p.activo && ". Ya no se ofrece"}
            </small>
            {p.nuevo && <small><strong>Desde {fecha(p.nuevo.desde, { month: "long" })}: {pesos(p.nuevo.precio)}</strong></small>}
          </span>
        </summary>
        <Accion accion={guardarPlan} ocultos={{ plan: p.id, tipo: t.tipo, antes: antes(p), automatico: nombrePlan(t.tipo, p.veces ?? p.clases ?? p.sueltas ?? 0) }} boton="Guardar plan">
          <Fragment key={antes(p)}>
            <Campos t={t} p={p} />
          </Fragment>
          {p.sueltas ? <p>Lo que ya vendiste queda igual.</p> : p.alumnas > 0 && t.tipo === "mes" && <p>Si cambiás la cantidad de clases, vale también para este mes.</p>}
        </Accion>
        {p.activo ? (
          <Accion key="dejar" accion={activarPlan} ocultos={{ plan: p.id }} boton={<>Dejar de ofrecer<span className="oculto"> {p.nombre}</span></>} confirmar="Sí, dejar de ofrecerlo">
            <p>No se lo vas a poder dar a otras alumnas. Quienes ya lo tienen siguen igual.</p>
          </Accion>
        ) : (
          <Accion key="volver" accion={activarPlan} ocultos={{ plan: p.id, activo: "si" }} boton={<>Volver a ofrecer<span className="oculto"> {p.nombre}</span></>} />
        )}
      </details>
      {p.activo && (
        <Accion accion={mostrarPlan} ocultos={{ plan: p.id, ver: p.visible ? "no" : "si" }} prendido={p.visible} boton={<>La ven<span className="oculto"> las alumnas: {p.nombre}</span></>} />
      )}
      <AvisarPrecio p={p} />
    </li>
  );
}

export function Planes({ planes }: { planes: PlanEstudio[] }) {
  const usados = TIPOS.filter((t) => planes.some((p) => tipoDe(p) === t.tipo));
  const otros = TIPOS.filter((t) => !usados.includes(t));
  return (
    <div className="columnas">
        {usados.map((t) => {
          const suyos = planes.filter((p) => tipoDe(p) === t.tipo);
          return (
            <section key={t.tipo} className="seccion tipo-plan" aria-label={t.titulo}>
              <h2>{t.titulo}</h2>
              {t.tipo !== "libre" && <Agregar key={suyos.length} t={t} />}
              <p className="nota">{t.que}</p>
              <ul className="planes">{suyos.map((p) => <Fila key={p.id} t={t} p={p} />)}</ul>
            </section>
          );
        })}
      {otros.length > 0 && (
        <section className="seccion" aria-labelledby="t-otros">
          <h2 id="t-otros">{usados.length ? "Otros tipos que podés ofrecer" : "Qué planes podés ofrecer"}</h2>
          {otros.map((t) => (
            <section key={t.tipo} className="tipo-plan sin-usar" aria-label={t.titulo}>
              <h3>{t.titulo}</h3>
              <Agregar t={t} />
              <p className="nota">{t.que}</p>
            </section>
          ))}
        </section>
      )}
    </div>
  );
}

function Agregar({ t }: { t: (typeof TIPOS)[number] }) {
  return (
    <details className="plegable">
      <summary className="boton suave">Agregar<span className="oculto"> {t.titulo.toLowerCase()}</span></summary>
      <Accion accion={guardarPlan} ocultos={{ tipo: t.tipo }} boton="Agregar plan" limpiar>
        <Campos t={t} />
      </Accion>
    </details>
  );
}
