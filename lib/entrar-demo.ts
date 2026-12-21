"use server";
import { notFound, redirect } from "next/navigation";
import { DEMO } from "./demo";
import { auth } from "./ingreso";

export async function entrarDemo(d: FormData) {
  if (!DEMO) notFound();
  const email = d.get("rol") === "profe" ? "belen@aljibe.test" : "duena@aljibe.test";
  await auth.api.signInEmail({ body: { email, password: process.env.CLAVE_INVENTADA! } });
  redirect("/panel/hoy");
}
