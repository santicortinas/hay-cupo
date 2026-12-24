export type Cama =
  | { estado: "fija" | "recupera" | "plan" | "suelta"; nombre: string; lugar: string }
  | { estado: "libre"; falta?: string; /** No tiene fija: se puede dar todas las semanas. Solo para la dueña. */ fijo?: boolean; /** Se puede dar fija solo esas semanas. */ mitad?: Semanas };

export type Falta = {
  lugar: string;
  nombre: string;
  cama: number;
  /** "2026-12-21T14:05", en hora argentina. null: no avisó. */
  avisada: string | null;
  // Solo para la dueña; a la profe le llegan en null.
  aTiempo: boolean | null;
  /** Volvió antes de la pausa y ese día otra ya tenía su lugar. */
  cubierta: boolean;
  /** La recuperación que ganó y todavía no usó. */
  recuperacion: string | null;
};

export type Cambio = { que: string; alumna: string; quien: string; cuando: string; avisada: string | null };

export type Clase = {
  id: string;
  fecha: string;
  hora: string;
  profe: string;
  profeId: string;
  camas: Cama[];
  faltas: Falta[];
  /** Quién cambió qué. Vacío para la profe. */
  cambios: Cambio[];
  cancelada: string | null;
  empezo: boolean;
  termino: boolean;
  /** Hasta cuándo se puede avisar sin perder la clase, "2026-12-21T06:00". Solo para la dueña. */
  limite: string | null;
  /** Si está cancelada, las que iban a venir. Vacío para la profe. */
  avisar: { id: string; nombre: string; telefono: string | null; /** El estudio cerró sin que la recupere. */ pierde: boolean }[];
  /** Se pueden cargar y corregir faltas: hasta una semana después. */
  cambiable: boolean;
  /** Si está cancelada y su horario se sigue dando. */
  reabrible: boolean;
};

export type Profe = { id: string; nombre: string; duena: boolean; provisoria: boolean; frase: string | null; foto: string | null };

export type Cobros = { cobraPausa: boolean; /** Reservan solo lo que ya pagaron. */ exigePago: boolean; alumnaVe: boolean; alias: string | null };

export type Pago = {
  id: string; monto: number; fecha: string; medio: string; quien: string | null;
  anulado: { motivo: string; quien: string; cuando: string } | null;
};

export type Cuota = {
  id: string; alumna: string; nombre: string; activa: boolean; telefono: string | null; mes: string; monto: number; pagado: number;
  suelta: boolean; /** Una venta de clases sueltas que se anuló. */ anulada: boolean; plan: string | null; vence: string; vencida: boolean; /** Cuándo se le mandó el último recordatorio. */ recordada: string | null; pagos: Pago[];
  cambios: { antes: number; despues: number; motivo: string; quien: string; cuando: string }[];
};

export type Reglas = { horas: number; dias: number; max: number };

/** Una clase con lugar donde la alumna puede recuperar. */
export type Opcion = { clase: string; fecha: string; hora: string; profe: string; libres: number };

/** Una alumna que puede venir a una clase: a recuperar, o con las clases de su plan del mes. */
export type Candidata = { alumna: string; nombre: string } & ({ recuperacion: string; vence: string; suelta: boolean } | { recuperacion: null; quedan: number });

export type HorarioDelMes = { dia: number; hora: string; clases: number; lugares: number; ocupados: number };

export type Horario = {
  id: string;
  dia: number;
  hora: string;
  profe: string;
  profeId: string;
  /** Por cama, en orden, sus fijas: ninguna, una, o dos que se alternan. */
  camas: { alumnaId: string; nombre: string; enPausa: boolean; semanas: Semanas | null }[][];
  /** Las clases que ya están creadas, y si queda alguna cama. */
  vienen: { fecha: string; llena: boolean }[];
};

