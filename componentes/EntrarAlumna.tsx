"use client";
import { useActionState, useEffect, useState } from "react";
import { usarInvitacion, verInvitacion } from "@/lib/acciones-alumna";
import { ingresar } from "./FormularioIngreso";

type Invitacion = Awaited<ReturnType<typeof verInvitacion>>;

export function EntrarAlumna() {
  const [inv, setInv] = useState<Invitacion | null>(null);
  useEffect(() => {
    verInvitacion(location.hash.slice(1)).then(setInv, () => setInv({ error: "No pudimos conectarnos. Probá de nuevo." }));
  }, []);
  // La invitación ya se usó, pero no se pudo entrar: repetirla diría que no sirve.
  const [lista, setLista] = useState(false);
  // Lo escrito vuelve al formulario: React lo vacía al terminar.
  const [escrito, setEscrito] = useState({ email: "", password: "", vez: 0 });
  const [error, crear, creando] = useActionState(async (_: string, d: FormData) => {
    setEscrito((e) => ({ email: String(d.get("email") ?? ""), password: String(d.get("password")), vez: e.vez + 1 }));
    const r = await usarInvitacion(location.hash.slice(1), String(d.get("email") ?? ""), String(d.get("password"))).catch(() => null);
    if (!r) return "No pudimos confirmar si tu cuenta quedó lista. Probá de nuevo y, si la invitación ya no sirve, tocá «Ya tengo cuenta» y entrá con ese mail y esa contraseña.";
    if ("error" in r) return r.error;
    d.set("email", r.mail);
    const falla = await ingresar("", d);
    if (falla) setLista(true);
    return falla;
  }, "");
  if (lista)
    return (
      <>
        <h1>Tu cuenta ya está lista</h1>
        <p role="status">No pudimos abrirla ahora. Ingresá con tu mail y la contraseña que elegiste.</p>
        <a className="boton" href="/ingresar">
          Ingresar
        </a>
      </>
    );
  if (!inv) return <p role="status">Buscando tu invitación</p>;
  if ("error" in inv)
    return (
      <>
        <h1>No pudimos usar la invitación</h1>
        <p role="alert">{inv.error}</p>
        <a className="boton suave" href="/ingresar">
          Ya tengo cuenta
        </a>
      </>
    );
  return (
    <>
      <h1>{inv.mail ? "Elegí otra contraseña" : `Hola, ${inv.nombre.split(" ")[0]}. Creá tu cuenta`}</h1>
      <p>{inv.mail ? `Para entrar a ${inv.estudio} con ${inv.mail}.` : `Con ella vas a ver tus clases en ${inv.estudio}, avisar si no podés ir y elegir cuándo recuperar.`}</p>
      {!inv.mail && <p>¿No sos {inv.nombre.replace(/\.$/, "")}? No crees la cuenta: pedile tu enlace a tu estudio.</p>}
      <form action={crear} className="formulario" key={escrito.vez}>
        {!inv.mail && (
          <label>
            Tu mail
            <input name="email" type="email" autoComplete="username" maxLength={200} required defaultValue={escrito.email} />
          </label>
        )}
        <label>
          Contraseña, de 8 caracteres o más
          <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required defaultValue={escrito.password} />
        </label>
        <p role="alert">{error}</p>
        <button className="boton" disabled={creando}>
          {creando ? "Guardando" : inv.mail ? "Guardar y entrar" : "Crear mi cuenta"}
        </button>
      </form>
      <a className="enlace" href="/ingresar">
        Ya tengo cuenta
      </a>
    </>
  );
}
