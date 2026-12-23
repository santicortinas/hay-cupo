"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { texto: "Inicio", href: "/mi", d: "M4 11l8-7 8 7v9h-5v-6H9v6H4z" },
  { texto: "Reservar", href: "/mi/reservar", d: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4" },
  { texto: "Mi progreso", href: "/mi/progreso", d: "M5 20v-6M12 20V9M19 20V4" },
  { texto: "Mi plan", href: "/mi/plan", d: "M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6.5 9.5v5M17.5 9.5v5" },
];

export function PestanasAlumna({ plan }: { plan: boolean }) {
  const ruta = usePathname();
  return (
    <nav className="nav nav-alumna" aria-label="Principal">
      {ITEMS.filter((x) => plan || x.href !== "/mi/plan").map(({ texto, href, d }) => (
        <Link key={href} href={href} aria-current={ruta === href ? "page" : undefined}>
          {ruta === href && <span className="activo" />}
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={d} />
          </svg>
          <span>{texto}</span>
        </Link>
      ))}
    </nav>
  );
}
