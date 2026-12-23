"use client";
import { useRef, useState } from "react";

const LADO = 1080;

/** La tarjeta de un logro. Compartirla manda una imagen; donde no se puede compartir, la descarga. */
export function TarjetaLogro({ n, quien }: { n: number; quien: string }) {
  const tarjeta = useRef<HTMLDivElement>(null);
  const [aviso, setAviso] = useState("");
  const marcas = n <= 100 ? n : 0;

  async function compartir() {
    setAviso("");
    const { backgroundColor, color, fontFamily } = getComputedStyle(tarjeta.current!);
    const lienzo = document.createElement("canvas");
    lienzo.width = lienzo.height = LADO;
    const x = lienzo.getContext("2d")!;
    x.fillStyle = backgroundColor;
    x.fillRect(0, 0, LADO, LADO);
    x.fillStyle = color;
    // Veinte por renglón: entran cien.
    for (let i = 0; i < marcas; i++) {
      x.beginPath();
      x.roundRect(90 + (i % 20) * 45.5, 90 + Math.floor(i / 20) * 108, 34, 90, 9);
      x.fill();
    }
    const escribir = (texto: string, y: number, grande: number, peso: number) => {
      x.font = `${peso} ${grande}px ${fontFamily}`;
      const ancho = x.measureText(texto).width;
      if (ancho > LADO - 180) x.font = `${peso} ${(grande * (LADO - 180)) / ancho}px ${fontFamily}`;
      x.fillText(texto, 90, y);
    };
    escribir(`${n} clases`, 860, 170, 650);
    escribir(quien, 960, 52, 450);
    const imagen = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, "image/png"));
    if (!imagen) return setAviso("No pudimos armar la imagen. Probá de nuevo.");
    const archivo = new File([imagen], `${n}-clases.png`, { type: "image/png" });
    if (navigator.canShare?.({ files: [archivo] }))
      // Si cierra el menú sin elegir, no pasó nada.
      return navigator.share({ files: [archivo] }).catch(() => {});
    const enlace = document.createElement("a");
    enlace.href = URL.createObjectURL(imagen);
    enlace.download = archivo.name;
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(enlace.href), 10_000);
    setAviso("Descargamos la imagen.");
  }

  return (
    <>
      <div className="logro" ref={tarjeta}>
        {marcas > 0 && <div className="marcas-logro" aria-hidden="true">{Array.from({ length: marcas }, (_, i) => <i key={i} />)}</div>}
        <strong>{n} clases</strong>
        <p>{quien}</p>
      </div>
      <button type="button" className="boton" onClick={compartir}>Compartir la tarjeta</button>
      <span role="status">{aviso}</span>
    </>
  );
}
