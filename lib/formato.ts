export type Cama =
  | { estado: "fija" | "recupera" | "plan"; nombre: string; lugar: string }
  | { estado: "libre"; falta?: string };

export type Falta = {
  lugar: string;
  nombre: string;
  cama: number;
  /** "2026-12-21T14:05", en hora argentina. null: no avisó. */
  avisada: string | null;
  // Solo para la dueña; a la profe le llegan en null.
  aTiempo: boolean | null;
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
  /** Se pueden cargar y corregir faltas: hasta una semana después. */
  cambiable: boolean;
};

export type Profe = { id: string; nombre: string; duena: boolean; provisoria: boolean };

export type Cobros = { cobraPausa: boolean; alumnaVe: boolean; alias: string | null };

export type Pago = {
  id: string; monto: number; fecha: string; medio: string; quien: string | null;
  anulado: { motivo: string; quien: string; cuando: string } | null;
};

export type Cuota = {
  id: string; nombre: string; activa: boolean; telefono: string | null; mes: string; monto: number; pagado: number;
  plan: string | null; vence: string; vencida: boolean; pagos: Pago[];
  cambios: { antes: number; despues: number; motivo: string; quien: string; cuando: string }[];
};

export type Reglas = { horas: number; dias: number; max: number };

/** Una clase con lugar donde la alumna puede recuperar. */
export type Opcion = { clase: string; fecha: string; hora: string; profe: string; libres: number };

/** Una alumna que puede venir a una clase: a recuperar, o con las clases de su plan del mes. */
export type Candidata = { alumna: string; nombre: string } & ({ recuperacion: string; vence: string } | { recuperacion: null; quedan: number });

export type HorarioDelMes = { dia: number; hora: string; clases: number; lugares: number; ocupados: number };

export type Horario = {
  id: string;
  dia: number;
  hora: string;
  profe: string;
  profeId: string;
  /** Una por cama, en orden. null: no tiene alumna fija. */
  camas: ({ alumnaId: string; nombre: string; enPausa: boolean } | null)[];
};

export type Alumna = {
  id: string;
  nombre: string;
  telefono: string | null;
  horarios: { id: string; dia: number; hora: string }[];
  pausa: { desde: string; vuelve: string; empezo: boolean } | null;
  /** Hasta cuándo puede usar cada clase que tiene para recuperar. */
  recuperar: string[];
  debe: number;
  /** Por semana (veces) o por mes (clases); usadas es de este mes. */
  plan: { id: string; nombre: string; veces: number | null; clases: number | null; usadas: number; precio: number } | null;
  /** No puede reservar sola. */
  congelada: boolean;
  /** Si ya tiene la cuota de este mes. */
  conCuota: boolean;
  /** Cuándo se creó la invitación que todavía no usó. */
  invitada: string | null;
  cuenta: boolean;
};

/** Lo que ve la alumna en /mi. */
export type PanelAlumna = {
  nombre: string;
  estudio: string;
  horas: number;
  whatsapp: string | null;
  pausa: { desde: string; vuelve: string } | null;
  recuperar: string[];
  /** Solo si su plan es por mes. Las usadas incluyen las reservadas. */
  plan: { clases: number; usadas: number; proximo: number } | null;
  frenada: boolean;
  clases: { lugar: string; fecha: string; hora: string; profe: string; recupera: boolean; delPlan: boolean; cancelada: boolean; falta: boolean; aTiempo: boolean }[];
  opciones: { clase: string; fecha: string; hora: string; profe: string; libre: boolean; alerta: boolean }[];
};

/** Lo que comparten las tres pestañas de la alumna. */
export type Progreso = {
  nombre: string;
  estudio: string;
  hoy: string;
  vePlan: boolean;
  /** Las clases que le tocan este mes, en cuántas está anotada y a cuántas de esas ya fue. */
  mes: { total: number; anotadas: number; hechas: number };
  anio: number;
  total: number;
  racha: number;
  hitos: { n: number; fecha: string }[];
  historial: { id: string; fecha: string; hora: string; profe: string; recupera: boolean; cancelada: boolean; falta: boolean }[];
};

/** Lo que ve la alumna de sus pagos. */
export type Plan = {
  planes: { nombre: string; descripcion: string | null; precio: number; suyo: boolean }[];
  alias: string | null;
  cuotas: { mes: string; plan: string | null; monto: number; pagado: number; vence: string; vencida: boolean; pagos: { monto: number; fecha: string; medio: string }[] }[];
};

