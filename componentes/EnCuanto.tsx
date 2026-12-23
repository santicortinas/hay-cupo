"use client";
import { useEffect, useState } from "react";

/** Cuánto falta para que empiece. Se corrige solo mientras la pantalla está abierta. */
export function EnCuanto({ inicio, ahora }: { inicio: number; ahora: number }) {
  const [t, setT] = useState(ahora);
  useEffect(() => {
    const cada = setInterval(() => setT(Date.now()), 20_000);
    return () => clearInterval(cada);
  }, []);
  const min = Math.ceil((inicio - t) / 60_000);
  if (min <= 0) return "ya empieza";
  const h = Math.floor(min / 60);
  if (!h) return min === 1 ? "en 1 minuto" : `en ${min} minutos`;
  return `en ${h} h${min % 60 ? ` ${min % 60} min` : ""}`;
}
