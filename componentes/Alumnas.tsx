"use client";
import Link from "next/link";
import { Fragment, useCallback, useRef, useState } from "react";
import { borrarAlumna, cambiarVuelta, congelarAlumna, descartarBaja, guardarAlumna, pausarAlumna, ponerPlan, venderSueltas } from "@/lib/acciones";
import { enDias, LIBRE, DIAS, diaSemana, diaYMes, enPesos, fecha, pesos, proporcional, SEMANAS, type Alumna, type Horario, type PlanEstudio } from "@/lib/formato";
import { Accion } from "./Accion";
import { ElegirFijo } from "./Calendario";
import { Avisos } from "./Avisos";
import { BuscarLugar } from "./BuscarLugar";
import { Detalle } from "./Detalle";
import { EnlaceAlumna } from "./EnlaceAlumna";

const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const textoHorarios = (a: Alumna) =>
  a.horarios.length ? a.horarios.map((h) => `${DIAS[h.dia - 1].slice(0, 3)} ${h.hora}${h.semanas ? ` (${SEMANAS[h.semanas]})` : ""}`).join(", ") : "Sin horario fijo";

const textoPausa = (p: NonNullable<Alumna["pausa"]>) =>
  p.empezo ? `En pausa hasta el ${diaYMes(p.vuelve)}` : `Para el ${diaYMes(p.desde)}, vuelve el ${diaYMes(p.vuelve)}`;

const HOY = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

function Pausar({ a, cobraPausa, alHacer }: { a: Alumna; cobraPausa: boolean; alHacer: () => void }) {
  const [desde, setDesde] = useState(HOY());
  const [vuelve, setVuelve] = useState("");
  return (
    <Accion accion={pausarAlumna} ocultos={{ alumna: a.id }} boton={`Pausar a ${a.nombre}`} onHecho={(r) => r.aviso && alHacer()}>
      <p>Para cuando no viene por un tiempo, por un viaje o vacaciones. No pierde su lugar.</p>
      <label>
        ¿Desde cuándo no viene?
        <input name="desde" type="date" min={HOY()} value={desde} onChange={(e) => setDesde(e.target.value)} required />
      </label>
      <label>
        ¿Qué día vuelve?
        <input name="vuelve" type="date" min={desde || HOY()} value={vuelve} onChange={(e) => setVuelve(e.target.value)} required />
      </label>
      {desde && vuelve > desde && (
        <div className="que-pasa" role="status">
          <strong>Qué va a pasar</strong>
          <ul>
            <li>
              {a.nombre} no viene desde el {diaYMes(desde)} y vuelve el {diaYMes(vuelve)}.
            </li>
            {a.horarios.length > 0 && (
              <li>
                {a.horarios.length === 1 ? "Mientras tanto, su lugar queda libre" : "Mientras tanto, sus lugares quedan libres"}: {textoHorarios(a)}. Al volver,{" "}
                {a.horarios.length === 1 ? "lo" : "los"} tiene de nuevo. Si vuelve
                antes, los días que ya cubrió otra no se le quitan.
              </li>
            )}
            <li>Si tenía una clase reservada en esos días, para recuperar o con su plan del mes, se suelta y puede elegir otra.</li>
            {a.recuperar.length > 0 && <li>Los días de pausa no le hacen perder lo que tiene para recuperar.</li>}
            <li>{cobraPausa ? "La cuota se cobra completa." : "La cuota baja por los días que no viene, salvo que ya la haya pagado o le hayas cambiado el monto."}</li>
          </ul>
        </div>
      )}
    </Accion>
  );
}

