import type { Metadata } from "next";
import Link from "next/link";
import { Fragment, type ReactNode, ViewTransition } from "react";
import { Accion } from "@/componentes/Accion";
import { Avisos } from "@/componentes/Avisos";
import { CambiarClave } from "@/componentes/CambiarClave";
import { FichaProfe } from "@/componentes/FichaProfe";
import { Profes } from "@/componentes/Profes";
import { Tema } from "@/componentes/Tema";
import { cobrarPausa, exigirPago, guardarPlanAlumna, guardarReglas, olvidarAlumna } from "@/lib/acciones";
import { leerBorradas, leerCobros, leerMiFicha, leerPlanes, leerProfes, leerReglas } from "@/lib/consultas";
import { DEMO } from "@/lib/demo";
import { enPesos, pesos } from "@/lib/formato";
import { exigirMiembro } from "@/lib/ingreso";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await exigirMiembro()).rol === "duena" ? "Ajustes" : "Mi cuenta" };
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="grupo-ajustes" aria-label={titulo}>
      <h2>{titulo}</h2>
      <div className="tarjeta-ajustes">{children}</div>
    </section>
  );
}

/** Un renglón: se ve cómo está hoy y se abre para cambiarlo. */
function Ajuste({ titulo, detalle, abierto, children }: { titulo: string; detalle?: string; abierto?: boolean; children: ReactNode }) {
  return (
    <section aria-label={titulo}>
      <details open={abierto}>
        <summary className="ajuste">
          <span className="quien">
            <h3>{titulo}</h3>
            {detalle && <small>{detalle}</small>}
          </span>
        </summary>
        <div className="ajuste-abierto">{children}</div>
      </details>
    </section>
  );
}

