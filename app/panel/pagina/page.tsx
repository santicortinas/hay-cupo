import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Accion } from "@/componentes/Accion";
import { Avisos } from "@/componentes/Avisos";
import { SubirLogo } from "@/componentes/SubirLogo";
import { guardarPagina } from "@/lib/acciones";
import { leerMiPagina } from "@/lib/consultas";
import { exigirDuena } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Página pública" };

export default async function EditarPagina() {
  const { usuarioId } = await exigirDuena();
  const p = await leerMiPagina(usuarioId);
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
          <section className="seccion" aria-label="Datos de la página">
            <Accion accion={guardarPagina} boton="Guardar página">
              <p>El nombre y los horarios salen solos de tu estudio. No se muestran alumnas, profes ni camas.</p>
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
            </Accion>
          </section>
          <section className="seccion" aria-labelledby="t-logo">
            <h2 id="t-logo">Logo</h2>
            <p>Lo ven vos, tus profes y tus alumnas arriba de cada pantalla, y quien entre a tu página.</p>
            <SubirLogo actual={p.logo ? `/${p.slug}/logo?v=${p.logo}` : null} />
          </section>
        </Avisos>
      </div>
    </ViewTransition>
  );
}
