"use client";

export function Salir() {
  return (
    <button
      type="button"
      className="salir"
      onClick={async () => {
        // Que quien use este celular después no reciba los avisos de otra persona.
        const registro = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
        await (await registro?.pushManager?.getSubscription())?.unsubscribe().catch(() => {});
        await fetch("/api/auth/sign-out", { method: "POST" });
        location.assign("/ingresar");
      }}
    >
      Salir
    </button>
  );
}
