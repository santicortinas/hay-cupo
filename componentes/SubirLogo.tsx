"use client";
import { guardarLogo } from "@/lib/acciones";
import type { Resultado } from "@/lib/formato";
import { achicar } from "@/lib/imagen";
import { Accion } from "./Accion";

async function subir(antes: Resultado, datos: FormData) {
  try {
    datos.set("logo", await achicar(datos.get("logo") as File, 400, "image/webp", 0.9), "logo");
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
