"use client";
import { useState } from "react";

export function Salir({ className = "salir" }: { className?: string }) {
  const [error, setError] = useState(false);
  return (
    <>
    <small role="alert" className="salir-error">{error && "No pudimos cerrar la sesión. Revisá tu conexión."}</small>
    <button
      type="button"
      className={className}
      onClick={async () => {
        setError(false);
        const ok = await fetch("/api/auth/sign-out", { method: "POST" }).then((r) => r.ok, () => false);
        if (!ok) return setError(true);
        // Que quien use este celular después no reciba los avisos de otra persona.
        const registro = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
        await (await registro?.pushManager?.getSubscription())?.unsubscribe().catch(() => {});
        location.assign("/ingresar");
      }}
    >
      Salir
    </button>
    </>
  );
}
