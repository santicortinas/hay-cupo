"use client";
import { useEffect, useState, type ReactNode } from "react";
import { activarAvisos, desactivarAvisos } from "@/lib/acciones-avisos";
import { Icono } from "./Icono";

type Estado = "viendo" | "instalar" | "no" | "bloqueado" | "apagado" | "prendido";

export function AvisosCelular({ clave, children }: { clave: string; children: ReactNode }) {
  const [estado, setEstado] = useState<Estado>("viendo");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    (async (): Promise<Estado> => {
      const iphone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      // En iPhone los avisos existen solo con la app puesta en el inicio.
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return iphone ? "instalar" : "no";
      const registro = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      if (Notification.permission === "denied") return "bloqueado";
      const s = await registro.pushManager.getSubscription();
      if (!s) return "apagado";
      // Puede haber quedado de otra cuenta: se anota de nuevo para esta.
      const { keys } = s.toJSON();
      const r = await activarAvisos(s.endpoint, keys!.p256dh, keys!.auth);
      return r?.error ? "apagado" : "prendido";
    })().then(setEstado, () => setEstado("no"));
  }, []);
  const hacer = async (que: () => Promise<Estado>) => {
    setError("");
    setOcupado(true);
    try {
      setEstado(await que());
    } catch {
      setError("No pudimos cambiar los avisos. Revisá tu internet y probá de nuevo.");
    }
    setOcupado(false);
  };
  const activar = () => hacer(async () => {
    // El permiso se pide acá, con el toque: el iPhone no lo acepta de otra forma.
    if ((await Notification.requestPermission()) !== "granted") return Notification.permission === "denied" ? "bloqueado" : "apagado";
    const { pushManager } = await navigator.serviceWorker.ready;
    const s = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave });
    const { keys } = s.toJSON();
    const r = await activarAvisos(s.endpoint, keys!.p256dh, keys!.auth);
    if (r?.error) {
      await s.unsubscribe();
      throw new Error(r.error);
    }
    return "prendido";
  });
  const desactivar = () => hacer(async () => {
    const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (s) {
      await desactivarAvisos(s.endpoint);
      await s.unsubscribe();
    }
    return "apagado";
  });
  return (
    <section className="avisos-celular" aria-labelledby="t-avisos">
      <h3 id="t-avisos">Avisos en el celular</h3>
      {estado === "viendo" && <p role="status">Mirando este dispositivo</p>}
      {estado === "no" && <p>Este navegador no recibe avisos. Probá con Chrome.</p>}
      {estado === "instalar" && <p>En iPhone, primero poné la app en el inicio, abrila desde el ícono y entrá con tu cuenta. Acá abajo está cómo.</p>}
      {estado === "bloqueado" && <p>Los avisos están bloqueados. Permitilos en los ajustes del celular o del navegador, y volvé a entrar.</p>}
      {estado === "apagado" && (
        <>
          <p>{children}</p>
          <button type="button" className="boton" disabled={ocupado} onClick={activar}>
            {ocupado ? "Activando" : "Activar avisos"}
          </button>
        </>
      )}
      {estado === "prendido" && (
        <>
          <p role="status">Avisos activados en este dispositivo. Si tocás Salir, se apagan.</p>
          <button type="button" className="boton suave" disabled={ocupado} onClick={desactivar}>
            Desactivar
          </button>
        </>
      )}
      <p role="alert">{error}</p>
    </section>
  );
}

export function PonerEnInicio() {
  return (
    <details className="en-navegador">
      <summary className="ajuste">
        <Icono de="celular" />
        <span className="quien">
          <h3>Poner la app en el inicio</h3>
          <small>Para abrirla con un toque, como las demás</small>
        </span>
      </summary>
      <div className="ajuste-abierto">
      <p>
        <strong>iPhone:</strong> en Safari tocá Compartir y después Agregar a inicio.
      </p>
      <p>
        <strong>Android:</strong> en Chrome tocá los tres puntos y después Agregar a la pantalla principal.
      </p>
      </div>
    </details>
  );
}
