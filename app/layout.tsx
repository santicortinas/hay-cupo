import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { MARCA } from "@/lib/marca";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--fuente" });

export const metadata: Metadata = {
  title: { default: MARCA, template: `%s | ${MARCA}` },
  appleWebApp: { capable: true, title: MARCA },
};
export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR" className={geist.variable}>
      <body>{children}</body>
    </html>
  );
}
