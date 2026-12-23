import Link from "next/link";
import { fechaDe, irDe, lineasResumen, textoAviso, type AvisoGuardado } from "@/lib/formato";
import { AvisosVistos, Nuevo } from "./AvisosVistos";

const cuando = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Argentina/Buenos_Aires" });

export function ListaAvisos({ avisos, alumna = false }: { avisos: AvisoGuardado[]; alumna?: boolean }) {
  if (avisos.length === 0)
    return (
      <div className="vacio">
        <p>No tenés avisos. Acá quedan los de los últimos 30 días.</p>
      </div>
    );
  const hoy = fechaDe(new Date().getTime());
  return (
    <>
      <AvisosVistos hasta={avisos[0].creado} />
      <ul className="lista-avisos">
        {avisos.map((a) => {
          const { titulo, texto } = textoAviso(a, alumna);
          const { ir, ver } = irDe(a, alumna, hoy);
          return (
            <li key={a.creado + a.tipo}>
              <strong>{titulo}</strong>
              <Nuevo si={!a.visto} />
              {a.tipo === "resumen" ? (
                <ul>
                  {lineasResumen(a.cosas[0].datos!).map((l) => (
                    <li key={l.texto}>
                      <Link href={l.ir}>{l.texto}</Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <>
                  <p>{texto}</p>
                  <Link className="enlace" href={ir}>{ver}<span className="oculto">: {titulo}</span></Link>
                </>
              )}
              <small>{cuando.format(new Date(a.creado))}</small>
            </li>
          );
        })}
      </ul>
    </>
  );
}
