"use client";
import { useRef, useState } from "react";
import type { Alumna } from "@/lib/formato";
import { diaYMes } from "@/lib/formato";
import { Avisos } from "./Avisos";
import { EnlaceAlumna } from "./EnlaceAlumna";

/** De a una y con el nombre en grande, para no mandarle a una el enlace de otra. */
export function Invitar({ alumnas }: { alumnas: Alumna[] }) {
  // El orden queda fijo: al crear una invitación, la lista no se mueve. Primero las que nunca se invitaron.
  const [orden] = useState(() => alumnas.filter((a) => !a.cuenta).sort((a, b) => Number(!!a.invitada) - Number(!!b.invitada)).map((a) => a.id));
  const [n, setN] = useState(0);
  const nombre = useRef<HTMLHeadingElement>(null);
  const a = alumnas.find((x) => x.id === orden[n]);
  const ir = (a: number) => {
    setN(a);
    nombre.current?.focus();
  };
  if (!orden.length)
    return (
      <div className="vacio">
        <h2>{alumnas.length ? "Todas tienen su cuenta" : "Todavía no hay alumnas"}</h2>
        <p>{alumnas.length ? "No falta invitar a ninguna." : "Primero agregalas en Alumnas."}</p>
      </div>
    );
  return (
    <Avisos>
      <section className="tarjeta" aria-labelledby="invitada">
        <p>{n + 1} de {orden.length} sin cuenta</p>
        <h2 id="invitada" ref={nombre} tabIndex={-1}>{a ? a.nombre : "Ya no está en tu lista"}</h2>
        {a && (a.cuenta ? <p>Ya creó su cuenta.</p> : (
          <>
            <p>{a.telefono ? `WhatsApp: ${a.telefono}` : "Sin teléfono cargado: vas a poder copiar el enlace."}{a.invitada && ` La invitaste el ${diaYMes(a.invitada)}.`}</p>
            <EnlaceAlumna key={a.id} a={a} />
          </>
        ))}
      </section>
      <nav className="paginas" aria-label="Alumnas sin cuenta">
        <button type="button" className="boton suave" disabled={n === 0} onClick={() => ir(n - 1)}>Anterior</button>
        <button type="button" className="boton suave" disabled={n === orden.length - 1} onClick={() => ir(n + 1)}>Siguiente alumna</button>
      </nav>
    </Avisos>
  );
}
