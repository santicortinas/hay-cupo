import { textoAviso, type AvisoGuardado } from "@/lib/formato";
import { AvisosVistos, Nuevo } from "./AvisosVistos";

const cuando = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Argentina/Buenos_Aires" });

export function ListaAvisos({ avisos, alumna = false }: { avisos: AvisoGuardado[]; alumna?: boolean }) {
  if (avisos.length === 0)
    return (
      <div className="vacio">
        <p>No tenés avisos. Acá quedan los de los últimos 30 días.</p>
      </div>
    );
  return (
    <>
      <AvisosVistos hasta={avisos[0].creado} />
      <ul className="lista-avisos">
        {avisos.map((a) => {
          const { titulo, texto } = textoAviso(a, alumna);
          return (
            <li key={a.creado + a.tipo}>
              <strong>{titulo}</strong>
              <Nuevo si={!a.visto} />
              <p>{texto}</p>
              <small>{cuando.format(new Date(a.creado))}</small>
            </li>
          );
        })}
      </ul>
    </>
  );
}
