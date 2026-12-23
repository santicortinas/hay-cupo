import { comoUsuario } from "@/lib/base";
import { auth } from "@/lib/ingreso";

// Cuántos avisos tiene sin ver quien pregunta. La campanita lo pide al cambiar de pantalla y al volver a la app.
export async function GET(pedido: Request) {
  const sesion = await auth.api.getSession({ headers: pedido.headers });
  if (!sesion) return new Response(null, { status: 401 });
  try {
    return Response.json(await comoUsuario(sesion.user.id, async (db) => (await db.query("select avisos_sin_ver() as n")).rows[0].n));
  } catch {
    // Una cuenta que ya no tiene acceso.
    return new Response(null, { status: 403 });
  }
}
