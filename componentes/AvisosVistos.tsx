"use client";
import { useEffect, useState } from "react";
import { avisosVistos } from "@/lib/acciones-avisos";

/** Al abrir la lista quedan vistos. Los nuevos siguen marcados hasta la próxima vez. */
export function AvisosVistos({ hasta }: { hasta: string }) {
  useEffect(() => {
    avisosVistos(hasta).then(() => dispatchEvent(new Event("avisos-vistos")), () => {});
  }, [hasta]);
  return null;
}

/** Guarda cómo estaba al abrir: si la pantalla se actualiza sola, la marca no desaparece. */
export function Nuevo({ si }: { si: boolean }) {
  const [era] = useState(si);
  return era && <span className="nuevo">Nuevo</span>;
}
