import type { Cama } from "@/lib/formato";

export function Camas({ camas }: { camas: Cama[] }) {
  return (
    <ul className="camas">
      {camas.map((k, i) => (
        <li key={i} className={`cama ${k.estado}`}>
          <strong>{k.estado === "libre" ? "Libre" : k.nombre}</strong>
          {k.estado === "recupera" && <small>Recupera</small>}
          {k.estado === "libre" && k.falta && <small>Falta {k.falta}</small>}
        </li>
      ))}
    </ul>
  );
}
