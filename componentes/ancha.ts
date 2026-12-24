import { useSyncExternalStore } from "react";

const ANCHA = "(min-width: 1100px)";
const alCambiar = (f: () => void) => {
  const m = matchMedia(ANCHA);
  m.addEventListener("change", f);
  return () => m.removeEventListener("change", f);
};
/** Si entran dos columnas. null: todavía no se sabe. */
export const useAncha = () => useSyncExternalStore<boolean | null>(alCambiar, () => matchMedia(ANCHA).matches, () => null);
