import type { Metadata } from "next";
import { Accion } from "@/componentes/Accion";
import { AvisosCelular, PonerEnInicio } from "@/componentes/AvisosCelular";
import { CambiarClave } from "@/componentes/CambiarClave";
import { Icono } from "@/componentes/Icono";
import { NoEsAlumna, PantallaAlumna } from "@/componentes/PantallaAlumna";
import { PedirPausa } from "@/componentes/PedirPausa";
import { Salir } from "@/componentes/Salir";
import { Tema } from "@/componentes/Tema";
import { guardarTelefono, opinar, pedirBaja } from "@/lib/acciones-alumna";
import { leerEstudio, leerMarca, leerPanel, leerProgreso } from "@/lib/alumna";
import { CLAVE_AVISOS } from "@/lib/avisos";
import { DEMO } from "@/lib/demo";
import { diaSemana, diaYMes, mapa, PUNTAJES, textoFijos } from "@/lib/formato";

export const metadata: Metadata = { title: "Mi perfil", robots: { index: false } };

function Ajuste({ icono, titulo, detalle, children }: { icono: React.ComponentProps<typeof Icono>["de"]; titulo: string; detalle: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className="ajuste">
        <Icono de={icono} />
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
      <div className="yo madera">
        <span className="inicial" aria-hidden="true">{p.nombre[0].toUpperCase()}</span>
        <p>
          <strong>{p.nombre}</strong>
          {p.fijos.length ? `${p.fijos.length === 1 ? "Tu turno fijo" : "Tus turnos fijos"}: ${textoFijos(p.fijos)}` : p.estudio}
        </p>
      </div>
      {estudio?.opinar && (
        <details className="tarjeta-ajustes opinar" key={estudio.opinar.lugar}>
          <summary className="ajuste">
            <Icono de="opinion" />
            <span className="quien">
              <strong>¿Cómo estuvo tu última clase?</strong>
              <small>{`${diaSemana(estudio.opinar.fecha)} ${diaYMes(estudio.opinar.fecha)}`}, con {estudio.opinar.profe}</small>
            </span>
          </summary>
          <div className="ajuste-abierto">
            <Accion accion={opinar} ocultos={{ lugar: estudio.opinar.lugar }} boton="Mandar opinión">
              <fieldset className="grupo">
                <legend>La clase fue</legend>
                {PUNTAJES.map((nombre, i) => (
                  <label key={nombre} className="opcion">
                    <input type="radio" name="puntaje" value={i + 1} required />
                    {nombre}
                  </label>
                ))}
              </fieldset>
              <label>
                ¿Querés contar algo más? (opcional)
                <textarea name="texto" maxLength={300} rows={3} />
                <small>La lee solo la dueña, con tu nombre. No escribas datos de salud.</small>
              </label>
            </Accion>
          </div>
        </details>
      )}
      <section className="seccion" aria-labelledby="t-datos">
        <h2 id="t-datos">Tus datos</h2>
        <div className="tarjeta-ajustes">
          <Ajuste icono="telefono" titulo="Teléfono" detalle={estudio?.telefono ?? "Sin cargar"}>
            <Accion accion={guardarTelefono} boton="Guardar teléfono">
              <label>
                Tu celular
                <input key={estudio?.telefono} name="telefono" type="tel" autoComplete="tel" defaultValue={estudio?.telefono ?? ""} required />
                <small>Con característica, sin 0 ni 15. Lo ve solo tu estudio.</small>
              </label>
            </Accion>
          </Ajuste>
          <Ajuste icono="candado" titulo="Contraseña" detalle="Cambiarla">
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
          <Ajuste icono="sol" titulo="Colores de la pantalla" detalle="Claro, oscuro o como el dispositivo">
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
      {estudio?.invitar && (
        <section className="seccion" aria-labelledby="t-invitar">
          <h2 id="t-invitar">Invitá a una amiga</h2>
          <p>Mandale la página de tu estudio para que pida su clase de prueba.</p>
          <a className="boton suave" target="_blank" rel="noopener noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(`Hola! Voy a ${p.estudio} y podés venir a una clase de prueba. Mirá los horarios acá: ${process.env.BETTER_AUTH_URL}/${estudio.invitar}`)}`}>
            Invitar por WhatsApp
          </a>
        </section>
      )}
      {marca?.whatsapp && !p.pausa && !p.baja && (
        <section className="seccion" aria-labelledby="t-pausa">
          <h2 id="t-pausa">Me voy unos días</h2>
          <div className="tarjeta-ajustes">
            <Ajuste icono="pausa" titulo="Pedir una pausa" detalle="Por un viaje o vacaciones, sin perder tu lugar">
              <PedirPausa whatsapp={marca.whatsapp} nombre={p.nombre} hoy={progreso.hoy} />
            </Ajuste>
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
              <p>Si es por un tiempo, no hace falta: {marca?.whatsapp ? "más arriba, en «Me voy unos días», pedís una pausa." : "pediles una pausa."}</p>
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
