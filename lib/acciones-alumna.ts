"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE, guardarEnlace, huella, leerPanel, miHuella } from "./alumna";
import { ejecutarComo } from "./ejecutar";
import type { Resultado } from "./formato";

export async function entrarAlumna(_: Resultado, d: FormData): Promise<Resultado> {
  const clave = String(d.get("clave") ?? "");
  if (!/^[\w-]{43}$/.test(clave) || !(await leerPanel(huella(clave))))
    return { error: "Este enlace no funciona. Pedile uno nuevo a tu estudio." };
  await guardarEnlace(clave);
  redirect("/mi");
}

export async function salirAlumna() {
  (await cookies()).delete({ name: COOKIE, path: "/mi" });
  redirect("/mi");
}

async function comoAlumna(sql: string, datos: unknown[], aviso: string | ((r: any) => string)): Promise<Resultado> {
  const h = await miHuella();
  if (!h) return { error: "Abrí de nuevo el enlace que te mandó tu estudio." };
  // Los ids vienen del navegador: uno mal escrito no tiene que llegar como error raro.
  if (!/^[0-9a-f-]{36}$/.test(String(datos[0]))) return { error: "No encontramos esa clase." };
  return ejecutarComo("", sql, [h, ...datos], aviso);
}

export async function avisarFalta(_: Resultado, d: FormData) {
  return comoAlumna("alumna_falta($1, $2)", [d.get("lugar")], (bien) =>
    bien ? "Listo, avisaste que no vas. Tenés una clase para recuperar." : "Listo, avisaste que no vas. Fue tarde para recuperarla.");
}

export async function reservarClase(_: Resultado, d: FormData) {
  return comoAlumna("alumna_reservar($1, $2)", [d.get("clase")], "Listo, el lugar es tuyo.");
}

export async function cambiarAlerta(_: Resultado, d: FormData) {
  const poner = d.get("poner") === "si";
  return comoAlumna("alumna_alerta($1, $2, $3)", [d.get("clase"), poner],
    poner ? "Alerta puesta. Si se libera un lugar, lo vas a ver acá arriba." : "Sacamos la alerta.");
}
