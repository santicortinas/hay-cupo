"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ViewTransition } from "react";

const ITEMS = [
  { texto: "Hoy", href: "/panel/hoy", d: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5" },
  { texto: "Semana", href: "/panel/semana", d: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M9.3 10v10M14.6 10v10" },
  { texto: "Horarios", href: "/panel/horarios", soloDuena: true, d: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2" },
  { texto: "Alumnas", href: "/panel/alumnas", soloDuena: true, d: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.3 2.9-6 6.5-6s6.5 2.7 6.5 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.4c2 .8 3.5 2.7 3.5 5.6" },
  { texto: "Cuotas", href: "/panel/cuotas", soloDuena: true, d: "M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6.5 9.5v5M17.5 9.5v5" },
];

export function Navegacion({ duena }: { duena: boolean }) {
  const ruta = usePathname();
  return (
    <nav className="nav" aria-label="Principal">
      {ITEMS.filter((x) => duena || !x.soloDuena).map(({ texto, href, d }) => (
        <Link key={texto} href={href} aria-current={ruta === href ? "page" : undefined}>
          {ruta === href && (
            <ViewTransition name="activo" share="mover" default="none">
              <span className="activo" />
            </ViewTransition>
          )}
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={d} />
          </svg>
          <span>{texto}</span>
        </Link>
      ))}
    </nav>
  );
}