export default async function Cuenta() {
  const { usuarioId, rol } = await exigirMiembro();
  const duena = rol === "duena";
  const [reglas, profes, cobros, planes, borradas] = duena
    ? await Promise.all([leerReglas(usuarioId), leerProfes(usuarioId), leerCobros(usuarioId), leerPlanes(usuarioId), leerBorradas(usuarioId)])
    : [undefined, [], undefined, undefined, []];
  const miFicha = duena ? undefined : await leerMiFicha(usuarioId);
  const otras = profes.filter((p) => !p.duena);
  // Lo que muestra cada formulario: si al guardar ya es otra cosa, la base no lo pisa (sin_cambios).
  const deReglas = reglas && [reglas.horas, reglas.dias, reglas.max].join("|");
  const deVer = cobros && `${cobros.alumnaVe}|${cobros.alias ?? ""}`;
  const activos = planes?.filter((p) => p.activo).length ?? 0;
  return (
    <ViewTransition>
      <div className="pagina-estrecha">
        <header className="titulo">
          <h1>{duena ? "Ajustes" : "Mi cuenta"}</h1>
        </header>
        <Avisos>
          {reglas && cobros && planes && (
            <>
            <Grupo titulo="Clases y cobros">
              <Ajuste titulo="Reglas para recuperar" detalle={`Avisar ${reglas.horas === 1 ? "1 hora" : `${reglas.horas} horas`} antes. Vence ${reglas.dias === 1 ? "al día siguiente" : `a los ${reglas.dias} días`}. Hasta ${reglas.max} por mes.`}>
              <Accion accion={guardarReglas} ocultos={{ antes: deReglas! }} boton="Guardar reglas">
                <Fragment key={deReglas}>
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
                </Fragment>
              </Accion>
              </Ajuste>
              <Link className="ajuste" href="/panel/planes">
                <span className="quien">
                  <strong>Planes</strong>
                  <small>{activos === 0 ? "Todavía no hay" : activos === 1 ? "1 plan" : `${activos} planes`}: precios y cuáles ven las alumnas</small>
                </span>
              </Link>
              <Ajuste titulo="Pagar antes de reservar" detalle={cobros.exigePago ? "Reservan solo lo que ya pagaron" : "Pueden reservar aunque deban"}>
              <Accion accion={exigirPago} ocultos={{ exige: cobros.exigePago ? "no" : "si" }} prendido={cobros.exigePago} boton="Pedir el pago antes de reservar" />
              <p>Con esto prendido, la alumna elige sus clases cuando cargás el pago completo en Cuotas. Cada mes del plan y cada paquete de clases sueltas se habilita por separado. Con una cuota vencida no reserva nada.</p>
              <p>Su lugar fijo y lo que ya reservó no cambian. Vos la podés anotar igual.</p>
              </Ajuste>
              <Ajuste titulo="Cuotas" detalle={cobros.cobraPausa ? "En pausa se paga completa" : "En pausa no se paga"}>
              <Accion accion={cobrarPausa} ocultos={{ antes: String(cobros.cobraPausa) }} boton="Guardar">
                <p>Vencen el día 10 de cada mes.</p>
                <fieldset key={String(cobros.cobraPausa)} className="grupo">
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
                <p>Si no paga la pausa, la cuota baja sola cuando la cargás. Si ya la había pagado o le cambiaste el monto, no cambia. Las pausas que ya cargaste siguen con la regla que tenían.</p>
              </Accion>
              </Ajuste>
            </Grupo>
            <Grupo titulo="Lo que se ve">
              <Ajuste titulo="Lo que ven las alumnas" detalle={cobros.alumnaVe ? "Ven su cuota y los precios" : "No ven cuotas ni precios"}>
              <Accion accion={guardarPlanAlumna} ocultos={{ antes: deVer! }} boton="Guardar">
                <Fragment key={deVer}>
                <label className="opcion">
                  <input type="checkbox" name="ve" value="si" defaultChecked={cobros.alumnaVe} />
                  Mostrarle a cada una su cuota, sus pagos y los precios
                </label>
                <label>
                  Alias o CBU para transferir (opcional)
                  <input name="alias" autoComplete="off" autoCapitalize="none" maxLength={22} defaultValue={cobros.alias ?? ""} />
                </label>
                </Fragment>
              </Accion>
              </Ajuste>
              <Link className="ajuste" href="/panel/pagina">
                <span className="quien">
                  <strong>Página pública</strong>
                  <small>Editar la página de tu estudio, el logo y el color</small>
                </span>
              </Link>
              <Link className="ajuste" href="/panel/novedades">
                <span className="quien">
                  <strong>Novedades y opiniones</strong>
                  <small>Avisos en la app de las alumnas, qué llevar y qué opinan de las clases</small>
                </span>
              </Link>
            </Grupo>
            <Grupo titulo="Equipo y datos">
              <Ajuste titulo="Profes" detalle={otras.length === 0 ? "Todavía no hay" : otras.map((p) => p.nombre).join(", ")}>
              <Profes profes={otras} />
              </Ajuste>
              <Ajuste titulo="Cómo se presentan" detalle={`${profes.filter((p) => p.foto).length} de ${profes.length} con foto. Lo ven las alumnas`}>
              {profes.map((p) => (
                <section key={p.id} aria-label={`Presentación de ${p.nombre}`}>
                  <h4>{p.nombre}</h4>
                  <FichaProfe key={`${p.foto}|${p.frase}`} p={p} />
                </section>
              ))}
              </Ajuste>
              <Ajuste titulo="Descargar datos" detalle="Alumnas y cuotas, para Excel">
              <p>Archivos para abrir en Excel. Tienen datos personales: cuidá con quién los compartís.</p>
              <div className="descargas">
                <a className="boton suave" href="/panel/exportar?que=alumnas" download>
                  Descargar alumnas
                </a>
                <a className="boton suave" href="/panel/exportar?que=cuotas" download>
                  Descargar cuotas
                </a>
              </div>
              </Ajuste>
              {borradas.length > 0 && (
              <Ajuste titulo="Alumnas borradas" detalle={`${borradas.length} con su nombre en el historial`}>
              <p>Ya no tienen teléfono ni cuenta, pero su nombre sigue en clases y cuotas. Si alguna pide que lo saques, borralo acá.</p>
              <ul className="lista-camas">
                {borradas.map((a) => (
                  <li key={a.id}>
                    <span className="quien">
                      <strong>{a.nombre}</strong>
                      {a.debe > 0 && <small>Debe {pesos(a.debe)}</small>}
                    </span>
                    <div className="panel-cama">
                      <Accion
                        accion={olvidarAlumna}
                        ocultos={{ alumna: a.id }}
                        boton={<>Borrar su nombre<span className="oculto">: {a.nombre}</span></>}
                        confirmar="Sí, borrar para siempre"
                      >
                        <p>
                          No se puede deshacer. Las clases y los montos quedan como «Alumna borrada», sin los motivos escritos.
                          {a.debe > 0 && " No vas a poder saber quién debía esa plata."} Antes, revisá si tenés que guardar sus pagos.
                          Las planillas que ya descargaste no cambian.
                        </p>
                      </Accion>
                    </div>
                  </li>
                ))}
              </ul>
              </Ajuste>
              )}
            </Grupo>
            </>
          )}
            <Grupo titulo="Tu cuenta">
              {miFicha && (
              <Ajuste titulo="Cómo te ven las alumnas" detalle={miFicha.frase ?? "Tu foto y una frase"}>
              <FichaProfe key={`${miFicha.foto}|${miFicha.frase}`} p={miFicha} />
              </Ajuste>
              )}
              <Ajuste titulo="Colores de la pantalla" detalle="Claro, oscuro o como el dispositivo">
              <Tema />
              </Ajuste>
              <Ajuste titulo="Cambiar contraseña" abierto={!duena}>
              <CambiarClave demo={DEMO} />
              </Ajuste>
            </Grupo>
        </Avisos>
      </div>
    </ViewTransition>
  );
}
