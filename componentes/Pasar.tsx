import Link from "next/link";

type Ir = { a: string; texto: string };

/** Las flechas al lado de la fecha, y la vuelta a hoy cuando hace falta. */
export function Pasar({ que, antes, despues, hoy }: { que: string; antes?: Ir; despues?: Ir; hoy?: Ir }) {
  const flecha = (ir: Ir, d: string) => (
    <Link className="flecha" href={ir.a} aria-label={ir.texto}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
    </Link>
  );
  return (
    <nav className="pasar" aria-label={que}>
      {antes && flecha(antes, "m15 5-7 7 7 7")}
      {despues && flecha(despues, "m9 5 7 7-7 7")}
      {hoy && <Link className="enlace" href={hoy.a}>{hoy.texto}</Link>}
    </nav>
  );
}

/** Los turnos fijos libres se miran de dos formas: en el mes o en la semana. */
export function VistasTurnos({ lista }: { lista?: boolean }) {
  return (
    <nav className="vistas" aria-label="Cómo verlo">
      <Link href="/panel/calendario" aria-current={lista ? undefined : "page"}>Mes</Link>
      <Link href="/panel/turnos" aria-current={lista ? "page" : undefined}>Semana</Link>
    </nav>
  );
}
