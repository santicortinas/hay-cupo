import type { Metadata } from "next";
import { ViewTransition } from "react";
import { Accion } from "@/componentes/Accion";
import { Avisos } from "@/componentes/Avisos";
import { agregarNovedad, guardarQueLlevar, quitarNovedad } from "@/lib/acciones";
import { leerParaAlumnas } from "@/lib/consultas";
import { diaYMes, PUNTAJES } from "@/lib/formato";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Novedades y opiniones" };

export default async function Novedades() {
  const { usuarioId } = await exigirDuena();
  const { hoy, enDosSemanas, queLlevar, novedades, opiniones } = await leerParaAlumnas(usuarioId);
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo">
          <h1>Novedades y opiniones</h1>
        </header>
        <Avisos>
          <section className="seccion" aria-labelledby="t-novedades">
            <h2 id="t-novedades">Novedades</h2>
            <p>Las ven todas las alumnas con cuenta al abrir su app. No les llega un aviso al celular.</p>
            {novedades.length > 0 && (
              <ul className="historial">
                {novedades.map((n) => (
                  <li key={n.id}>
                    <span className="con-saltos">
                      {n.texto}
                      <small>{n.hasta < hoy ? "Ya no se muestra" : `Se muestra hasta el ${diaYMes(n.hasta)}`}</small>
                    </span>
                    <Accion accion={quitarNovedad} ocultos={{ id: n.id }} boton="Quitar" confirmar="Sí, quitarla" />
                  </li>
                ))}
              </ul>
            )}
            <Accion accion={agregarNovedad} boton="Publicar novedad" limpiar>
              <label>
                Novedad
                <textarea name="texto" rows={3} maxLength={300} required placeholder="Por ejemplo, el viernes cerramos a las 18" />
              </label>
              <label>
                Mostrarla hasta
                <input name="hasta" type="date" min={hoy} defaultValue={enDosSemanas} required />
              </label>
            </Accion>
          </section>
          <section className="seccion" aria-labelledby="t-llevar">
            <h2 id="t-llevar">Qué llevar a clase</h2>
            <Accion accion={guardarQueLlevar} ocultos={{ antes: queLlevar ?? "" }} boton="Guardar">
              <label>
                Lo ven en el detalle de cada clase
                <textarea key={queLlevar} name="texto" rows={3} maxLength={300} defaultValue={queLlevar ?? ""} placeholder="Por ejemplo, medias antideslizantes y agua" />
              </label>
            </Accion>
          </section>
          <section className="seccion" aria-labelledby="t-opiniones">
            <h2 id="t-opiniones">Opiniones</h2>
            <p>Las ves solo vos. Las profes no.</p>
            {opiniones.length === 0 ? (
              <p>Todavía no hay. Después de cada clase, la alumna puede contar cómo estuvo.</p>
            ) : (
              <ul className="historial">
                {opiniones.map((o) => (
                  <li key={o.id}>
                    <span className="con-saltos">
                      <strong>{PUNTAJES[o.puntaje - 1]}</strong>
                      {o.texto && <span className="dijo">{o.texto}</span>}
                      <small>{o.alumna}, clase del {diaYMes(o.fecha)}, {o.hora}, con {o.profe}</small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </Avisos>
      </div>
    </ViewTransition>
  );
}