/** Las dos semanas del mes en que viene. */
export type Semanas = 1 | 2;
export const SEMANAS = { 1: "1ª y 3ª semana", 2: "2ª y 4ª semana" };
/** Si una fija de esas semanas viene en esa fecha. La quinta semana no es de ninguna de las dos. */
export function toca(semanas: Semanas | null, fecha: string) {
  const n = Math.ceil(Number(fecha.slice(8)) / 7);
  return !semanas || (n <= 4 && n % 2 === semanas % 2);
}
/** Cuándo arranca una fija nueva, y qué días no tiene lugar porque la clase ya está completa. */
export function arranque(h: Horario, semanas: Semanas | null, a?: Alumna) {
  const enPausa = (f: string) => !!a?.pausa && f >= a.pausa.desde && f < a.pausa.vuelve;
  // Donde ya reservó suelta tiene lugar, aunque la clase esté completa.
  const llena = (c: Horario["vienen"][number]) => c.llena && !a?.reservas.some((r) => r.fecha === c.fecha && r.hora === h.hora);
  const suyas = h.vienen.filter((c) => toca(semanas, c.fecha) && !enPausa(c.fecha));
  return { arranca: suyas.find((c) => !llena(c))?.fecha, llenas: suyas.filter(llena).map((c) => c.fecha) };
}
/** Qué queda sin fija en una cama. 0: todas las semanas; null: nada. */
export const quedaLibre = (fijas: { semanas: Semanas | null }[]): Semanas | 0 | null =>
  !fijas.length ? 0 : fijas.length === 1 && fijas[0].semanas ? (fijas[0].semanas === 1 ? 2 : 1) : null;
/** De los lugares libres de unas clases, cuáles se pueden dar como fijos y cuáles son solo por ese día. */
export function libresPorTipo(clases: Clase[]) {
  const libre = clases.flatMap((c) => (c.cancelada || c.empezo ? [] : c.camas)).filter((k) => k.estado === "libre");
  const fijos = libre.filter((k) => k.fijo).length;
  return { fijos, sueltos: libre.length - fijos };
}

/** "el lunes 28 de diciembre y el lunes 4 de enero" */
export const losDias = (fechas: string[]) =>
  new Intl.ListFormat("es").format(fechas.map((f) => `el ${diaSemana(f).toLowerCase()} ${diaYMes(f)}`));

/** Qué cama darle, o 0. La quincenal completa primero una que ya comparte otra, y deja las enteras para quien viene siempre. */
export function camaPara(h: Horario, semanas: string) {
  const quedan = h.camas.map(quedaLibre);
  const media = semanas ? quedan.indexOf(Number(semanas) as Semanas) : -1;
  return (media >= 0 ? media : quedan.indexOf(0)) + 1;
}

export type Alumna = {
  id: string;
  nombre: string;
  telefono: string | null;
  horarios: { id: string; dia: number; hora: string; semanas: Semanas | null }[];
  pausa: { desde: string; vuelve: string; empezo: boolean } | null;
  /** Hasta cuándo puede usar cada clase que tiene para recuperar. */
  recuperar: string[];
  /** La que vence primero. */
  recuperacion: string | null;
  /** Lo mismo, para las clases sueltas que compró. */
  sueltas: string[];
  suelta: string | null;
  /** Cuántas de esas no pagó. */
  sinPagar: number;
  /** Las que ya eligió, además de su horario fijo. */
  reservas: { fecha: string; hora: string; con: "recupera" | "suelta" | "plan" }[];
  debe: number;
  /** Lo que falta pagar de la cuota del mes que viene, si ya está creada. No cuenta como deuda. */
  proxima: { mes: string; falta: number } | null;
  /** Por semana (veces) o por mes (clases); usadas es de este mes. */
  plan: { id: string; nombre: string; veces: number | null; clases: number | null; usadas: number; precio: number; nuevo: PrecioNuevo | null } | null;
  /** No puede reservar sola. */
  congelada: boolean;
  /** Si ya tiene la cuota de este mes. */
  conCuota: boolean;
  /** Cuándo se creó la invitación que todavía no usó. */
  invitada: string | null;
  cuenta: boolean;
  /** Cuándo pidió dejar el estudio. */
  baja: string | null;
};

