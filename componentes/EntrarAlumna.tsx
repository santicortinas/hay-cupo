"use client";
import { startTransition, useActionState } from "react";
import { entrarAlumna } from "@/lib/acciones-alumna";

export function EntrarAlumna() {
  const [resultado, entrar, entrando] = useActionState(entrarAlumna, null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const datos = new FormData();
        datos.set("clave", location.hash.slice(1));
        startTransition(() => entrar(datos));
      }}
    >
      <p role="alert">{resultado?.error}</p>
      <button className="boton" disabled={entrando}>
        {entrando ? "Entrando" : "Entrar"}
      </button>
    </form>
  );
}
