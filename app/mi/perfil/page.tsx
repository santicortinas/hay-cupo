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
import { diaSemana, diaYMes, escribirle, mapa, PUNTAJES, textoFijos } from "@/lib/formato";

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
  const whatsapp = marca?.whatsapp;
  const opinion = estudio?.opinar;
  return (
    <PantallaAlumna p={progreso} titulo="Mi perfil">
      <div className="yo madera">
        <span className="inicial" aria-hidden="true">{p.nombre[0].toUpperCase()}</span>
        <p>
          <strong>{p.nombre}</strong>
          {p.fijos.length ? `${p.fijos.length === 1 ? "Tu turno fijo" : "Tus turnos fijos"}: ${textoFijos(p.fijos)}` : p.estudio}
          {p.fijos.length > 0 && whatsapp && (
            <a className="enlace" target="_blank" rel="noopener noreferrer" href={escribirle(whatsapp, `Soy ${p.nombre.replace(/\.$/, "")}. Quiero cambiar mi turno fijo (${textoFijos(p.fijos)}). ¿Qué otros horarios tenés?`)}>
              Pedir otro horario
            </a>
          )}
        </p>
      </div>
      <h2 className="oculto">Opciones</h2>
      <div className="tarjeta-ajustes">
        {opinion && (
          <Ajuste key={opinion.lugar} icono="opinion" titulo="¿Cómo estuvo tu última clase?" detalle={`${diaSemana(opinion.fecha)} ${diaYMes(opinion.fecha)}, con ${opinion.profe}`}>
            <Accion accion={opinar} ocultos={{ lugar: opinion.lugar }} boton="Mandar opinión">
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
          </Ajuste>
        )}
        {CLAVE_AVISOS && <AvisosCelular clave={CLAVE_AVISOS}>Te recordamos tu clase el día antes, y te avisamos si se cancela o se libera un lugar.</AvisosCelular>}
        <Ajuste icono="telefono" titulo="Teléfono" detalle={estudio?.telefono ?? "Sin cargar"}>
          <Accion accion={guardarTelefono} boton="Guardar teléfono">
              <label>
                Tu celular
                <input key={estudio?.telefono} name="telefono" type="tel" autoComplete="tel" defaultValue={estudio?.telefono ?? ""} required />
                <small>Con característica, sin 0 ni 15. Lo ve solo tu estudio.</small>
              </label>
            </Accion>
          <p className="nota">Para cambiar tu nombre, pedíselo a tu estudio.</p>
        </Ajuste>
        <Ajuste icono="candado" titulo="Contraseña" detalle="Cambiarla">
          <CambiarClave alumna demo={DEMO} />
        </Ajuste>
        <PonerEnInicio />
        <Ajuste icono="sol" titulo="Colores de la pantalla" detalle="Claro, oscuro o como el dispositivo">
          <Tema />
        </Ajuste>
        {(marca?.direccion || whatsapp) && (
          <Ajuste icono="lugar" titulo="Tu estudio" detalle={marca?.direccion ?? "Escribirle"}>
            <div className="botones">
              {marca?.direccion && <a className="boton suave" href={mapa(marca.direccion)} target="_blank" rel="noopener noreferrer">Ver en el mapa</a>}
              {whatsapp && <a className="boton suave" href={`https://wa.me/${whatsapp.slice(1)}`} target="_blank" rel="noopener noreferrer">Escribirle al estudio</a>}
            </div>
          </Ajuste>
        )}
        {estudio?.invitar && (
          <Ajuste icono="amiga" titulo="Invitá a una amiga" detalle="A una clase de prueba">
            <a className="boton suave" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Hola! Voy a ${p.estudio} y podés venir a una clase de prueba. Mirá los horarios acá: ${process.env.BETTER_AUTH_URL}/${estudio.invitar}`)}`}>
              Invitar por WhatsApp
            </a>
          </Ajuste>
        )}
        {whatsapp && !p.pausa && !p.baja && (
          <Ajuste icono="pausa" titulo="Me voy unos días" detalle="Pedir una pausa sin perder tu lugar">
            <PedirPausa whatsapp={whatsapp} nombre={p.nombre} hoy={progreso.hoy} />
          </Ajuste>
        )}
      </div>
      <section className="cuenta-alumna" aria-label="Tu cuenta">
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
