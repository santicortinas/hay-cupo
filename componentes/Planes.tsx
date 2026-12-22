import { activarPlan, guardarPlan } from "@/lib/acciones";
import { enPesos, pesos, type PlanEstudio } from "@/lib/formato";
import { Accion } from "./Accion";

const cuantas = (n: number) => (n === 1 ? "1 alumna" : `${n} alumnas`);

function Campos({ p }: { p?: PlanEstudio }) {
  return (
    <>
      <label>
        Nombre
        <input name="nombre" maxLength={60} autoComplete="off" defaultValue={p?.nombre} required />
      </label>
      <label>
        Descripción (opcional)
        <input name="descripcion" maxLength={200} autoComplete="off" defaultValue={p?.descripcion ?? ""} />
      </label>
      <label>
        Veces por semana
        <input name="veces" type="number" inputMode="numeric" min={1} max={7} defaultValue={p?.veces} required />
      </label>
      <label>
        Precio por mes
        <input name="precio" inputMode="numeric" autoComplete="off" defaultValue={p && enPesos(p.precio)} required />
      </label>
    </>
  );
}

export function Planes({ planes }: { planes: PlanEstudio[] }) {
  return (
    <section className="seccion" aria-labelledby="t-planes">
      <h2 id="t-planes">Planes</h2>
      <p>Lo que ofrecés y cuánto sale por mes. A cada alumna le elegís el suyo en Alumnas.</p>
      {planes.map((p) => (
        <details key={p.id} className="plegable plan">
          <summary>
            <span className="quien">
              <strong>{p.nombre}</strong>
              <small>
                {pesos(p.precio)}. {p.activo ? cuantas(p.alumnas) : `Ya no se ofrece, ${cuantas(p.alumnas)}`}
              </small>
            </span>
            <span className="editar">Editar</span>
          </summary>
          <Accion accion={guardarPlan} ocultos={{ plan: p.id }} boton="Guardar plan">
            <Campos p={p} />
            {p.alumnas > 0 && (
              <p>
                Si cambiás el precio, le cambia a {cuantas(p.alumnas)} en las cuotas que crees desde ahora. Las que ya están creadas quedan igual.
              </p>
            )}
          </Accion>
          {p.activo ? (
            <Accion key="dejar" accion={activarPlan} ocultos={{ plan: p.id }} boton={<>Dejar de ofrecer<span className="oculto"> {p.nombre}</span></>} confirmar="Sí, dejar de ofrecerlo">
              <p>No se lo vas a poder dar a otras alumnas. Quienes ya lo tienen siguen igual.</p>
            </Accion>
          ) : (
            <Accion key="volver" accion={activarPlan} ocultos={{ plan: p.id, activo: "si" }} boton={<>Volver a ofrecer<span className="oculto"> {p.nombre}</span></>} />
          )}
        </details>
      ))}
      <details className="plegable" open={!planes.length}>
        <summary className="boton suave">Agregar plan</summary>
        <Accion accion={guardarPlan} boton="Agregar" limpiar>
          <Campos />
        </Accion>
      </details>
    </section>
  );
}
