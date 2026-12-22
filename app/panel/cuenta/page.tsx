import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { Accion } from "@/componentes/Accion";
import { Avisos } from "@/componentes/Avisos";
import { CambiarClave } from "@/componentes/CambiarClave";
import { Profes } from "@/componentes/Profes";
import { Tema } from "@/componentes/Tema";
import { guardarCobros, guardarPlanAlumna, guardarReglas } from "@/lib/acciones";
import { leerCobros, leerProfes, leerReglas } from "@/lib/consultas";
import { DEMO } from "@/lib/demo";
import { enPesos } from "@/lib/formato";
import { exigirMiembro } from "@/lib/ingreso";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await exigirMiembro()).rol === "duena" ? "Ajustes" : "Mi cuenta" };
}

export default async function Cuenta() {
  const { usuarioId, rol } = await exigirMiembro();
  const duena = rol === "duena";
  const [reglas, profes, cobros] = duena
    ? await Promise.all([leerReglas(usuarioId), leerProfes(usuarioId), leerCobros(usuarioId)])
    : [undefined, [], undefined];
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo">
          <h1>{duena ? "Ajustes" : "Mi cuenta"}</h1>
        </header>
        <Avisos>
          {reglas && (
            <section className="seccion" aria-labelledby="t-reglas">
              <h2 id="t-reglas">Reglas para recuperar</h2>
              <Accion accion={guardarReglas} boton="Guardar reglas">
                <label>
                  Horas de aviso para recuperar
                  <input name="horas" type="number" inputMode="numeric" min={0} max={168} defaultValue={reglas.horas} required />
                </label>
                <label>
                  Días para usar la recuperación
                  <input name="dias" type="number" inputMode="numeric" min={1} max={365} defaultValue={reglas.dias} required />
                </label>
                <label>
                  Máximo de recuperaciones por mes
                  <input name="max" type="number" inputMode="numeric" min={1} max={31} defaultValue={reglas.max} required />
                </label>
              </Accion>
            </section>
          )}
          {cobros && (
            <section className="seccion" aria-labelledby="t-cuotas">
              <h2 id="t-cuotas">Cuotas</h2>
              <Accion accion={guardarCobros} boton="Guardar precios">
                <p>Precio por mes, según cuántas veces por semana viene. Vence el día 10.</p>
                {([["una", "1 vez por semana"], ["dos", "2 veces por semana"], ["tres", "3 veces por semana o más"]] as const).map(([campo, nombre]) => (
                  <label key={campo}>
                    {nombre}
                    <input name={campo} inputMode="numeric" autoComplete="off" defaultValue={cobros[campo] ? enPesos(cobros[campo]) : ""} />
                  </label>
                ))}
                <fieldset className="grupo">
                  <legend>Cuando una alumna está en pausa</legend>
                  <label className="opcion">
                    <input type="radio" name="pausa" value="si" defaultChecked={cobros.cobraPausa} />
                    Paga la cuota completa
                  </label>
                  <label className="opcion">
                    <input type="radio" name="pausa" value="no" defaultChecked={!cobros.cobraPausa} />
                    No paga los días en pausa
                  </label>
                </fieldset>
                <p>Si no paga la pausa, la cuota baja sola cuando la cargás. Si ya la había pagado o le cambiaste el monto, no cambia.</p>
              </Accion>
            </section>
          )}
          {cobros && (
            <section className="seccion" aria-labelledby="t-ven">
              <h2 id="t-ven">Lo que ven las alumnas</h2>
              <Accion accion={guardarPlanAlumna} boton="Guardar">
                <label className="opcion">
                  <input type="checkbox" name="ve" value="si" defaultChecked={cobros.alumnaVe} />
                  Mostrarle a cada una su cuota, sus pagos y los precios
                </label>
                <label>
                  Alias o CBU para transferir (opcional)
                  <input name="alias" autoComplete="off" autoCapitalize="none" maxLength={22} defaultValue={cobros.alias ?? ""} />
                </label>
              </Accion>
            </section>
          )}
          {duena && (
            <section className="seccion" aria-labelledby="t-pagina">
              <h2 id="t-pagina">Página pública</h2>
              <Link className="boton suave" href="/panel/pagina">
                Editar la página de tu estudio
              </Link>
            </section>
          )}
          {duena && (
            <section className="seccion" aria-labelledby="t-descargar">
              <h2 id="t-descargar">Descargar datos</h2>
              <p>Archivos para abrir en Excel. Tienen datos personales: cuidá con quién los compartís.</p>
              <div className="descargas">
                <a className="boton suave" href="/panel/exportar?que=alumnas" download>
                  Descargar alumnas
                </a>
                <a className="boton suave" href="/panel/exportar?que=cuotas" download>
                  Descargar cuotas
                </a>
              </div>
            </section>
          )}
          {duena && (
            <section className="seccion" aria-labelledby="t-profes">
              <h2 id="t-profes">Profes</h2>
              <Profes profes={profes.filter((p) => !p.duena)} />
            </section>
          )}
          <Tema />
          {!DEMO && (
            <section className="seccion" aria-labelledby="t-clave">
              <h2 id="t-clave">Cambiar contraseña</h2>
              <CambiarClave />
            </section>
          )}
          {DEMO && !duena && <p>En la demo no se cambia la contraseña.</p>}
        </Avisos>
      </div>
    </ViewTransition>
  );
}
