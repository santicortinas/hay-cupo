"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export function Campana({ sinVer, href }: { sinVer: number; href: string }) {
  const [n, setN] = useState(sinVer);
  const ruta = usePathname();
  const primera = useRef(ruta);
  useEffect(() => {
    // Sin conexión queda el número que había.
    const contar = () => fetch("/api/avisos").then(async (r) => r.ok && setN(await r.json()), () => {});
    const alVolver = () => document.visibilityState === "visible" && contar();
    if (primera.current !== ruta) {
      primera.current = ruta;
      contar();
    }
    document.addEventListener("visibilitychange", alVolver);
    addEventListener("avisos-vistos", contar);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      removeEventListener("avisos-vistos", contar);
    };
  }, [ruta]);
  return (
    <Link href={href} className="salir campana" aria-current={ruta === href ? "page" : undefined}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 10a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 15 6 10zM10 20a2.2 2.2 0 0 0 4 0" />
      </svg>
      <span className="oculto">Avisos{n > 0 && `, ${n} sin ver`}</span>
      {n > 0 && <span className="cuantos" aria-hidden="true">{n > 9 ? "9+" : n}</span>}
    </Link>
  );
}
