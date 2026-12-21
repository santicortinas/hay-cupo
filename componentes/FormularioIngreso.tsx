"use client";
import { useActionState } from "react";

export async function ingresar(_: string, datos: FormData) {
  // Va por la ruta de Better Auth y no por una acción, porque ahí se aplica el límite de intentos.
  const r = await fetch("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: datos.get("email"), password: datos.get("password") }),
  }).catch(() => null);
  if (r?.ok) {
    location.assign("/panel/hoy");
    return "";
  }
  if (r?.status === 429) return "Hubo demasiados intentos. Esperá un minuto y probá de nuevo.";
  if (r && r.status < 500) return "El mail o la contraseña no coinciden. Revisalos y probá de nuevo.";
  return "No pudimos conectarnos. Revisá tu internet y probá de nuevo.";
}

export function FormularioIngreso() {
  const [error, accion, enviando] = useActionState(ingresar, "");
  return (
    <form action={accion}>
      <label>
        Mail
        <input name="email" type="email" autoComplete="username" required />
      </label>
      <label>
        Contraseña
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      <p role="alert">{error}</p>
      <button className="boton" disabled={enviando}>
        {enviando ? "Ingresando" : "Ingresar"}
      </button>
    </form>
  );
}
