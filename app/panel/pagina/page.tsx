import type { Metadata } from "next";
import Link from "next/link";
import { Fragment, ViewTransition } from "react";
import { Accion } from "@/componentes/Accion";
import { Ajuste } from "@/componentes/Ajuste";
import { Avisos } from "@/componentes/Avisos";
import { EditarFotos } from "@/componentes/EditarFotos";
import { SubirLogo } from "@/componentes/SubirLogo";
import { guardarPagina, guardarPregunta, guardarPrueba, mostrarLugares, quitarPregunta } from "@/lib/acciones";
import { leerMiPagina } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Página pública" };

export default async function EditarPagina() {
  const { usuarioId } = await exigirDuena();
  const p = await leerMiPagina(usuarioId);
  const antes = [p.publicada, p.descripcion ?? "", p.direccion ?? "", p.whatsapp ?? "", p.color, p.conPrecios].join("|");
  const antesPrueba = `${p.prueba}|${p.detalle ?? ""}`;
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo con-acciones">
          <div>
            <h1>Página pública</h1>
            <p>{p.publicada ? `Publicada en /${p.slug}` : "Sin publicar: solo la ves vos."}</p>
          </div>
          {p.existe && (
            <Link className="boton suave" href={`/${p.slug}`}>
              Ver la página
            </Link>
          )}
        </header>
        <Avisos>
          <div className="tarjeta-ajustes">
          <Ajuste titulo="Datos de la página" detalle={`${p.publicada ? "Publicada" : "Sin publicar"}, ${p.conPrecios ? "con" : "sin"} precios`} abierto={!p.existe}>
            <Accion accion={guardarPagina} ocultos={{ antes }} boton="Guardar página">
              <p>El nombre y los horarios salen solos de tu estudio: si agregás o cambiás un horario, la página se actualiza. No se muestran alumnas, profes ni camas.</p>
              <Fragment key={antes}>
              <label>
                Descripción
                <textarea name="descripcion" rows={4} maxLength={400} defaultValue={p.descripcion ?? ""} />
              </label>
              <label>
                Dirección
                <input name="direccion" maxLength={120} autoComplete="off" defaultValue={p.direccion ?? ""} />
              </label>
              <label>
                WhatsApp del estudio
                <input name="whatsapp" type="tel" autoComplete="off" defaultValue={p.whatsapp ?? ""} />
              </label>
              <label>
                Color, también para los botones de la app
                <input name="color" type="color" defaultValue={p.color} />
              </label>
              <label className="opcion">
                <input type="checkbox" name="precios" defaultChecked={p.conPrecios} />
                Mostrar los precios que cargué en Ajustes
              </label>
              <label className="opcion">
                <input type="checkbox" name="publicada" defaultChecked={p.publicada} />
                Publicar: la puede ver cualquiera
              </label>
              </Fragment>
            </Accion>
          </Ajuste>
          <Ajuste titulo="Clase de prueba" detalle={p.prueba ? "La ofrecés" : "No la ofrecés"}>
            <Accion accion={guardarPrueba} ocultos={{ antes: antesPrueba, ...(p.whatsapp ? {} : { sinWhatsapp: "si" }) }} boton="Guardar clase de prueba">
              <p>Quien visita tu página elige un horario y te escribe por WhatsApp. Vos le confirmás si hay lugar.</p>
              {!p.whatsapp && <p>Para que aparezca, primero cargá el WhatsApp en «Datos de la página».</p>}
              <Fragment key={antesPrueba}>
              <label className="opcion">
                <input type="checkbox" name="prueba" defaultChecked={p.prueba} />
                Ofrecer una clase de prueba
              </label>
              <label>
                Detalle, si querés
                <textarea name="detalle" rows={2} maxLength={160} placeholder="Por ejemplo, cuánto sale y cuánto dura" defaultValue={p.detalle ?? ""} />
              </label>
              </Fragment>
            </Accion>
          </Ajuste>
          <Ajuste titulo="Lugares libres" detalle={p.conLugares ? "Se ve dónde hay lugar" : "No se muestran"}>
            <Accion accion={mostrarLugares} ocultos={{ muestra: p.conLugares ? "no" : "si" }} prendido={p.conLugares} boton="Mostrar en qué horarios hay lugar" />
            <p>Quien entra ve los próximos 7 días, con los horarios con lugar en verde. Toca uno y te escribe por WhatsApp: no reserva nada.</p>
            <p>Nunca se ve cuántos lugares quedan ni quién va. Tené en cuenta que cualquiera puede ver qué horarios están completos.</p>
          </Ajuste>
          <Ajuste titulo="Fotos" detalle={p.fotos.length ? `${p.fotos.length} de 6` : "Sin fotos"}>
            <p>Hasta 6. Si se reconoce a una alumna, pedile permiso antes de subirla.</p>
            <EditarFotos slug={p.slug} fotos={p.fotos} />
          </Ajuste>
          <Ajuste titulo="Preguntas frecuentes" detalle={p.preguntas.length === 1 ? "1 cargada" : p.preguntas.length ? `${p.preguntas.length} cargadas` : "Ninguna"}>
            {p.preguntas.length > 0 && (
              <div className="tarjeta-ajustes interna">
                {p.preguntas.map((q) => (
                  <details key={q.id}>
                    <summary className="ajuste">
                      <span className="quien">
                        <strong>{q.pregunta}</strong>
                      </span>
                    </summary>
                    <div className="ajuste-abierto">
                      <Accion accion={guardarPregunta} ocultos={{ id: q.id, antes: `${q.pregunta}|${q.respuesta}` }} boton="Guardar cambios">
                        <Fragment key={`${q.pregunta}|${q.respuesta}`}>
                        <label>
                          Pregunta
                          <input name="pregunta" maxLength={120} autoComplete="off" required defaultValue={q.pregunta} />
                        </label>
                        <label>
                          Respuesta
                          <textarea name="respuesta" rows={3} maxLength={600} required defaultValue={q.respuesta} />
                        </label>
                        </Fragment>
                      </Accion>
                      <Accion accion={quitarPregunta} ocultos={{ id: q.id }} boton="Quitar" confirmar="Sí, quitar la pregunta" />
                    </div>
                  </details>
                ))}
              </div>
            )}
            <Accion accion={guardarPregunta} boton="Agregar pregunta" limpiar>
              <label>
                Pregunta nueva
                <input name="pregunta" maxLength={120} autoComplete="off" required placeholder="Por ejemplo, ¿qué tengo que llevar?" />
              </label>
              <label>
                Respuesta
                <textarea name="respuesta" rows={3} maxLength={600} required />
              </label>
            </Accion>
          </Ajuste>
          <Ajuste titulo="Logo" detalle={p.logo ? "Cargado" : "Sin logo"}>
            <p>Lo ven vos, tus profes y tus alumnas arriba de cada pantalla, y quien entre a tu página.</p>
            <SubirLogo actual={p.logo ? `/${p.slug}/logo?v=${p.logo}` : null} />
          </Ajuste>
          </div>
        </Avisos>
      </div>
    </ViewTransition>
  );
}