/** Lo que ve la alumna en /mi. */
export type PanelAlumna = {
  nombre: string;
  estudio: string;
  horas: number;
  /** Cuántas puede recuperar por mes, y cuántas lleva este. */
  max: number;
  recuperadas: number;
  whatsapp: string | null;
  pausa: { desde: string; vuelve: string } | null;
  recuperar: string[];
  /** Cuándo vence cada clase suelta que le queda. */
  sueltas: string[];
  /** Solo si su plan es por mes. Las usadas incluyen las reservadas. */
  plan: { clases: number; usadas: number; proximo: number } | null;
  frenada: boolean;
  /** Qué le falta pagar para reservar. Nada, si el estudio no pide el pago antes. */
  impago: { vencida: boolean; este: boolean; proximo: boolean; sueltas: number } | null;
  /** Tiene una cuota vencida, si el estudio le muestra las cuotas. */
  debeVencida: boolean;
  /** Sus turnos fijos. */
  fijos: { dia: number; hora: string; profe: string; semanas: Semanas | null }[];
  /** Cuándo pidió dejar el estudio. */
  baja: string | null;
  clases: { lugar: string; fecha: string; hora: string; profe: string; recupera: boolean; suelta: boolean; cubierta: boolean; delPlan: boolean; cancelada: boolean; falta: boolean; /** Avisó que no va, y todavía se puede arrepentir. */ puedeVolver: boolean; /** Por qué no puede. */ motivo: string | null; /** El estudio cerró y no se recupera. */ pierde: boolean; /** Avisó a tiempo. Nada, si no avisó. */ sinPerder: boolean | null; aTiempo: boolean }[];
  opciones: { clase: string; fecha: string; hora: string; profe: string; libre: boolean; alerta: boolean; /** Ya pasó el límite para arrepentirse. */ tarde: boolean }[];
};

/** Lo que tiene que pagar para poder reservar, en palabras. */
export function porPagar(p: PanelAlumna, hoy: string) {
  const i = p.impago;
  if (!i) return [];
  const cuando = "cuando tu estudio cargue el pago.";
  if (i.vencida) return [`Tenés una cuota vencida. Vas a poder reservar ${cuando}`];
  return [
    ...(i.este ? [`Tu plan de ${fecha(hoy, { month: "long" })} todavía no está pago. Vas a poder reservar ${cuando}`] : []),
    ...(i.sueltas ? [`Tenés ${enSueltas(i.sueltas)} sin pagar. Vas a poder ${i.sueltas === 1 ? "usarla" : "usarlas"} ${cuando}`] : []),
  ];
}

/** Una clase del estudio, pueda reservarla o no. `profe` es su id. */
export type ClaseAgenda = { clase: string; fecha: string; hora: string; profe: string; lugar: boolean; va: boolean };

/** Lo del estudio que ve la alumna, y su teléfono. */
export type EstudioAlumna = {
  telefono: string | null;
  queLlevar: string | null;
  /** La dirección de la página, si ofrece clase de prueba. */
  invitar: string | null;
  novedades: string[];
  profes: { id: string; nombre: string; frase: string | null; foto: number | null }[];
  opinar: { lugar: string; fecha: string; hora: string; profe: string } | null;
};

export const PUNTAJES = ["Mala", "Regular", "Buena", "Muy buena", "Excelente"];

