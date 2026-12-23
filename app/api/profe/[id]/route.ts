import { comoUsuario } from "@/lib/base";
import { auth } from "@/lib/ingreso";

// La foto de una profe, solo para quienes tienen cuenta en su estudio.
export async function GET(pedido: Request, { params }: RouteContext<"/api/profe/[id]">) {
  const sesion = await auth.api.getSession({ headers: pedido.headers });
  const { id } = await params;
  const foto = sesion && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) &&
    (await comoUsuario(sesion.user.id, async (db) => (await db.query<{ f: Buffer | null }>("select foto_profe($1) as f", [id])).rows[0].f));
  if (!foto) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(foto), {
    headers: {
      "content-type": "image/jpeg",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, max-age=3600",
    },
  });
}
