const TRAZOS = {
  opinion: "M4 5h16v11H9l-5 4z",
  telefono: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1",
  candado: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  sol: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 3v2M12 19v2M3 12h2M19 12h2",
  celular: "M7 3h10v18H7zM11 18h2",
  pausa: "M9 6v12M15 6v12",
};

/** Con el mismo trazo que los del menú. El texto de al lado ya dice qué es. */
export function Icono({ de }: { de: keyof typeof TRAZOS }) {
  return (
    <span className="icono" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={TRAZOS[de]} /></svg>
    </span>
  );
}
