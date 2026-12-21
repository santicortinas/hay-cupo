import type { NextConfig } from "next";

// El botón de desarrollo tapaba botones en el celular; los errores se muestran igual.
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  // Que otra página no pueda mostrar la app adentro para engañar con los clics.
  headers: async () => [{
    source: "/:ruta*",
    headers: [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "same-origin" },
    ],
  }, {
    // El navegador tiene que ver enseguida los cambios en cómo se reciben los avisos.
    source: "/sw.js",
    headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
  }],
  // Solo con "npm run celular": deja que el teléfono cargue la app en desarrollo.
  allowedDevOrigins: process.env.ORIGEN_CELULAR ? [process.env.ORIGEN_CELULAR] : [],
};

export default config;
