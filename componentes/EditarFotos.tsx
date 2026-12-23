"use client";
import { agregarFoto, fotoDePortada, quitarFoto } from "@/lib/acciones";
import type { Resultado } from "@/lib/formato";
import { achicar } from "@/lib/imagen";
import { Accion } from "./Accion";

async function subir(antes: Resultado, datos: FormData) {
  try {
    const original = datos.get("foto") as File;
    let foto = await achicar(original, 1600, "image/jpeg", 0.8);
    if (foto.size > 700 * 1024) foto = await achicar(original, 1200, "image/jpeg", 0.6);
    datos.set("foto", foto, "foto");
  } catch {
    return { error: "No pudimos abrir esa imagen. Probá con un PNG o un JPG." };
  }
  return agregarFoto(antes, datos);
}

export function EditarFotos({ slug, fotos }: { slug: string; fotos: string[] }) {
  return (
    <>
      {fotos.length > 0 && (
        <ul className="editar-fotos">
          {fotos.map((id, i) => (
            <li key={id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/${slug}/foto/${id}`} alt={`Foto ${i + 1}`} loading="lazy" />
              {i === 0 ? <p>Es la portada</p> : <Accion accion={fotoDePortada} ocultos={{ foto: id }} boton={<>Usar de portada<span className="oculto">, foto {i + 1}</span></>} />}
              <Accion accion={quitarFoto} ocultos={{ foto: id }} boton={<>Quitar<span className="oculto"> foto {i + 1}</span></>} confirmar="Sí, quitar la foto" />
            </li>
          ))}
        </ul>
      )}
      {fotos.length < 6 && (
        <Accion accion={subir} boton="Subir foto" limpiar>
          <label>
            Foto del estudio
            <input name="foto" type="file" accept="image/png,image/jpeg,image/webp" required />
          </label>
        </Accion>
      )}
    </>
  );
}