/** Un plan que ofrece el estudio, y cuántas alumnas lo tienen. */
export type PlanEstudio = { id: string; nombre: string; descripcion: string | null; veces: number | null; clases: number | null; precio: number; activo: boolean; alumnas: number };

/** Lo que queda del mes contando hoy, redondeado a $100. */
export function proporcional(precio: number, hoy: string) {
  const [anio, mes, dia] = hoy.split("-").map(Number);
  const dias = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return Math.max(100, Math.round((precio * (dias - dia + 1)) / dias / 100) * 100);
}

/** Lo que devuelve cada acción: un error para corregir o un aviso de que quedó hecho. */
export type Resultado = { error?: string; aviso?: string; clave?: { mail?: string; clave: string } } | null;

export const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

/** Celular argentino como lo pide WhatsApp: +549 y diez números. Con "+" adelante se acepta de otro país. */
export function normalizarTelefono(texto: string) {
  const n = texto.replace(/\D/g, "");
  const local = n.replace(/^(549?(?=\d{10}$)|0)/, "");
  // "15 2345-6789" también tiene diez números, pero le falta el código de área.
  if (local.length === 10 && !local.startsWith("15")) return `+549${local}`;
  return /^\s*\+(?!54)/.test(texto) && n.length >= 8 && n.length <= 15 ? `+${n}` : null;
}

/** Mensaje para la alumna. Lo manda la dueña desde su WhatsApp. */
export function enlaceWhatsApp(
  telefono: string,
  { nombre, vence, cancelada, opciones }: { nombre: string; vence: string; cancelada: string | null; opciones: Opcion[] },
) {
  const cuando = (iso: string) => `${diaSemana(iso).toLowerCase()} ${diaYMes(iso)}`;
  const texto = [
    `Hola ${nombre.split(" ")[0]}! ${cancelada ? `Cancelamos la clase del ${cuando(cancelada)}, así que tenés` : "Tenés"} una clase para recuperar hasta el ${cuando(vence)}.`,
    ...(opciones.length
      ? ["Hay lugar en:", ...opciones.slice(0, 6).map((o) => `- ${cuando(o.fecha)}, ${o.hora}, con ${o.profe}`),
         opciones.length > 6 ? "Si ninguno te sirve, hay más. ¿Cuál preferís?" : "¿Cuál preferís?"]
      : ["Por ahora no tengo una clase para ofrecerte. Te aviso cuando haya una."]),
  ].join("\n");
  return `https://wa.me/${telefono.replace(/\D/g, "")}?text=${encodeURIComponent(texto)}`;
}

/** Recordatorio de una cuota sin pagar. También lo manda la dueña. */
export function enlaceRecordatorio(telefono: string, { nombre, mes, monto, pagado, vence, vencida }: Cuota) {
  const texto = `Hola ${nombre.split(" ")[0]}! Te recuerdo que ${pagado ? "falta pagar una parte de" : "está pendiente"} la cuota de ${fecha(mes, { month: "long" })}: ${pesos(monto - pagado)}. ${vencida ? "Venció" : "Vence"} el ${diaYMes(vence)}. Si ya la pagaste, avisame. Gracias!`;
  return `https://wa.me/${telefono.replace(/\D/g, "")}?text=${encodeURIComponent(texto)}`;
}

export const libres = (c: Clase) =>
  c.cancelada || c.termino ? 0 : c.camas.filter((k) => k.estado === "libre").length;

export const textoLibres = (n: number) => (n === 0 ? "Completa" : n === 1 ? "1 libre" : `${n} libres`);

// Las fechas llegan de PostgreSQL ya en hora argentina, como "2026-12-21".
export const fecha = (iso: string, opciones: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-AR", { ...opciones, timeZone: "UTC" }).format(new Date(iso));

export const diaYMes = (iso: string) => fecha(iso, { day: "numeric", month: "long" });

export const diaSemana = (iso: string) => {
  const d = fecha(iso, { weekday: "long" });
  return d[0].toUpperCase() + d.slice(1);
};

/** Negro o blanco, el que más contraste sobre ese color. Siempre pasa el mínimo de lectura. */
export function letraSobre(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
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
    "--acento": marca.color, "--acento-letra": letra,
    "--acento-encima": `color-mix(in srgb, ${marca.color} 85%, ${letra === "#ffffff" ? "#000000" : "#ffffff"})`,
  } as React.CSSProperties;
}
