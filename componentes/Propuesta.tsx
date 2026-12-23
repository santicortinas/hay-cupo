import { diaSemana, diaYMes, enlaceWhatsApp, type Opcion } from "@/lib/formato";
import { asignar } from "@/lib/acciones";
import { Accion } from "./Accion";
import { BuscarLugar } from "./BuscarLugar";
import { Detalle } from "./Detalle";

type Datos = { id: string; nombre: string; telefono: string | null; vence: string; suelta: boolean; cancelada: string | null; opciones: Opcion[] };

/** A quien se le vence una clase esta semana: dónde puede venir, y el mensaje para ofrecérselo. */
export function Propuesta({ r, hoy }: { r: Datos; hoy: string }) {
  const dias = (iso: string) => (Date.parse(iso) - Date.parse(hoy)) / 86_400_000;
  const dia = (iso: string) => (dias(iso) === 0 ? "hoy" : dias(iso) === 1 ? "mañana" : `el ${diaSemana(iso).toLowerCase()} ${Number(iso.slice(8))}`);
  const corto = (iso: string) => (dias(iso) === 0 ? "Hoy" : dias(iso) === 1 ? "Mañana" : `${diaSemana(iso).slice(0, 3)} ${Number(iso.slice(8))}`);
  return (
    <li className="propuesta">
      <div>
        <strong>A {r.nombre} se le vence una clase {dia(r.vence)}</strong>
        <p>{r.opciones.length ? "Todavía puede venir en:" : "No queda lugar para ella antes de esa fecha."}</p>
      </div>
      {r.opciones.length > 0 && (
        <div className="lugares">
          {r.opciones.slice(0, 3).map((o) => (
            <Detalle
              key={o.clase}
              id={`anotar-${r.id}-${o.clase}`}
              titulo={`Anotar a ${r.nombre}`}
              subtitulo={`${diaSemana(o.fecha)} ${diaYMes(o.fecha)}, ${o.hora}, con ${o.profe}`}
              perezoso
              contenido={
                <Accion
                  accion={asignar}
                  ocultos={{ recuperacion: r.id, clase: o.clase, para: `${r.nombre} viene el ${diaSemana(o.fecha).toLowerCase()} ${diaYMes(o.fecha)} a las ${o.hora}` }}
                  boton="Anotarla en esta clase"
                >
                  <p>Usa la clase que tiene para recuperar. Si no le escribiste, confirmá antes con ella.</p>
                </Accion>
              }
            >
              <span className="oculto">Anotar a {r.nombre}: </span>{corto(o.fecha)} {o.hora}
            </Detalle>
          ))}
        </div>
      )}
      <div className="botones">
        {r.opciones.length > 0 && r.telefono && (
          <a className="boton" href={enlaceWhatsApp(r.telefono, r)} target="_blank" rel="noopener noreferrer">
            Ofrecérselos por WhatsApp
          </a>
        )}
        {r.opciones.length > 3 && (
          <Detalle id={`buscar-${r.id}`} titulo={`Buscar lugar para ${r.nombre}`} perezoso className="boton suave" aria-label={`Ver los ${r.opciones.length} lugares para ${r.nombre}`} contenido={<BuscarLugar recuperacion={r.id} />}>
            Ver los {r.opciones.length}
          </Detalle>
        )}
      </div>
      {r.opciones.length > 0 && !r.telefono && <p>Cargá su teléfono en Alumnas para escribirle.</p>}
    </li>
  );
}
