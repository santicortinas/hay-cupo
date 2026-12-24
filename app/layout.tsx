import type { Metadata, Viewport } from "next";
import { Instrument_Sans } from "next/font/google";
import { BarraTema } from "@/componentes/Tema";
import { MARCA } from "@/lib/marca";
import "./globals.css";

const letra = Instrument_Sans({ subsets: ["latin"], axes: ["wdth"], variable: "--fuente" });

export const metadata: Metadata = {
  title: { default: MARCA, template: `%s | ${MARCA}` },
  appleWebApp: { capable: true, title: MARCA },
};
export const viewport: Viewport = { themeColor: [
  { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  { media: "(prefers-color-scheme: dark)", color: "#1f1c19" },
] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // El guion pone el tema elegido antes de dibujar: por eso <html> puede diferir de lo que mandó el servidor.
    <html lang="es-AR" className={letra.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("tema");if(t)document.documentElement.dataset.tema=t}catch(e){}` }} />
      </head>
      <body>
        <BarraTema />
        {children}
      </body>
    </html>
  );
}
