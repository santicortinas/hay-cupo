import { leerLogo } from "@/lib/pagina";

export async function GET(pedido: Request, { params }: RouteContext<"/[estudio]/logo">) {
  // Solo "?v=123": con algo más, cada dirección distinta saltearía lo guardado.
  const version = new URL(pedido.url).search.match(/^\?v=(\d+)$/)?.[1];
  const l = version && (await leerLogo((await params).estudio, version));
  if (!l) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(l.logo), {
    headers: {
      "content-type": l.tipo,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": l.publicada ? "public, max-age=31536000, s-maxage=31536000, immutable" : "private, no-store",
    },
  });
}
