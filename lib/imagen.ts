/** Achica la imagen en el navegador: pesa menos y pierde datos ocultos, como el lugar donde se sacó la foto. */
export async function achicar(archivo: File, lado: number, tipo: "image/webp" | "image/jpeg", calidad: number) {
  const imagen = await createImageBitmap(archivo);
  const escala = Math.min(1, lado / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(imagen.width * escala));
  lienzo.height = Math.max(1, Math.round(imagen.height * escala));
  const x = lienzo.getContext("2d")!;
  if (tipo === "image/jpeg") {
    // JPG no tiene transparencia: sin esto, lo transparente sale negro.
    x.fillStyle = "#fff";
    x.fillRect(0, 0, lienzo.width, lienzo.height);
  }
  x.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  return new Promise<Blob>((listo, error) => lienzo.toBlob((b) => (b ? listo(b) : error()), tipo, calidad));
}
