import { inflateRawSync } from "node:zlib";

const TOPE = 5_000_000;
const entidades = (s: string) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
  e[0] === "#" ? String.fromCodePoint(Math.min(0x10ffff, e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))) : { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[e.toLowerCase()]!);
/** El texto de una celda puede venir partido en pedazos con distinto formato. */
const textos = (xml: string) => entidades([...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));

/** Un archivo de adentro del zip, por el índice del final. */
function archivo(zip: Buffer, nombre: string) {
  const fin = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (fin < 0) throw new Error("No es un zip.");
  let en = zip.readUInt32LE(fin + 16);
  for (let n = zip.readUInt16LE(fin + 10); n > 0; n--) {
    const largo = zip.readUInt16LE(en + 28);
    if (zip.toString("utf8", en + 46, en + 46 + largo) === nombre) {
      const local = zip.readUInt32LE(en + 42);
      const desde = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const datos = zip.subarray(desde, desde + zip.readUInt32LE(en + 20));
      // Con tope: un archivo armado con mala intención puede inflarse sin límite.
      return (zip.readUInt16LE(en + 10) === 0 ? datos : inflateRawSync(datos, { maxOutputLength: TOPE })).toString("utf8");
    }
    en += 46 + largo + zip.readUInt16LE(en + 30) + zip.readUInt16LE(en + 32);
  }
  return null;
}

/**
 * Las filas de la primera hoja de un .xlsx, como texto. Falla si no es un .xlsx.
 * shortcut: lee solo nuestra plantilla (hoja 1, columnas A a Z, sin fechas); para otras planillas haría falta una librería.
 */
export function leerFilas(zip: Buffer) {
  const hoja = archivo(zip, "xl/worksheets/sheet1.xml");
  if (hoja === null) throw new Error("No es una planilla.");
  const comunes = [...(archivo(zip, "xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textos(m[1]));
  return [...hoja.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, fila = ""]) => {
    const celdas: string[] = [];
    for (const [, atributos, dentro = ""] of fila.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const letra = /\br="([A-Z])\d+"/.exec(atributos)?.[1], tipo = /\bt="(\w+)"/.exec(atributos)?.[1];
      if (!letra || tipo === "e") continue;
      const valor = entidades(/<v>([\s\S]*?)<\/v>/.exec(dentro)?.[1] ?? "");
      celdas[letra.charCodeAt(0) - 65] = (tipo === "inlineStr" ? textos(dentro) : tipo === "s" ? comunes[Number(valor)] ?? ""
        // Un teléfono guardado como número puede venir como 1.15E9.
        : tipo === "str" || !valor ? valor : String(Number(valor))).trim();
    }
    return celdas;
  });
}