function ElegirPlan({ a, planes, alHacer }: { a: Alumna; planes: PlanEstudio[]; alHacer: () => void }) {
  const [id, setId] = useState(a.plan?.id ?? "");
  const [venia, setVenia] = useState(false);
  const elegido = planes.find((p) => p.id === id);
  const completo = venia || Boolean(elegido?.clases);
  const opciones = planes.filter((p) => !p.sueltas && (p.activo || p.id === a.plan?.id));
  if (!opciones.length) return <p>Todavía no armaste tus planes. Se cargan en Ajustes, Planes.</p>;
  return (
    <Accion accion={ponerPlan} ocultos={{ alumna: a.id, antes: a.plan?.id ?? "" }} boton="Guardar plan" onHecho={(r) => r.aviso && alHacer()}>
      <label>
        Plan
        <select name="plan" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Sin plan</option>
          {opciones.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}, {pesos(p.precio)}{p.nuevo && ` (desde ${fecha(p.nuevo.desde, { month: "long" })}, ${pesos(p.nuevo.precio)})`}
            </option>
          ))}
        </select>
      </label>
      {!a.plan && !a.conCuota && elegido && (
        <>
          {!elegido.clases && (
            <fieldset className="grupo">
              <legend>¿Desde cuándo viene?</legend>
              <label className="opcion">
                <input type="radio" name="venia" value="no" checked={!venia} onChange={() => setVenia(false)} />
                Empieza ahora
              </label>
              <label className="opcion">
                <input type="radio" name="venia" value="si" checked={venia} onChange={() => setVenia(true)} />
                Ya venía al estudio
              </label>
            </fieldset>
          )}
          <label>
            Cuota de {fecha(HOY(), { month: "long" })}
            <input key={`${id}-${venia}`} name="monto" inputMode="numeric" autoComplete="off" defaultValue={enPesos(completo ? elegido.precio : proporcional(elegido.precio, HOY()))} />
          </label>
          <p>{elegido.clases ? "Te sugerimos el mes completo, porque puede usar todas las clases." : venia ? "Es el mes completo." : "Te sugerimos la parte del mes que queda."} {Number(HOY().slice(8)) < 10 ? "Vence el 10." : "Vence hoy: si todavía no pagó, mañana figura vencida."} Si paga otra cosa, cambiala. Si la dejás vacía, la creás después en Cuotas, por el mes completo.</p>
        </>
      )}
      {(a.plan || a.conCuota) && (
        <p>
          {!elegido
            ? "No se le crean más cuotas. Las que ya están creadas siguen pendientes."
            : "Vale para las próximas cuotas. Si es más caro, la diferencia se suma también a las que ya están creadas. Si es más barato, esas no cambian."}
        </p>
      )}
    </Accion>
  );
}

function VenderSueltas({ a, planes, alHacer }: { a: Alumna; planes: PlanEstudio[]; alHacer: () => void }) {
  const paquetes = planes.filter((p) => p.sueltas && p.activo);
  const [id, setId] = useState(paquetes.length === 1 ? paquetes[0].id : "");
  if (!paquetes.length) return <p>Todavía no ofrecés clases sueltas. Se cargan en Ajustes, Planes.</p>;
  return (
    <Accion accion={venderSueltas} ocultos={{ alumna: a.id, antes: String(a.sueltas.length), precio: String(paquetes.find((p) => p.id === id)?.precio ?? "") }} quieta boton="Vender" onHecho={(r) => r.aviso && alHacer()}>
      <label>
        Qué compra
        <select name="plan" required value={id} onChange={(e) => setId(e.target.value)}>
          <option value="" disabled>
            Elegí una opción
          </option>
          {paquetes.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}, {pesos(p.precio)}, {enDias(p.dias!)}
            </option>
          ))}
        </select>
      </label>
      <p>Se suman a lo que ya tenga, desde hoy. El cobro aparece en Cuotas y ahí cargás el pago.</p>
    </Accion>
  );
}

/** Avisa, pero no frena: a veces es a propósito. */
function noCoincide({ plan, horarios }: Alumna) {
  const n = horarios.length;
  if (plan?.clases === LIBRE) return null;
  if (plan?.clases && n > 0) return `${n === 1 ? "Tiene 1 turno fijo: esas clases cuentan" : `Tiene ${n} turnos fijos: esas clases cuentan`} dentro de su plan por mes.`;
  if (!plan?.veces) return null;
  if (horarios.some((h) => h.semanas)) return "Tiene un turno de dos semanas por mes y su plan es por semana. Le va mejor un plan por mes.";
  // «3 veces por semana o más» también vale para quien viene 4.
  if (n === plan.veces || (n > plan.veces && /o más$/i.test(plan.nombre))) return null;
  return `El plan es de ${plan.veces === 1 ? "1 vez" : `${plan.veces} veces`} por semana y tiene ${n === 0 ? "0 turnos fijos" : n === 1 ? "1 turno fijo" : `${n} turnos fijos`}.`;
}

const PASOS = { pausar: "Pausar", editar: "Editar datos", fijo: "Dar turno fijo", enlace: "Su app", plan: "Plan", lugar: "Buscar lugar", usar: "Buscar lugar", sueltas: "Vender clases sueltas", congelar: "Congelar reservas" };

