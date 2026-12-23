"use client";
import { guardarFicha } from "@/lib/acciones";
import type { Profe, Resultado } from "@/lib/formato";
import { achicar } from "@/lib/imagen";
import { Accion } from "./Accion";

async function subir(antes: Resultado, datos: FormData) {
  const foto = datos.get("foto");
  if (foto && typeof foto !== "string" && foto.size) {
    try {
      datos.set("foto", await achicar(foto, 400, "image/jpeg", 0.8), "foto");
    } catch {
      return { error: "No pudimos abrir esa imagen. Probá con un PNG o un JPG." };
    }
  } else datos.delete("foto");
  return guardarFicha(antes, datos);
}

/** La foto y la frase que ven las alumnas en el detalle de cada clase. */
export function FichaProfe({ p }: { p: Profe }) {
  return (
    <div className="ficha-profe-editar">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.foto && <img src={`/api/profe/${p.id}?v=${p.foto}`} alt={`Foto de ${p.nombre}`} />}
      <Accion accion={subir} ocultos={{ profe: p.id, antes: p.frase ?? "" }} boton="Guardar presentación">
        <label>
          Una frase (opcional)
          <textarea name="frase" rows={2} maxLength={160} placeholder="Por ejemplo, cómo son las clases" defaultValue={p.frase ?? ""} />
        </label>
        <label>
          {p.foto ? "Cambiar la foto" : "Foto"} (opcional)
          <input name="foto" type="file" accept="image/png,image/jpeg,image/webp" />
        </label>
        {p.foto && (
          <label className="opcion">
            <input type="checkbox" name="quitar" value="si" />
            Quitar la foto
          </label>
        )}
      </Accion>
    </div>
  );
}
