import "server-only";
import { reiniciarSiToca } from "../base/inventados.mjs";
import { abrirPool } from "./base";

export const DEMO = process.env.DEMO === "1";
export const EN_DEMO = { error: "En la demo esto no se puede cambiar." };

const pool = DEMO ? abrirPool(process.env.BASE_DEMO_URL) : null;
let alDia = "";

// La primera persona que entra cada día, en hora argentina, encuentra los datos como nuevos.
export async function reiniciarDemo() {
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  if (!pool || alDia === hoy) return;
  const db = await pool.connect();
  try {
    await reiniciarSiToca(db);
    alDia = hoy;
  } finally {
    db.release();
  }
}