type DeFicha = { cobraPausa: boolean; exigePago: boolean; horarios: Horario[]; planes: PlanEstudio[] };

/** Con un plan por mes o pase libre y sin pagar, no reserva aunque no esté congelada. */
function puedeReservar(a: Alumna, exigePago: boolean) {
  if (a.congelada) return "Congeladas: no puede reservar";
  if (exigePago && a.plan?.clases && a.conCuota && a.debe > 0) return "Todavía no puede: falta el pago";
  if (exigePago && a.plan?.clases && !a.conCuota) return "Todavía no puede: falta crear la cuota de este mes";
  return "Puede reservar desde su app";
}

function Ficha({ a, cobraPausa, exigePago, horarios, planes, alta }: { a: Alumna; /** Recién agregada: muestra lo que falta, en orden. */ alta?: boolean } & DeFicha) {
  const [paso, setPaso] = useState<"" | keyof typeof PASOS>("");
  const movido = useRef(false);
  const ultimo = useRef("");
  const ir = (a: typeof paso) => {
    movido.current = true;
    ultimo.current = a || ultimo.current;
    setPaso(a);
  };
  const volver = () => ir("");
  // Al cambiar de paso, el teclado y el lector de pantalla siguen en lo nuevo.
  const foco = useCallback((e: HTMLElement | null) => {
    // Al volver, al botón de donde salió.
    if (movido.current) (e?.querySelector<HTMLElement>(`[data-ir="${ultimo.current}"]`) ?? e)?.focus();
  }, []);
  if (paso)
    return (
      <section key={paso} className="paso" aria-labelledby={`paso-${a.id}`}>
        <h3 id={`paso-${a.id}`} tabIndex={-1} ref={foco}>
          {paso === "pausar" && a.pausa ? "Cambiar la vuelta" : paso === "congelar" && a.congelada ? "Descongelar reservas" : PASOS[paso]}
        </h3>
        {paso === "fijo" && <ElegirFijo a={a} horarios={horarios} alHacer={volver} />}
        {paso === "plan" && <ElegirPlan key={a.plan?.id} a={a} planes={planes} alHacer={volver} />}
        {paso === "lugar" && (a.recuperacion ? <BuscarLugar key={a.recuperacion} recuperacion={a.recuperacion} /> : <p>No le quedan clases para recuperar.</p>)}
        {paso === "usar" && (a.suelta ? <BuscarLugar key={a.suelta} recuperacion={a.suelta} /> : <p>No le quedan clases sueltas.</p>)}
        {paso === "sueltas" && <VenderSueltas a={a} planes={planes} alHacer={volver} />}
        {paso === "enlace" && <EnlaceAlumna a={a} />}
        {paso === "congelar" && (
          <Accion
            accion={congelarAlumna}
            ocultos={{ alumna: a.id, congelar: a.congelada ? "no" : "si" }}
            boton={a.congelada ? "Descongelar" : "Congelar"}
            onHecho={(r) => r.aviso && volver()}
          >
            {a.congelada ? (
              <p>Va a poder reservar de nuevo desde su app.</p>
            ) : (
              <>
                <p>Desde su app no va a poder reservar clases nuevas. Le va a decir que hable con el estudio.</p>
                <p>Conserva su turno fijo y lo que ya reservó, y la cuota se sigue cobrando. Vos la podés anotar igual. Si no viene por un tiempo, usá Pausar.</p>
              </>
            )}
          </Accion>
        )}
        {paso === "editar" && (
          <Accion accion={guardarAlumna} ocultos={{ alumna: a.id, antes: `${a.nombre}|${a.telefono ?? ""}` }} boton="Guardar cambios" onHecho={(r) => r.aviso && volver()}>
            <Fragment key={`${a.nombre}|${a.telefono}`}>
            <label>
              Nombre
              <input name="nombre" defaultValue={a.nombre} required />
            </label>
            <label>
              Teléfono
              <input name="telefono" type="tel" defaultValue={a.telefono ?? ""} autoComplete="off" />
            </label>
            </Fragment>
          </Accion>
        )}
        {paso === "pausar" && !a.pausa && <Pausar a={a} cobraPausa={cobraPausa} alHacer={volver} />}
        {paso === "pausar" && a.pausa && (
          <Accion accion={cambiarVuelta} ocultos={{ alumna: a.id, antes: a.pausa.vuelve }} boton="Guardar la vuelta" onHecho={(r) => r.aviso && volver()}>
            <p>Desde ese día vuelve a tener su lugar. Si vuelve antes, elegí la fecha nueva, que puede ser hoy.</p>
            {!cobraPausa && <p>La cuota se ajusta a la fecha nueva, salvo que le hayas cambiado el monto. Si ya la pagó con el descuento, queda debiendo los días que vuelve a venir.</p>}
            <label>
              ¿Qué día vuelve?
              <input key={a.pausa.vuelve} name="vuelve" type="date" min={HOY()} defaultValue={a.pausa.vuelve} required />
            </label>
          </Accion>
        )}
        <button type="button" className="boton suave" onClick={volver}>
          Volver
        </button>
      </section>
    );
  const borrar = (
    <Accion accion={borrarAlumna} ocultos={{ alumna: a.id, antes: a.baja ?? "" }} boton={a.baja ? "Confirmar la baja" : "Borrar alumna"} confirmar={a.baja ? "Sí, darla de baja" : "Sí, borrar"}>
      <p>
        Se borran su teléfono, su horario y lo que tenía para recuperar. Su nombre queda en las clases a las que ya vino y en sus
        cuotas. Lo que ya debe sigue en Cuotas. Si pide que borres también su nombre, después se hace en Ajustes, Alumnas borradas.
      </p>
    </Accion>
  );
  const cuotas = `/panel/cuotas?${a.debe || !a.conCuota || !a.proxima ? "" : "mes=1&"}alumna=${a.id}`;
  const pasos = [
    { hecho: a.plan !== null, titulo: "Elegí su plan", boton: "Elegir plan", ir: "plan" as const },
    // Con un plan por mes o pase libre reserva ella: no hace falta un turno fijo.
    ...(a.plan?.clases ? [] : [{ hecho: a.horarios.length > 0, titulo: "Dale su turno fijo", boton: "Dar turno fijo", ir: "fijo" as const }]),
    { hecho: a.plan !== null && a.conCuota && a.debe === 0, titulo: a.conCuota || !a.plan ? "Cargá su pago" : "Creá su cuota y cargá el pago", boton: "Ir a Cuotas", ir: null },
    { hecho: a.cuenta || a.invitada !== null, titulo: "Invitala a su app", boton: "Crear invitación", ir: "enlace" as const },
  ];
  const sigue = pasos.findIndex((p) => !p.hecho);
  return (
    <div key="ficha" className="acciones-clase" tabIndex={-1} ref={foco}>
      {alta && sigue >= 0 && (
        <ol className="pasos de-alta" aria-label="Lo que falta">
          {pasos.map((p, i) => (
            <li key={p.titulo} aria-current={i === sigue ? "step" : undefined}>
              <h3>{p.titulo} {p.hecho && <small>Listo</small>}</h3>
              {!p.hecho && (p.ir ? (
                <button type="button" className={i === sigue ? "boton" : "enlace"} data-ir={`alta-${p.ir}`} onClick={() => ir(p.ir)}>{p.boton}</button>
              ) : a.plan && <Link className={i === sigue ? "boton" : "enlace"} href={`${cuotas}&alta=1`}>{p.boton}</Link>)}
            </li>
          ))}
        </ol>
      )}
      {a.baja && (
        <section className="que-pasa" aria-label="Pidió la baja">
          <p>
            <strong>Pidió dejar el estudio el {diaYMes(a.baja)}.</strong> Hablá con ella antes de confirmar.
          </p>
          {borrar}
          <Accion accion={descartarBaja} ocultos={{ alumna: a.id }} boton="Al final se queda" />
        </section>
      )}
      <dl className="ficha">
        <div>
          <dt>Viene</dt>
          <dd>
            {textoHorarios(a)}
            <button type="button" className="enlace" data-ir="fijo" onClick={() => ir("fijo")}>
              Dar turno fijo
            </button>
          </dd>
        </div>
        {a.pausa && (
          <div>
            <dt>Pausa</dt>
            <dd>{textoPausa(a.pausa)}</dd>
          </div>
        )}
        <div>
          <dt>Para recuperar</dt>
          <dd>
            {a.recuperar.length === 0 ? "Nada" : `${a.recuperar.length === 1 ? "1 clase" : `${a.recuperar.length} clases`}, hasta el ${diaYMes(a.recuperar[0])}`}
            {a.reservas.slice(0, 3).map((r) => (
              <small key={r.fecha + r.hora}>
                {r.con === "recupera" ? "Viene a recuperar" : r.con === "suelta" ? "Usa una clase suelta" : "Reservó con su plan"} el {diaSemana(r.fecha).toLowerCase()} {diaYMes(r.fecha)}, {r.hora}
              </small>
            ))}
            {a.reservas.length > 3 && <small>Y {a.reservas.length - 3} más.</small>}
            {a.recuperacion && (
              <button type="button" className="enlace" data-ir="lugar" onClick={() => ir("lugar")}>
                Buscar lugar
              </button>
            )}
          </dd>
        </div>
        <div>
          <dt>Clases sueltas</dt>
          <dd>
            {a.sueltas.length === 0 ? "No tiene" : `Le ${a.sueltas.length === 1 ? "queda 1" : `quedan ${a.sueltas.length}`}, hasta el ${diaYMes(a.sueltas[0])}`}
            {a.sinPagar > 0 && <small>{a.sinPagar === a.sueltas.length ? "Sin pagar" : `${a.sinPagar} sin pagar`}</small>}
            {a.suelta && (
              <button type="button" className="enlace" data-ir="usar" onClick={() => ir("usar")}>
                Buscar lugar<span className="oculto"> para su clase suelta</span>
              </button>
            )}
            <button type="button" className="enlace" data-ir="sueltas" onClick={() => ir("sueltas")}>
              Vender
            </button>
          </dd>
        </div>
        <div>
          <dt>Plan</dt>
          <dd>
            {a.plan ? `${a.plan.nombre}, ${pesos(a.plan.precio)}` : "Sin plan: no se le crea la cuota"}
            {a.plan?.nuevo && <small>Desde {fecha(a.plan.nuevo.desde, { month: "long" })} paga {pesos(a.plan.nuevo.precio)}</small>}
            {noCoincide(a) && <small>{noCoincide(a)}</small>}
            {a.plan?.clases && a.plan.clases !== LIBRE && <small>Usó o reservó {a.plan.usadas} de {a.plan.clases} {a.plan.clases === 1 ? "clase" : "clases"} este mes.</small>}
            <button type="button" className="enlace" data-ir="plan" onClick={() => ir("plan")}>
              {a.plan ? "Cambiar plan" : "Elegir plan"}
            </button>
          </dd>
        </div>
        <div>
          <dt>Reservas</dt>
          <dd>
            {puedeReservar(a, exigePago)}
            <button type="button" className="enlace" data-ir="congelar" onClick={() => ir("congelar")}>
              {a.congelada ? "Descongelar" : "Congelar"}
            </button>
          </dd>
        </div>
        <div>
          <dt>Cuota</dt>
          <dd>
            <span className={a.debe ? "pronto" : undefined}>{a.debe ? `Debe ${pesos(a.debe)}` : "No debe nada"}</span>
            {a.proxima && <small>Falta pagar la de {fecha(a.proxima.mes, { month: "long" })}: {pesos(a.proxima.falta)}</small>}
            {(a.debe > 0 || a.proxima) && (
              <Link className="enlace" href={cuotas}>
                Cargar pago
              </Link>
            )}
          </dd>
        </div>
        <div>
          <dt>Teléfono</dt>
          <dd>
            {a.telefono ?? "Sin cargar"}
            {a.telefono ? (
              <a className="enlace" href={`https://wa.me/${a.telefono.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">
                Escribirle<span className="oculto"> por WhatsApp</span>
              </a>
            ) : (
              <button type="button" className="enlace" onClick={() => ir("editar")}>
                Cargarlo
              </button>
            )}
          </dd>
        </div>
        <div>
          <dt>Su app</dt>
          <dd>
            {a.cuenta ? "Tiene cuenta" : a.invitada ? `Invitada el ${diaYMes(a.invitada)}` : "Todavía no entra"}
            <button type="button" className="enlace" data-ir="enlace" onClick={() => ir("enlace")}>
              {a.cuenta || a.invitada ? "Cambiar o quitar" : "Darle acceso"}
            </button>
          </dd>
        </div>
      </dl>
      <div className="botones">
        <button type="button" className="boton" data-ir="pausar" onClick={() => ir("pausar")}>
          {a.pausa ? "Cambiar la vuelta" : "Pausar"}
        </button>
        <button type="button" className="boton suave" data-ir="editar" onClick={() => ir("editar")}>
          Editar datos
        </button>
        {!a.baja && borrar}
      </div>
    </div>
  );
}

// Array.from no parte al medio un nombre que empieza con un emoji.
const inicial = (a: Alumna) => Array.from(sinTildes(a.nombre))[0].toUpperCase();
const FILTROS: { nombre: string; ver?: string; es: (a: Alumna) => boolean }[] = [
  { nombre: "Todas", es: () => true },
  { nombre: "Para recuperar", es: (a) => a.recuperar.length > 0 },
  { nombre: "Deben", es: (a) => a.debe > 0 },
  { nombre: "En pausa", es: (a) => a.pausa !== null },
  { nombre: "Sin horario", es: (a) => a.horarios.length === 0 && !a.plan?.clases && !a.sueltas.length },
  { nombre: "Piden la baja", ver: "baja", es: (a) => a.baja !== null },
  { nombre: "Sin plan", ver: "sin-plan", es: (a) => !a.plan && (a.horarios.length > 0 || !a.sueltas.length) },
];

const POR_PAGINA = 10;

/** Agregarla y seguir con su plan, su turno y su pago en la misma ventana. */
function Alta({ nombre, alumnas, alAgregar, ...resto }: { nombre?: string; alumnas: Alumna[]; alAgregar?: (id: string) => void } & DeFicha) {
  const [id, setId] = useState("");
  const a = alumnas.find((x) => x.id === id);
  if (a)
    return (
      <>
        <h3>{a.nombre}</h3>
        <Ficha a={a} alta {...resto} />
      </>
    );
  return (
    <Accion accion={guardarAlumna} boton="Guardar alumna" limpiar onHecho={(r) => r.nueva && (alAgregar ?? setId)(r.nueva)}>
      <label>
        Nombre
        <input name="nombre" defaultValue={nombre} required />
      </label>
      <label>
        Teléfono (opcional)
        <input name="telefono" type="tel" autoComplete="off" />
      </label>
    </Accion>
  );
}


export function Alumnas({ alumnas, ver, abrir, alta, ...resto }: { alumnas: Alumna[]; /** El filtro con que se abre, desde un enlace. */ ver?: string; /** La ficha que se abre sola, y si todavía la están dando de alta. */ abrir?: string; alta?: boolean } & DeFicha) {
  const [recien, setRecien] = useState(abrir);
  const [buscar, setBuscar] = useState("");
  const [filtro, setFiltro] = useState(() => Math.max(0, FILTROS.findIndex((f) => ver && f.ver === ver)));
  const [pagina, setPagina] = useState(() => Math.max(0, Math.floor(alumnas.findIndex((a) => a.id === abrir) / POR_PAGINA)));
  const arriba = useRef<HTMLDivElement>(null);
  const buscador = useRef<HTMLInputElement>(null);
  const elegido = FILTROS[filtro];
  const vistas = alumnas.filter((a) => elegido.es(a) && sinTildes(a.nombre).includes(sinTildes(buscar.trim())));
  const paginas = Math.max(1, Math.ceil(vistas.length / POR_PAGINA));
  // Si se borra una alumna, la última página puede dejar de existir.
  const actual = Math.min(pagina, paginas - 1);
  const enPagina = vistas.slice(actual * POR_PAGINA, (actual + 1) * POR_PAGINA);
  const pasar = (n: number) => {
    setPagina(n);
    arriba.current?.focus();
  };
  const agregar = (id: string, texto: string, nombre?: string, alAgregar?: (id: string) => void) => (
    <Detalle
      id={id}
      titulo="Agregar alumna"
      perezoso
      className="boton"
      contenido={
        <Alta nombre={nombre} alumnas={alumnas} alAgregar={alAgregar} {...resto} />
      }
    >
      {texto}
    </Detalle>
  );
  return (
    <Avisos>
      <div className="titulo con-acciones">
        <h1>Alumnas</h1>
        <div className="acciones-titulo">
          <Link className="boton suave" href="/panel/turnos">Turnos fijos libres</Link>
          <Link className="boton suave" href="/panel/cargar">Cargar varias</Link>
          {agregar("alumna-nueva", "Agregar alumna")}
        </div>
      </div>
      <div className="formulario buscador">
        <label>
          Buscar por nombre
          <input ref={buscador} type="search" value={buscar} onChange={(e) => (setBuscar(e.target.value), setPagina(0))} autoComplete="off" />
        </label>
      </div>
      {alumnas.some((a) => !a.cuenta) && (
        <p>
          {alumnas.filter((a) => !a.cuenta).length === 1 ? "1 alumna todavía no tiene" : `${alumnas.filter((a) => !a.cuenta).length} alumnas todavía no tienen`} cuenta en la app. <Link className="enlace" href="/panel/invitar">Invitarlas una por una</Link>
        </p>
      )}
      {alumnas.length > 0 && (
        <div className="filtros" role="group" aria-label="Mostrar">
          {FILTROS.map((f, i) => (f.nombre !== "Piden la baja" || i === filtro || alumnas.some(f.es)) && (
            <button key={f.nombre} type="button" aria-pressed={i === filtro} onClick={() => (setFiltro(i), setPagina(0))}>
              {f.nombre} <span>{alumnas.filter(f.es).length}</span>
            </button>
          ))}
        </div>
      )}
      {/* Para el lector de pantalla: cuántas quedaron al buscar o filtrar. */}
      <p role="status" className="oculto">
        {(buscar.trim() || filtro > 0) && (vistas.length === 1 ? "1 alumna" : `${vistas.length} alumnas`)}
      </p>
      {vistas.length === 0 && (
        <div className="vacio">
          <h2>{!alumnas.length ? "Todavía no hay alumnas" : buscar.trim() ? "Ninguna alumna se llama así" : "No hay alumnas acá"}</h2>
          {!alumnas.length && <p>Agregalas de a una, o todas juntas con «Cargar varias».</p>}
          {buscar.trim() && filtro > 0 && <p>Estás buscando solo en «{elegido.nombre}».</p>}
          {buscar.trim() && alumnas.length > 0 && (
            <div className="botones">
              <button type="button" className="boton suave" onClick={() => (setBuscar(""), buscador.current?.focus())}>
                Borrar la búsqueda
              </button>
              {!alumnas.some((a) => sinTildes(a.nombre).includes(sinTildes(buscar.trim()))) && agregar("alumna-buscada", `Agregar a «${buscar.trim()}»`, buscar.trim(), setRecien)}
            </div>
          )}
        </div>
      )}
      <div ref={arriba} tabIndex={-1} className="lista-alumnas" role="group" aria-label={`Alumnas, página ${actual + 1} de ${paginas}`}>
        {/* Una sola lista: si cambia de letra al corregir el nombre, la ficha abierta sigue abierta. */}
        <ul className="alumnas">
          {enPagina.map((a, i) => {
            const primera = i === 0 || inicial(a) !== inicial(enPagina[i - 1]);
            return (
              <li key={a.id} className={primera ? "primera" : undefined}>
                {primera && <h2>{inicial(a)}</h2>}
                <Detalle id={`alumna-${a.id}`} titulo={a.nombre} perezoso yaAbierto={a.id === recien} className="fila" contenido={<Ficha a={a} alta={a.id === recien && (alta || !abrir)} {...resto} />}>
                  <span className="quien">
                    <strong>{a.nombre}</strong>
                    <small>{a.plan?.clases && !a.horarios.length ? a.plan.nombre : textoHorarios(a)}</small>
                  </span>
                  <span className="marcas">
                    {a.baja && <small className="pronto">Pidió la baja</small>}
                    {a.pausa && <small>{textoPausa(a.pausa)}</small>}
                    {a.congelada && <small>Congelada</small>}
                    {a.recuperar.length > 0 && <small>{a.recuperar.length} para recuperar</small>}
                    {a.debe > 0 && <small className="pronto">Debe {pesos(a.debe)}</small>}
                  </span>
                </Detalle>
              </li>
            );
          })}
        </ul>
      </div>
      {paginas > 1 && (
        <nav className="paginas" aria-label="Páginas de alumnas">
          <button type="button" className="boton suave" disabled={actual === 0} onClick={() => pasar(actual - 1)}>
            Anterior
          </button>
          <span>
            {actual + 1} de {paginas}
          </span>
          <button type="button" className="boton suave" disabled={actual === paginas - 1} onClick={() => pasar(actual + 1)}>
            Siguiente
          </button>
        </nav>
      )}
    </Avisos>
  );
}