export const mapa = (direccion: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion)}`;

const enArgentina = (ms: number) => new Date(ms - 3 * 3_600_000).toISOString();
export const fechaDe = (ms: number) => enArgentina(ms).slice(0, 10);
export const horaDe = (ms: number) => enArgentina(ms).slice(11, 16);

/** Lo que comparten las pestañas de la alumna. */
export type Progreso = {
  nombre: string;
  estudio: string;
  hoy: string;
  vePlan: boolean;
  /** Las clases que le tocan este mes, en cuántas está anotada y a cuántas de esas ya fue. */
  mes: { total: number; anotadas: number; hechas: number };
  /** Las de este mes, de a una. Una recuperada lleva el día en que la recupera. */
  dias: { fecha: string; estado: "hecha" | "anotada" | "falta" | "cancelada" }[];
  anio: number;
  total: number;
  racha: number;
  hitos: { n: number; fecha: string }[];
  historial: { id: string; fecha: string; hora: string; profe: string; recupera: boolean; cancelada: boolean; falta: boolean }[];
};

/** Lo que ve la alumna de sus pagos. */
export type Plan = {
  planes: (PlanPublico & { suyo: boolean })[];
  alias: string | null;
  cuotas: { mes: string; suelta: boolean; anulada: boolean; plan: string | null; monto: number; pagado: number; vence: string; /** El día que empezó, si no paga el mes entero. */ desde: string | null; /** Por qué no es el precio del plan. */ porque: "mano" | "pausa" | "parte" | "antes" | null; vencida: boolean; pagos: { monto: number; fecha: string; medio: string }[] }[];
};

/** Un plan como lo ven las alumnas. Con `sueltas` es un paquete: se paga una vez y vence a los `dias`. */
export type PlanPublico = { nombre: string; descripcion: string | null; precio: number; /** El que rige más adelante, si ya se anunció. */ nuevo: PrecioNuevo | null; sueltas: number | null; dias: number | null };
export type PrecioNuevo = { precio: number; desde: string };

/** Un plan que ofrece el estudio, y cuántas alumnas lo tienen. Es por semana (veces), por mes (clases) o un paquete (sueltas). */
export type PlanEstudio = PlanPublico & { id: string; veces: number | null; clases: number | null; activo: boolean; visible: boolean; alumnas: number; /** Con un precio nuevo por delante: a quiénes no les llega el aviso, porque no tienen cuenta. */ sinCuenta: { id: string; nombre: string; telefono: string | null; desde: string }[] };

type CambioPrecio = { plan: string; /** Nada si al final no cambia. */ desde: string | null; /** Nada si el estudio no muestra los precios. */ antes: number | null; ahora: number | null };
/** El primer día del mes que está `n` meses después. */
export const primeroDe = (iso: string, n: number) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 10);
const mesAntes = (iso: string) => primeroDe(iso, -1);
/** Para la que no tiene cuenta y no recibe el aviso en la app. */
export const mensajePrecio = (nombre: string, plan: string, antes: number, ahora: number, desde: string) =>
  `Hola ${nombre.split(" ")[0]}! Te aviso con tiempo: desde ${fecha(desde, { month: "long" })}, tu plan «${plan}» pasa de ${pesos(antes)} a ${pesos(ahora)} por mes. Hasta ${fecha(mesAntes(desde), { month: "long" })} seguís pagando ${pesos(antes)}.`;

/** Clases por mes de un pase libre: sin tope. */
export const LIBRE = 999;
export type TipoPlan = "semana" | "mes" | "sueltas" | "libre";
export const tipoDe = (p: PlanEstudio): TipoPlan => (p.sueltas ? "sueltas" : p.veces ? "semana" : p.clases === LIBRE ? "libre" : "mes");
export const enDias = (n: number) => (n === 1 ? "1 día" : `${n} días`);
export const enSueltas = (n: number) => (n === 1 ? "1 clase suelta" : `${n} clases sueltas`);
export const nombrePlan = (tipo: TipoPlan, n: number) =>
  tipo === "libre" ? "Pase libre" : tipo === "sueltas" ? enSueltas(n) : tipo === "mes" ? (n === 1 ? "1 clase por mes" : `${n} clases por mes`) : n === 1 ? "1 vez por semana" : `${n} veces por semana`;

/** Lo que queda del mes contando hoy, redondeado a $100. */
export function proporcional(precio: number, hoy: string) {
  const [anio, mes, dia] = hoy.split("-").map(Number);
  const dias = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return Math.max(100, Math.round((precio * (dias - dia + 1)) / dias / 100) * 100);
}

/** Lo que devuelve cada acción: un error para corregir o un aviso de que quedó hecho. */
export type Resultado = { error?: string; aviso?: string; /** No se guardó: otra pantalla lo había cambiado. */ viejo?: boolean; /** La alumna que se acaba de agregar. */ nueva?: string; clave?: { mail?: string; clave: string } } | null;

export const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

/** Celular argentino como lo pide WhatsApp: +549 y diez números. Con "+" adelante se acepta de otro país. */
export function normalizarTelefono(texto: string) {
  const n = texto.replace(/\D/g, "");
  const local = n.replace(/^(549?(?=\d{10}$)|0)/, "");
  // "15 2345-6789" también tiene diez números, pero le falta el código de área.
  if (local.length === 10 && !local.startsWith("15")) return `+549${local}`;
  return /^\s*\+(?!54)/.test(texto) && n.length >= 8 && n.length <= 15 ? `+${n}` : null;
}

/** Igual que sin_tildes en la base: la ñ sigue siendo otra letra. */
export const comparar = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase().replace(/[áéíóúü]/g, (c) => "aeiouu"["áéíóúü".indexOf(c)]);
export type FilaPlantilla = { nombre: string; telefono: string; plan: string };

/** Mensaje para la alumna. Lo manda la dueña desde su WhatsApp. */
export function enlaceWhatsApp(
  telefono: string,
  { nombre, vence, suelta, cancelada, opciones }: { nombre: string; vence: string; suelta?: boolean; cancelada: string | null; opciones: Opcion[] },
) {
  const cuando = (iso: string) => `${diaSemana(iso).toLowerCase()} ${diaYMes(iso)}`;
  const texto = [
    `Hola ${nombre.split(" ")[0]}! ${cancelada ? `Cancelamos la clase del ${cuando(cancelada)}, así que tenés` : "Tenés"} una clase ${suelta ? "suelta para usar" : "para recuperar"} hasta el ${cuando(vence)}.`,
    ...(opciones.length
      ? ["Hay lugar en:", ...opciones.slice(0, 6).map((o) => `- ${cuando(o.fecha)}, ${o.hora}, con ${o.profe}`),
         opciones.length > 6 ? "Si ninguno te sirve, hay más. ¿Cuál preferís?" : "¿Cuál preferís?"]
      : ["Por ahora no tengo una clase para ofrecerte. Te aviso cuando haya una."]),
  ].join("\n");
  return `https://wa.me/${telefono.replace(/\D/g, "")}?text=${encodeURIComponent(texto)}`;
}

