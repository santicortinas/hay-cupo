import type { MetadataRoute } from "next";
import { MARCA } from "@/lib/marca";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: MARCA,
    short_name: MARCA,
    // A cada quien la lleva a su pantalla.
    start_url: "/panel/hoy",
    display: "standalone",
    lang: "es-AR",
    background_color: "#fbf8f3",
    theme_color: "#ffffff",
    icons: [192, 512].flatMap((n) => (["any", "maskable"] as const).map((purpose) => (
      { src: `/icono-${n}.png`, sizes: `${n}x${n}`, type: "image/png", purpose }))),
  };
}
