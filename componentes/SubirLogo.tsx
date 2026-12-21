"use client";
import { guardarLogo } from "@/lib/acciones";
import type { Resultado } from "@/lib/formato";
import { Accion } from "./Accion";

const LADO = 400;

// Achica la imagen en el navegador: entra en los 200 KB y pierde datos ocultos, como el lugar donde se sacó la foto.
async function achicar(archivo: File) {
  const imagen = await createImageBitmap(archivo);
  const escala = Math.min(1, LADO / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(imagen.width * escala));
  lienzo.height = Math.max(1, Math.round(imagen.height * escala));
  lienzo.getContext("2d")!.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  return new Promise<Blob>((listo, error) => lienzo.toBlob((b) => (b ? listo(b) : error()), "image/webp", 0.9));
}

async function subir(antes: Resultado, datos: FormData) {
  try {
    datos.set("logo", await achicar(datos.get("logo") as File), "logo");
  } catch {
    return { error: "No pudimos abrir esa imagen. Probá con un PNG o un JPG." };
  }
  return guardarLogo(antes, datos);
}

export function SubirLogo({ actual }: { actual: string | null }) {
  return (
    <div className="acciones-clase">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {actual && <img className="logo" src={actual} alt="Tu logo" />}
      <Accion key="subir" accion={subir} boton={actual ? "Cambiar logo" : "Subir logo"} limpiar>
        <label>
          Imagen PNG, JPG o WebP
          <input name="logo" type="file" accept="image/png,image/jpeg,image/webp" required />
        </label>
      </Accion>
      {actual && <Accion key="quitar" accion={guardarLogo} boton="Quitar logo" confirmar="Sí, quitar el logo" />}
    </div>
  );
}
