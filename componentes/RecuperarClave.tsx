"use client";
import Link from "next/link";
import { startTransition, useActionState, type FormEvent } from "react";

// Van por las rutas de Better Auth y no por una acción, porque ahí se aplica el límite de intentos.
const pedir = (ruta: string, datos: object) =>
  fetch(`/api/auth/${ruta}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(datos) }).catch(() => null);
const falla = (r: Response | null) =>
  r?.status === 429 ? "Hubo demasiados intentos. Esperá un minuto y probá de nuevo." : "No pudimos conectarnos. Revisá tu internet y probá de nuevo.";

type Estado = { error?: string; listo?: boolean };
/** Se envía a mano para que, si hay un error, lo escrito no se borre. */
function useEnvio(hacer: (d: FormData) => Promise<Estado>) {
  const [estado, enviar, enviando] = useActionState(async (_: Estado, d: FormData) => hacer(d), {});
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    startTransition(() => enviar(datos));
  };
  return { estado, onSubmit, enviando };
}

export function PedirEnlace({ demo }: { demo: boolean }) {
  const { estado, onSubmit, enviando } = useEnvio(async (d) => {
    // En la demo el mail no sale de la pantalla.
    if (demo) return { listo: true };
    const r = await pedir("request-password-reset", { email: d.get("email") });
    return r?.ok ? { listo: true } : { error: r?.status === 400 ? "Revisá el mail." : falla(r) };
  });
  if (estado.listo)
    return (
      <p role="status" className="provisoria">
        {demo
          ? "En la demo no mandamos mails. En la app de un estudio, acá te llega un enlace para elegir una contraseña nueva."
          : "Si ese mail tiene una cuenta, te llega un enlace en unos minutos. Vence en 1 hora. Mirá también en correo no deseado."}
      </p>
    );
  return (
    <form onSubmit={onSubmit}>
      <label>
        Mail
        <input name="email" type="email" autoComplete="username" maxLength={200} required />
      </label>
      <p role="alert">{estado.error}</p>
      <button className="boton" disabled={enviando}>{enviando ? "Enviando" : "Mandarme el enlace"}</button>
    </form>
  );
}

export function ElegirClave({ token }: { token: string }) {
  const { estado, onSubmit, enviando } = useEnvio(async (d) => {
    const r = await pedir("reset-password", { newPassword: d.get("nueva"), token });
    if (r?.ok) return { listo: true };
    if (!r) return { error: "No pudimos confirmar si se cambió. Revisá tu internet y probá ingresar con la contraseña nueva." };
    return { error: r.status === 400 ? "El enlace venció o ya se usó. Pedí otro." : falla(r) };
  });
  if (estado.listo)
    return (
      <>
        <p role="status" className="provisoria">Cambiaste la contraseña. Cerramos tu sesión en todos los dispositivos.</p>
        <Link className="boton" href="/ingresar">Ingresar</Link>
      </>
    );
  return (
    <form onSubmit={onSubmit}>
      <label>
        Contraseña nueva, de 8 caracteres o más
        <input name="nueva" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      </label>
      <p role="alert">{estado.error}</p>
      <button className="boton" disabled={enviando}>{enviando ? "Guardando" : "Guardar contraseña"}</button>
    </form>
  );
}
