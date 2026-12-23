"use client";
import { startTransition, use, useActionState, useRef } from "react";
import { clavePropia } from "@/lib/acciones";
import { Avisar } from "./Avisos";

export function CambiarClave({ alumna, demo }: { alumna?: boolean; demo?: boolean }) {
  const avisar = use(Avisar);
  const form = useRef<HTMLFormElement>(null);
  const [error, enviar, enviando] = useActionState(async (_: string, datos: FormData) => {
    avisar("");
    const nueva = String(datos.get("nueva"));
    if (nueva.length < 8) return "La contraseña nueva tiene que tener al menos 8 caracteres.";
    if (nueva === datos.get("actual")) return "La contraseña nueva tiene que ser distinta de la actual.";
    if (demo) return "En la demo no se puede cambiar: la comparten todas las visitas.";
    // Va por la ruta de Better Auth y no por una acción, porque ahí se aplica el límite de intentos.
    const r = await fetch("/api/auth/change-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ currentPassword: datos.get("actual"), newPassword: nueva, revokeOtherSessions: true }),
    }).catch(() => null);
    if (r?.ok) {
      // Solo las profes empiezan con una provisoria.
      if (!alumna) await clavePropia();
      form.current?.reset();
      avisar("Cambiaste la contraseña.");
      return "";
    }
    if (r?.status === 429) return "Hubo demasiados intentos. Esperá un minuto y probá de nuevo.";
    // La sesión venció: no es que la contraseña esté mal.
    if (r?.status === 401) {
      location.assign("/ingresar?vencida");
      return "";
    }
    if (r && r.status < 500) return "La contraseña actual no es esa.";
    if (!r) return "No pudimos confirmar si se cambió. Revisá tu internet y, si la actual ya no sirve, probá con la nueva.";
    return "No pudimos conectarnos. Revisá tu internet y probá de nuevo.";
  }, "");
  return (
    <form
      ref={form}
      className="formulario"
      onSubmit={(e) => {
        e.preventDefault();
        const datos = new FormData(e.currentTarget);
        startTransition(() => enviar(datos));
      }}
    >
      <label>
        Contraseña actual
        <input name="actual" type="password" autoComplete="current-password" required />
      </label>
      <label>
        Contraseña nueva
        <input name="nueva" type="password" autoComplete="new-password" minLength={8} required />
      </label>
      <p role="alert">{error}</p>
      <button className="boton" disabled={enviando}>
        {enviando ? "Guardando" : "Cambiar contraseña"}
      </button>
    </form>
  );
}
