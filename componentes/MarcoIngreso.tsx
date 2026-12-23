import Image from "next/image";
import type { ReactNode } from "react";
import estudio from "@/app/ingresar/estudio.jpg";

export function MarcoIngreso({ children }: { children: ReactNode }) {
  return (
    <main className="ingreso">
      <div className="ingreso-foto">
        <Image src={estudio} alt="" fill preload placeholder="blur" sizes="(min-width: 960px) 58vw, 100vw" />
      </div>
      <div className="ingreso-datos">
        <span className="marca" aria-hidden="true" />
        {children}
      </div>
    </main>
  );
}
