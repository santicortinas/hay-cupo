"use client";

export function Salir() {
  return (
    <button
      type="button"
      className="salir"
      onClick={async () => {
        await fetch("/api/auth/sign-out", { method: "POST" });
        location.assign("/ingresar");
      }}
    >
      Salir
    </button>
  );
}
