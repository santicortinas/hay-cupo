import Link from "next/link";
import { Campana } from "@/componentes/Campana";
import { Navegacion } from "@/componentes/Navegacion";
import { Salir } from "@/componentes/Salir";
import { DEMO } from "@/lib/demo";
import { coloresDe } from "@/lib/formato";
import { exigirMiembro } from "@/lib/ingreso";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const yo = await exigirMiembro();
  return (
    <div className="panel" style={coloresDe(yo.marca)}>
      <a href="#contenido" className="saltar">
        Ir al contenido
      </a>
      <header className="riel">
        <p className="estudio">
          {yo.marca?.logo ? <img className="logo-app" src={yo.marca.logo} alt="" /> : <span className="marca" aria-hidden="true" />}
          <strong>{yo.estudio}</strong>
        </p>
        <Navegacion duena={yo.rol === "duena"} />
        <p className="cuenta">
          <span>{yo.nombre}</span>
          <Campana sinVer={yo.sinVer} href="/panel/avisos" />
          <Link href="/panel/cuenta" className="salir">
            {yo.rol === "duena" ? "Ajustes" : "Mi cuenta"}
          </Link>
          <Salir />
        </p>
      </header>
      <main id="contenido">
        {DEMO && <p className="provisoria">Es una demo con datos inventados. Se borra cada día y la comparten todas las visitas.</p>}
        {yo.claveProvisoria && (
          <p className="provisoria">
            Estás usando una contraseña provisoria. <Link href="/panel/cuenta">Cambiala.</Link>
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
