"use client";
import { unstable_rethrow } from "next/navigation";
import { startTransition, useActionState } from "react";
import { crearInvitacion, quitarAcceso } from "@/lib/acciones";
import type { Alumna, Resultado } from "@/lib/formato";
import { Accion } from "./Accion";
import { Copiar } from "./Copiar";

/** La invitación con la que la alumna crea su cuenta. */
export function EnlaceAlumna({ a }: { a: Alumna }) {
  const [resultado, crear, creando] = useActionState(async (antes: Resultado, datos: FormData): Promise<Resultado> => {
    try {
      return await crearInvitacion(antes, datos);
    } catch (error) {
      unstable_rethrow(error);
      return { error: "No pudimos crear la invitación. Revisá tu conexión y probá de nuevo." };
    }
  }, null);
  const enlace = resultado?.aviso;
  if (enlace && a.invitada) {
    const para = a.cuenta ? "Con este enlace elegís una contraseña nueva." : "Creá tu cuenta para ver tus clases, avisar si no venís y elegir cuándo recuperar.";
    const mensaje = `Hola ${a.nombre.split(" ")[0]}! ${para} Este enlace es solo tuyo, no lo compartas: ${enlace}`;
    return (
      <div className="formulario">
        <p role="status">La invitación de {a.nombre} está lista. Mandásela ahora: por seguridad no la volvemos a mostrar. Sirve una sola vez y vence en 30 días.</p>
        <p><strong>Es solo para {a.nombre}.</strong> Si se la mandás a otra, esa persona entra como si fuera ella.</p>
        {a.telefono && (
          <a className="boton" href={`https://wa.me/${a.telefono.replace(/\D/g, "")}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer">
            Mandársela a {a.nombre} por WhatsApp
          </a>
        )}
        <label>
          Invitación de {a.nombre}
          <input readOnly value={enlace} onFocus={(e) => e.target.select()} />
        </label>
        <Copiar texto={enlace} />
      </div>
    );
  }
  return (
    <>
      <p>
        {a.cuenta
          ? "Ya tiene su cuenta y entra con su mail. Si se olvidó la contraseña, mandale una invitación nueva para elegir otra."
          : "Creás un enlace que es solo de ella y se lo mandás. Ella lo abre, pone su mail y una contraseña, y queda unida a esta ficha. Después ve sus clases, avisa si no viene, elige cuándo recuperar y pide que le avisemos si se libera un lugar."}
      </p>
      {a.invitada && <p>Tiene una invitación sin usar. Si la perdió, hacé otra: la anterior deja de servir.</p>}
      <form
        className="formulario"
        onSubmit={(e) => {
          e.preventDefault();
          const datos = new FormData(e.currentTarget);
          startTransition(() => crear(datos));
        }}
      >
        <input type="hidden" name="alumna" value={a.id} />
        <p role="alert">{resultado?.error}</p>
        <button className="boton" disabled={creando}>
          {creando ? "Creando" : a.invitada || a.cuenta ? "Hacer otra invitación" : "Crear invitación"}
        </button>
      </form>
      {(a.invitada || a.cuenta) && (
        <Accion accion={quitarAcceso} ocultos={{ alumna: a.id }} boton="Quitarle el acceso" confirmar="Sí, quitarle el acceso">
          <p>{a.nombre} deja de poder entrar. Se borra su cuenta de ingreso; sus clases no cambian.</p>
        </Accion>
      )}
    </>
  );
}