/** Aviso de una clase cancelada. No lleva el motivo: puede nombrar a alguien. */
/** Un mensaje de la alumna a su estudio, listo para mandar. */
export const escribirle = (whatsapp: string, texto: string) => `https://wa.me/${whatsapp.slice(1)}?text=${encodeURIComponent(`Hola! ${texto}`)}`;

export const enlaceCancelada = (telefono: string, nombre: string, c: Pick<Clase, "fecha" | "hora">, pierde: boolean) =>
  `https://wa.me/${telefono.replace(/\D/g, "")}?text=${encodeURIComponent(`Hola ${nombre.split(" ")[0]}! Se canceló la clase del ${diaSemana(c.fecha).toLowerCase()} ${diaYMes(c.fecha)}, ${c.hora}.${pierde ? " Ese día el estudio cierra y la clase no se recupera." : " No la perdés: la podés tomar otro día."}`)}`;

/** Recordatorio de una cuota sin pagar. También lo manda la dueña. */
export function enlaceRecordatorio(telefono: string, cuotas: Cuota[], alias: string | null) {
  const [{ nombre, suelta, monto, pagado, vence, vencida }] = cuotas;
  const que = (q: Cuota) => (q.suelta ? `tus clases (${q.plan})` : `la cuota de ${fecha(q.mes, { month: "long" })}`);
  const total = cuotas.reduce((s, q) => s + q.monto - q.pagado, 0);
  const debe = cuotas.length > 1 ? `están pendientes: ${cuotas.map((q) => `${que(q)}, ${pesos(q.monto - q.pagado)}`).join("; ")}. En total, ${pesos(total)}.`
    : `${pagado ? "falta pagar una parte de" : "está pendiente"} ${suelta ? `lo de ${que(cuotas[0])}` : que(cuotas[0])}: ${pesos(monto - pagado)}. ${vencida ? "Venció" : "Vence"} el ${diaYMes(vence)}.`;
  const texto = `Hola ${nombre.split(" ")[0]}! Te recuerdo que ${debe}${alias ? ` Podés transferir a ${alias}.` : ""} Si ya la pagaste, avisame. Gracias!`;
  return `https://wa.me/${telefono.replace(/\D/g, "")}?text=${encodeURIComponent(texto)}`;
}

