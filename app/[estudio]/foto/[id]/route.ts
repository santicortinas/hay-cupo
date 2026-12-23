import { leerFoto } from "@/lib/pagina";

export async function GET(_: Request, { params }: RouteContext<"/[estudio]/foto/[id]">) {
  const { estudio, id } = await params;
  const f = await leerFoto(estudio, id);
  if (!f) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(f.imagen), {
    headers: {
      "content-type": "image/jpeg",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      // Una hora: si la quitan, no queda dando vueltas mucho tiempo.
      "cache-control": f.publicada ? "public, max-age=3600, s-maxage=3600" : "private, no-store",
    },
  });
}
