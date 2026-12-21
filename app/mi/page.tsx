import type { Metadata } from "next";
import { Accion } from "@/componentes/Accion";
import { Avisos } from "@/componentes/Avisos";
import { AvisosCelular, PonerEnInicio } from "@/componentes/AvisosCelular";
import { LugaresParaRecuperar } from "@/componentes/LugaresParaRecuperar";
import { Salir } from "@/componentes/Salir";
import { avisarFalta, reservarClase } from "@/lib/acciones-alumna";
import { leerPanel } from "@/lib/alumna";
import { CLAVE_AVISOS } from "@/lib/avisos";
import { DEMO } from "@/lib/demo";
import { diaSemana, diaYMes } from "@/lib/formato";

export const metadata: Metadata = { title: "Mis clases", robots: { index: false } };

export default async function MisClases() {
  const p = await leerPanel();
  if (!p)
    return (
      <main className="mi">
        <div className="vacio">
          <h1>Esta cuenta no es de una alumna</h1>
          <p>Si tomás clases, pedile una invitación a tu estudio. Si trabajás en uno, andá a tu panel.</p>
          <a className="boton" href="/panel/hoy">
            Ir al panel
          </a>
          <Salir />
        </div>
      </main>
    );
  const cuando = (c: { fecha: string; hora: string }) => `${diaSemana(c.fecha)} ${diaYMes(c.fecha)}, ${c.hora}`;
  const liberadas = p.opciones.filter((o) => o.alerta && o.libre);
  const n = p.recuperar.length;
  return (
    <main className="mi">
      <header className="mi-arriba">
        <p>{p.estudio}</p>
        <Salir />
      </header>
      {DEMO && <p className="provisoria">Es una demo con datos inventados. Se borra cada día y la comparten todas las visitas.</p>}
      <h1>Hola, {p.nombre.split(" ")[0]}</h1>
      <Avisos>
        {p.pausa && (
          <p className="que-pasa">
            Estás en pausa desde el {diaYMes(p.pausa.desde)}. Volvés el {diaYMes(p.pausa.vuelve)}.
          </p>
        )}
        {liberadas.map((o) => (
          <section key={o.clase} className="liberada" aria-label="Se liberó un lugar">
            <p>
              <strong>Se liberó un lugar</strong>
              {cuando(o)}, con {o.profe}
            </p>
            <Accion accion={reservarClase} ocultos={{ clase: o.clase }} boton={<>Reservar<span className="oculto"> {cuando(o)}</span></>} />
          </section>
        ))}
        <section className="seccion" aria-labelledby="t-clases">
          <h2 id="t-clases">Tus próximas clases</h2>
          {p.clases.length === 0 && <p>No tenés clases en las próximas cuatro semanas.</p>}
          {[p.clases.slice(0, 4), p.clases.slice(4)].map((grupo, i) => {
            const lista = (
          <ul className="mis-clases">
            {grupo.map((c) => (
              <li key={c.lugar}>
                <span className="quien">
                  <strong className={c.cancelada || c.falta ? "anulado" : undefined}>{cuando(c)}</strong>
                  <small>
                    Con {c.profe}
                    {c.recupera && ". Recuperás una clase"}
                  </small>
                </span>
                {c.cancelada ? (
                  <span className="estado">Cancelada</span>
                ) : c.falta ? (
                  <span className="estado">Avisaste que no vas</span>
                ) : (
                  <Accion
                    accion={avisarFalta}
                    ocultos={{ lugar: c.lugar }}
                    boton={<>No puedo ir<span className="oculto"> el {cuando(c)}</span></>}
                    confirmar="Sí, avisar que no voy"
                  >
                    <p>
                      {c.aTiempo
                        ? "Estás a tiempo: vas a poder recuperar esta clase otro día. Tu lugar queda libre para otra."
                        : `Falta menos de ${p.horas} horas, así que no la vas a poder recuperar. Igual avisá: otra puede usar tu lugar.`}
                    </p>
                  </Accion>
                )}
              </li>
            ))}
          </ul>
            );
            if (!grupo.length) return null;
            return i === 0 ? <div key="cerca">{lista}</div> : (
              <details key="lejos" className="plegable">
                <summary>{grupo.length === 1 ? "Ver 1 clase más" : `Ver ${grupo.length} clases más`}</summary>
                {lista}
              </details>
            );
          })}
        </section>
        <section className="seccion" aria-labelledby="t-recuperar">
          <h2 id="t-recuperar">Para recuperar</h2>
          {n === 0 ? (
            <p>No tenés clases para recuperar. Si avisás con {p.horas} horas o más que no podés ir, la clase aparece acá.</p>
          ) : (
            <>
              <p>
                {n === 1 ? "Tenés 1 clase para recuperar, hasta" : `Tenés ${n} clases para recuperar. La primera vence`} el {diaYMes(p.recuperar[0])}. Hay un máximo de recuperaciones por mes: al llegar, ese mes ya no aparece.
              </p>
              <LugaresParaRecuperar opciones={p.opciones} />
            </>
          )}
        </section>
        {CLAVE_AVISOS ? <AvisosCelular clave={CLAVE_AVISOS} /> : <PonerEnInicio />}
        {p.whatsapp && (
          <a className="boton suave" href={`https://wa.me/${p.whatsapp.slice(1)}`} target="_blank" rel="noopener noreferrer">
            Escribirle al estudio
          </a>
        )}
      </Avisos>
    </main>
  );
}
