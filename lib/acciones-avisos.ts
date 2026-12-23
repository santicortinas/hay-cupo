"use server";
import { exigirSesion } from "./alumna";
import { esServicio } from "./avisos";
import { comoUsuario } from "./base";
import { ejecutarComo } from "./ejecutar";
import type { Resultado } from "./formato";

// Sirven para la dueña, las profes y las alumnas: la base mira de quién es la cuenta.
export async function activarAvisos(endpoint: string, p256dh: string, clave: string): Promise<Resultado> {
  if (![endpoint, p256dh, clave].every((x) => typeof x === "string") || !esServicio(endpoint)) return { error: "Este navegador no recibe avisos." };
  return ejecutarComo(await exigirSesion(), "case when mi_id() is null then alumna_avisos($1, $2, $3) else panel_avisos($1, $2, $3) end", [endpoint, p256dh, clave], "Avisos activados.");
}

export async function desactivarAvisos(endpoint: string): Promise<Resultado> {
  return ejecutarComo(await exigirSesion(), "case when mi_id() is null then alumna_sin_avisos($1) else panel_sin_avisos($1) end", [String(endpoint)], "Avisos desactivados.");
}

/** No actualiza la pantalla: así se sigue viendo cuáles eran nuevos. */
export async function avisosVistos(hasta: string) {
  if (Number.isNaN(Date.parse(String(hasta)))) return;
  await comoUsuario(await exigirSesion(), (db) => db.query("select avisos_vistos($1)", [String(hasta)]));
}
