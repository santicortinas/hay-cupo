import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import { CancelarDia } from "@/componentes/CancelarDia";
import { Semana } from "@/componentes/Semana";
import { leerProfes, leerSemana } from "@/lib/consultas";
import { diaYMes, fecha } from "@/lib/formato";
import { exigirMiembro } from "@/lib/ingreso";

export const metadata: Metadata = { title: "Semana" };

export default async function PaginaSemana({ searchParams }: PageProps<"/panel/semana">) {
  const { usuarioId, rol } = await exigirMiembro();
  const duena = rol === "duena";
  const pedida = Number((await searchParams).semana ?? 0);
  const semana = Number.isInteger(pedida) && Math.abs(pedida) <= 520 ? pedida : 0;
  const [{ hoy, lunes, clases }, profes] = await Promise.all([
    leerSemana(usuarioId, semana),
    duena ? leerProfes(usuarioId) : undefined,
  ]);
  const dias = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.parse(lunes) + i * 86_400_000).toISOString().slice(0, 10),
  ).filter((d, i) => i < 6 || clases.some((c) => c.fecha === d));
  const ultimo = dias.at(-1)!;
  const conClases = (cerrado: boolean) =>
    dias.filter((d) => clases.some((c) => c.fecha === d && !c.empezo && (cerrado ? c.reabrible : !c.cancelada)));
  const [cancelables, cerrados] = [conClases(false), conClases(true)];

  return (
    <ViewTransition>
      <div>
        <header className="titulo con-acciones">
          <h1>
            {dias[0].slice(0, 7) === ultimo.slice(0, 7) ? fecha(dias[0], { day: "numeric" }) : diaYMes(dias[0])} al {diaYMes(ultimo)}
          </h1>
          <div className="acciones-titulo">
          {duena && <Link className="boton suave" href="/panel/calendario">Ver el mes</Link>}
          {duena && (cancelables.length > 0 || cerrados.length > 0) && <CancelarDia cancelables={cancelables} cerrados={cerrados} />}
          <nav aria-label="Cambiar de semana">
            <Link className="boton suave" href={`?semana=${semana - 1}`}>
              Anterior
            </Link>
            {semana !== 0 && (
              <Link className="boton suave" href="/panel/semana">
                Esta semana
              </Link>
            )}
            <Link className="boton suave" href={`?semana=${semana + 1}`}>
              Siguiente
            </Link>
          </nav>
          </div>
        </header>
        {clases.length ? (
          <Semana key={lunes} dias={dias} hoy={hoy} clases={clases} duena={duena} profes={profes} />
        ) : (
          <div className="vacio">
            <h2>No hay clases en esta semana</h2>
            <p>Probá con la anterior o la siguiente.</p>
          </div>
        )}
      </div>
    </ViewTransition>
  );
}
