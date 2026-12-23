import type { Metadata } from "next";
import { Accion } from "@/componentes/Accion";
import { AvisosCelular, PonerEnInicio } from "@/componentes/AvisosCelular";
import { CambiarClave } from "@/componentes/CambiarClave";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { Salir } from "@/componentes/Salir";
import { Tema } from "@/componentes/Tema";
import { guardarTelefono, pedirBaja } from "@/lib/acciones-alumna";
import { leerEstudio, leerMarca, leerPanel, leerProgreso } from "@/lib/alumna";
import { CLAVE_AVISOS } from "@/lib/avisos";
import { DEMO } from "@/lib/demo";
import { mapa } from "@/lib/formato";

export const metadata: Metadata = { title: "Mi perfil", robots: { index: false } };

function Ajuste({ titulo, detalle, children }: { titulo: string; detalle: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className="ajuste">
        <span className="quien">
          <h3>{titulo}</h3>
          <small>{detalle}</small>
        </span>
      </summary>
      <div className="ajuste-abierto">{children}</div>
    </details>
  );
}

export default async function MiPerfil() {
  const progreso = await leerProgreso();
  const p = progreso && (await leerPanel());
  if (!p) return <NoEsAlumna />;
  const [marca, estudio] = await Promise.all([leerMarca(), leerEstudio()]);
  return (
    <PantallaAlumna p={progreso} titulo="Mi perfil">
      <section className="seccion" aria-labelledby="t-datos">
        <h2 id="t-datos">Tus datos</h2>
        <div className="tarjeta-ajustes">
          <Ajuste titulo="Teléfono" detalle={estudio?.telefono ?? "Sin cargar"}>
            <Accion accion={guardarTelefono} boton="Guardar teléfono">
              <label>
                Tu celular
                <input key={estudio?.telefono} name="telefono" type="tel" autoComplete="tel" defaultValue={estudio?.telefono ?? ""} required />
                <small>Con característica, sin 0 ni 15. Lo ve solo tu estudio.</small>
              </label>
            </Accion>
          </Ajuste>
          <Ajuste titulo="Contraseña" detalle="Cambiarla">
            <CambiarClave alumna demo={DEMO} />
          </Ajuste>
        </div>
        <p className="nota">Para cambiar tu nombre, pedíselo a tu estudio.</p>
      </section>
      <section className="seccion" aria-labelledby="t-pantalla">
        <h2 id="t-pantalla">Avisos y pantalla</h2>
        <div className="tarjeta-ajustes">
          {CLAVE_AVISOS && <AvisosCelular clave={CLAVE_AVISOS}>Te recordamos tu clase el día antes, y te avisamos si se cancela o si se libera un lugar en una clase con alerta.</AvisosCelular>}
          <PonerEnInicio />
          <Ajuste titulo="Colores de la pantalla" detalle="Claro, oscuro o como el dispositivo">
            <Tema />
          </Ajuste>
        </div>
      </section>
      {(marca?.direccion || marca?.whatsapp) && (
        <section className="seccion contacto" aria-labelledby="t-contacto">
          <h2 id="t-contacto">Tu estudio</h2>
          <div className="tarjeta">
            {marca.direccion && <p>{marca.direccion}</p>}
            <div className="botones">
              {marca.direccion && <a className="boton suave" href={mapa(marca.direccion)} target="_blank" rel="noopener noreferrer">Ver en el mapa</a>}
              {marca.whatsapp && <a className="boton suave" href={`https://wa.me/${marca.whatsapp.slice(1)}`} target="_blank" rel="noopener noreferrer">Escribirle al estudio</a>}
            </div>
          </div>
        </section>
      )}
      <section className="seccion" aria-labelledby="t-cuenta">
        <h2 id="t-cuenta">Tu cuenta</h2>
        <div className="botones">
          <Salir className="boton suave" />
          {!p.baja && (
            <Accion accion={pedirBaja} ocultos={{ pedir: "si" }} boton="Quiero dejar el estudio" confirmar="Sí, pedir la baja">
              <p>Le avisamos a tu estudio y ellos la confirman. Hasta entonces seguís teniendo tu lugar y tu cuota.</p>
              <p>Si es por un tiempo, pediles una pausa.</p>
            </Accion>
          )}
        </div>
        {p.baja && (
          <>
            <p>Ya pediste dejar el estudio. Hasta que te lo confirmen, tu lugar y tu cuota siguen igual.</p>
            <Accion accion={pedirBaja} ocultos={{ pedir: "no" }} boton="Al final me quedo" />
          </>
        )}
      </section>
    </PantallaAlumna>
  );
}
