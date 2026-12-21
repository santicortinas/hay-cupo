import { toNextJsHandler } from "better-auth/next-js";
import { DEMO } from "@/lib/demo";
import { auth } from "@/lib/ingreso";

const { GET: leer, POST: escribir } = toNextJsHandler(auth);

// Las cuentas de la demo son de todos: por acá solo se puede salir.
const permitido = (r: Request) => !DEMO || new URL(r.url).pathname === "/api/auth/sign-out";
const no = () => new Response(null, { status: 404 });

export const GET = (r: Request) => (permitido(r) ? leer(r) : no());
export const POST = (r: Request) => (permitido(r) ? escribir(r) : no());