export const libres = (c: Clase) =>
  c.cancelada || c.empezo ? 0 : c.camas.filter((k) => k.estado === "libre").length;

/** Cómo se dibuja una cama en chico: fija, suelta, libre para dar fija o libre solo ese día. */
export const claseCama = (k: Cama) => (k.estado === "libre" ? (k.fijo === false ? "libre solo-hoy" : "libre") : k.estado === "fija" ? "fija" : "suelta");

export const textoLibres = (n: number) => (n === 0 ? "Completa" : n === 1 ? "1 libre" : `${n} libres`);

/** Cómo está una clase que no se canceló. En una que ya empezó no se ofrecen lugares. */
export const comoEsta = (c: Clase) => (c.termino ? "Terminó" : c.empezo ? "En curso" : textoLibres(libres(c)));

// Las fechas llegan de PostgreSQL ya en hora argentina, como "2026-12-21".
export const fecha = (iso: string, opciones: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-AR", { ...opciones, timeZone: "UTC" }).format(new Date(iso));

export const diaYMes = (iso: string) => fecha(iso, { day: "numeric", month: "long" });

export const diaSemana = (iso: string) => {
  const d = fecha(iso, { weekday: "long" });
  return d[0].toUpperCase() + d.slice(1);
};

/** Negro o blanco, el que más contraste sobre ese color. Siempre pasa el mínimo de lectura. */
export const letraSobre = (color: string) => (luz(color) > 0.179 ? "#000000" : "#ffffff");

/** Un color que casi no se distingue del fondo lleva borde gris, para que el botón se vea como botón. */
export const bordeDe = (color: string) =>
  `light-dark(${luz(color) > 0.3 ? "var(--campo)" : color}, ${luz(color) < 0.136 ? "var(--campo)" : color})`;

function luz(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** "48.000" o "$ 48000" a 48000. null si no es un monto en pesos enteros: "48.5" no se adivina. */
export function leerMonto(escrito: string) {
  const s = escrito.replace(/[$\s]/g, "");
  return /^(\d{1,8}|\d{1,3}(\.\d{3}){1,2})$/.test(s) ? Number(s.replaceAll(".", "")) : null;
}

export const enPesos = (n: number) => n.toLocaleString("es-AR");

export const pesos = (n: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);

/** Lo que cada estudio eligió en su página. null: todavía no eligió nada. */
export type MarcaEstudio = { color: string; logo: string | null; direccion: string | null; whatsapp: string | null } | null;

/** El color del estudio para los botones principales. Al pasar por encima se aleja de la letra: el contraste nunca baja. */
export function coloresDe(marca: MarcaEstudio) {
  if (!marca) return undefined;
  const letra = letraSobre(marca.color);
  return {
    "--acento": marca.color, "--acento-borde": bordeDe(marca.color), "--acento-letra": letra,
    "--acento-encima": `color-mix(in srgb, ${marca.color} 85%, ${letra === "#ffffff" ? "#000000" : "#ffffff"})`,
  } as React.CSSProperties;
}

type CosaAviso = { fecha: string | null; hora: string; dia: number | null; nuevoDia: number | null; nuevaHora: string | null; alumna: string | null; /** El estudio cerró sin que se recupere. */ pierde?: boolean; /** Solo en el resumen y en los pagos. */ datos?: ResumenDia | null };
export type AvisoGuardado = {
  tipo: "cancelada" | "reabierta" | "asignada" | "sacada" | "falta" | "falta_tarde" | "horario_nuevo" | "horario_sacado" | "horario_baja" | "horario_cambio" | "horario_soltada" | "baja" | "resumen" | "pago" | "vuelve" | "cuotas" | "precio";
  creado: string;
  visto: boolean;
  /** Las clases o los horarios de un mismo cambio. */
  cosas: CosaAviso[];
};

/** Lo que hay para resolver hoy. Solo cantidades: ni montos ni nombres. */
export type ResumenDia = { vencidas: number; recuperan: number; libres: number; sinPlan: number; bajas: number };
export const lineasResumen = (r: ResumenDia) =>
  ([
    [r.bajas, "alumna pidió la baja", "alumnas pidieron la baja", "/panel/alumnas?ver=baja"],
    [r.vencidas, "alumna tiene la cuota vencida", "alumnas tienen la cuota vencida", "/panel/cuotas"],
    [r.recuperan, "clase para recuperar vence esta semana", "clases para recuperar vencen esta semana", "/panel/hoy#recuperan"],
    [r.libres, "lugar libre mañana", "lugares libres mañana", "/panel/semana"],
    [r.sinPlan, "alumna con horario fijo no tiene plan", "alumnas con horario fijo no tienen plan", "/panel/alumnas?ver=sin-plan"],
  ] as const).filter(([n]) => n > 0).map(([n, una, varias, ir]) => ({ texto: `${n} ${n === 1 ? una : varias}`, ir }));

const lunesDe = (iso: string) => Math.floor((Date.parse(iso) / 86_400_000 + 3) / 7);
/** Adónde lleva cada aviso de la campanita. */
export function irDe({ tipo, cosas }: Pick<AvisoGuardado, "tipo" | "cosas">, alumna: boolean, hoy: string): { ir: string; ver: string } {
  if (alumna && tipo === "pago") return { ir: "/mi/reservar", ver: "Ver los horarios" };
  if (alumna && tipo === "precio" && (cosas[0].datos as unknown as CambioPrecio).ahora !== null) return { ir: "/mi/plan", ver: "Ver mi plan" };
  if (alumna) return tipo === "cancelada" || tipo === "horario_soltada" ? { ir: "/mi/reservar", ver: "Elegir otra clase" } : { ir: "/mi", ver: "Ver mis clases" };
  if (tipo === "cuotas") return { ir: (cosas[0].datos as unknown as { mes: string }).mes > hoy ? "/panel/cuotas?mes=1" : "/panel/cuotas", ver: "Ver las cuotas" };
  if (tipo === "baja") return { ir: "/panel/alumnas?ver=baja", ver: "Ver quién la pidió" };
  const semana = cosas[0].fecha ? lunesDe(cosas[0].fecha) - lunesDe(hoy) : 0;
  return { ir: semana ? `/panel/semana?semana=${semana}` : "/panel/semana", ver: "Ver la semana" };
}

/** Lo que dice un aviso, igual en la app y en el celular. Sin motivos ni deudas: se ve con la pantalla bloqueada. */
export function textoAviso({ tipo, cosas }: Pick<AvisoGuardado, "tipo" | "cosas">, alumna: boolean): { titulo: string; texto: string } {
  const [c] = cosas;
  const n = cosas.length;
  const cual = (x: CosaAviso) => (x.fecha ? `${diaSemana(x.fecha)} ${diaYMes(x.fecha)}, ${x.hora}` : `${x.dia ? DIAS[x.dia - 1] : ""} a las ${x.hora}`);
  const cuales = cosas.slice(0, 3).map(cual).join("; ") + (n > 3 ? ` y ${n - 3} más.` : ".");
  switch (tipo) {
    case "cancelada":
      return { titulo: n === 1 ? "Se canceló tu clase" : `Se cancelaron ${n} clases tuyas`, texto: cuales + (!alumna ? "" : cosas.every((x) => x.pierde) ? (n === 1 ? " Tu estudio cierra ese día y no se recupera." : " Tu estudio cierra esos días y no se recuperan.") : cosas.some((x) => x.pierde) ? " Entrá a ver cuáles podés tomar otro día." : " No la perdés: la podés tomar otro día.") };
    case "reabierta":
      return { titulo: n === 1 ? "Al final hay clase" : `Al final se dan ${n} clases`, texto: cuales + (alumna ? " Entrá a ver si seguís anotada." : "") };
    case "asignada":
      return { titulo: n === 1 ? "Te asignaron una clase" : `Te asignaron ${n} clases`, texto: cuales };
    case "sacada":
      return { titulo: n === 1 ? "Una clase tuya la da otra profe" : `${n} clases tuyas las da otra profe`, texto: cuales };
    case "falta":
      return { titulo: "Hoy falta una alumna", texto: `${c.alumna} no va a la clase de las ${c.hora}.` };
    case "falta_tarde":
      return { titulo: "Una falta sobre la hora", texto: `${c.alumna} no va a la clase del ${cual(c).toLowerCase()}.` };
    case "horario_nuevo":
      return { titulo: "Tenés un horario nuevo", texto: `Todas las semanas: ${cuales}` };
    case "horario_sacado":
      return { titulo: "Un horario tuyo pasó a otra profe", texto: cuales };
    case "horario_baja":
      return { titulo: "Ya no se da un horario tuyo", texto: cuales + (alumna ? " Hablá con tu estudio para elegir otro." : "") };
    case "horario_cambio":
      return { titulo: "Cambió un horario tuyo", texto: `Antes: ${cual(c)}. Ahora: ${cual({ ...c, dia: c.nuevoDia, hora: c.nuevaHora ?? c.hora })}.` };
    case "horario_soltada":
      return { titulo: "Se movió una clase que habías reservado", texto: `Era ${cuales.toLowerCase()} Ya no tenés ese lugar, pero la clase no la perdés: elegí otra en Reservar.` };
    case "vuelve":
      return { titulo: n === 1 ? "Se liberó tu lugar" : `Se liberó tu lugar en ${n} clases`, texto: `${cuales} Ya estás anotada de nuevo. Si no podés ir, avisá.` };
    case "pago": {
      const { mes, suelta } = c.datos as unknown as { mes: string; suelta: boolean };
      return { titulo: "Tu estudio cargó tu pago", texto: suelta ? "Ya podés usar tus clases sueltas." : `Tu cuota de ${fecha(mes, { month: "long" })} está paga.` };
    }
    case "precio": {
      const { plan, desde, antes, ahora } = c.datos as unknown as CambioPrecio;
      if (!desde) return { titulo: "Tu plan no cambia de precio", texto: `Tu estudio dejó sin efecto el cambio de «${plan}».${ahora === null ? "" : ` Seguís pagando ${pesos(ahora)} por mes.`}` };
      const mes = fecha(desde, { month: "long" });
      return {
        titulo: `Tu plan cambia de precio en ${mes}`,
        texto: ahora === null ? `«${plan}» cambia de precio desde ${mes}. Preguntale a tu estudio cuánto vas a pagar.` : `Hasta ${fecha(mesAntes(desde), { month: "long" })} pagás ${pesos(antes!)} por mes. Desde ${mes}, ${pesos(ahora)}.`,
      };
    }
    case "cuotas": {
      const { mes, n: creadas } = c.datos as unknown as { mes: string; n: number };
      return { titulo: `Ya están las cuotas de ${fecha(mes, { month: "long" })}`, texto: creadas === 1 ? "Creamos la de 1 alumna, con el precio de su plan." : `Creamos las de ${creadas} alumnas, con el precio de su plan.` };
    }
    case "baja":
      return { titulo: "Una alumna quiere dejar el estudio", texto: `${c.alumna} lo pidió desde su app. No cambia nada hasta que lo confirmes en su ficha.` };
    case "resumen":
      return { titulo: "Tu resumen de hoy", texto: lineasResumen(c.datos!).map((l) => `${l.texto}.`).join(" ") };
  }
}

/** El color de cada clase es el de la luz a esa hora. Son las clases de globals.css. */
export const MOMENTOS = { "luz-manana": "Mañana", "luz-tarde": "Tarde", "luz-noche": "Noche" };
export const luzDeHora = (hora: string): keyof typeof MOMENTOS => (hora < "13" ? "luz-manana" : hora < "19" ? "luz-tarde" : "luz-noche");

/** "lunes 08:00, con Romina; miércoles 08:00, con Romina" */
export const textoFijos = (fijos: PanelAlumna["fijos"]) =>
  fijos.map((f) => `${DIAS[f.dia - 1].toLowerCase()} ${f.hora}, con ${f.profe}${f.semanas ? ` (${SEMANAS[f.semanas]})` : ""}`).join("; ");
