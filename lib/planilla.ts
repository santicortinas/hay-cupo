import { crc32 } from "node:zlib";

// Un .xlsx es un zip con XML adentro. Va escrito a mano: con cinco formatos alcanza y evita sumar una librería.
type Valor = string | number | null;
type Tipo = "texto" | "plata" | "fecha" | "mes";
type Hoja = { nombre: string; titulo: string; nota: string; columnas: { titulo: string; ancho: number; tipo?: Tipo }[]; filas: Valor[][]; /** Qué se puede elegir en una columna, como lista desplegable. */ elegir?: { columna: number; valores: string[] } };

// Excel rechaza el archivo entero si aparece un carácter de control.
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
  .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Excel cuenta los días desde 1900. */
const dia = (iso: string) => Date.parse(iso) / 86_400_000 + 25569;
// La posición es el estilo en ESTILOS.
const ESTILO = { nada: 0, titulo: 1, nota: 2, cabecera: 3, texto: 4, plata: 5, fecha: 6, mes: 7, total: 8, totalPlata: 9, alerta: 10, cabeceraPlata: 11 };

const texto = (ref: string, v: string, s: number) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;

/** Planilla con título, filtros, encabezado fijo y, si hay plata, una fila de totales. */
export function planilla({ nombre, titulo, nota, columnas, filas, elegir }: Hoja) {
  const letra = (i: number) => String.fromCharCode(65 + i);
  const ultima = letra(columnas.length - 1);
  const celda = (v: Valor, i: number, fila: number) => {
    const ref = letra(i) + fila, tipo = columnas[i].tipo ?? "texto";
    if (v === null || v === "") return `<c r="${ref}" s="${ESTILO[tipo]}"/>`;
    // Todo texto va como texto: un nombre que empieza con "=" no se vuelve fórmula.
    if (tipo === "texto") return texto(ref, String(v), v === "Vencida" ? ESTILO.alerta : ESTILO.texto);
    return `<c r="${ref}" s="${ESTILO[tipo]}"><v>${tipo === "plata" ? Number(v) : dia(String(v))}</v></c>`;
  };
  const fin = 4 + filas.length;
  const renglones = [
    `<row r="1" ht="26" customHeight="1">${texto("A1", titulo, ESTILO.titulo)}</row>`,
    `<row r="2">${texto("A2", nota, ESTILO.nota)}</row>`,
    `<row r="4" ht="24" customHeight="1">${columnas.map((c, i) => texto(`${letra(i)}4`, c.titulo, c.tipo === "plata" ? ESTILO.cabeceraPlata : ESTILO.cabecera)).join("")}</row>`,
    ...filas.map((f, n) => `<row r="${n + 5}" ht="20" customHeight="1">${f.map((v, i) => celda(v, i, n + 5)).join("")}</row>`),
  ];
  if (filas.length && columnas.some((c) => c.tipo === "plata"))
    renglones.push(`<row r="${fin + 2}" ht="24" customHeight="1">${columnas.map((c, i) => c.tipo === "plata"
      // 109 suma solo lo que dejan ver los filtros.
      ? `<c r="${letra(i)}${fin + 2}" s="${ESTILO.totalPlata}"><f>SUBTOTAL(109,${letra(i)}5:${letra(i)}${fin})</f><v>${filas.reduce((s, f) => s + Number(f[i] ?? 0), 0)}</v></c>`
      : texto(`${letra(i)}${fin + 2}`, i ? "" : "Total", ESTILO.total)).join("")}</row>`);
  const lista = elegir?.valores.join(",") ?? "";
  // Excel no admite comas ni más de 255 letras en estas listas: en ese caso va sin lista, y el plan se elige al revisar.
  const conLista = lista && lista.length <= 255 && !elegir!.valores.some((v) => /[,"]/.test(v));
  const hoja = `<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${
    columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho}" customWidth="1"/>`).join("")}</cols><sheetData>${renglones.join("")}</sheetData><autoFilter ref="A4:${ultima}${Math.max(fin, 5)}"/>${conLista ? `<dataValidations count="1"><dataValidation type="list" errorStyle="warning" allowBlank="1" sqref="${letra(elegir!.columna)}5:${letra(elegir!.columna)}${fin}"><formula1>"${xml(lista)}"</formula1></dataValidation></dataValidations>` : ""}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`;
  return zip({
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TIPO}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TIPO}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TIPO}.styles+xml"/></Types>`,
    "_rels/.rels": `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="${xml(nombre)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": ESTILOS,
    "xl/worksheets/sheet1.xml": hoja,
  });
}

const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const TIPO = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const fuente = (resto: string, tam = 11) => `<font>${resto}<sz val="${tam}"/><color rgb="FF%"/><name val="Calibri"/></font>`;
/** `sangria` separa el texto del borde y, en los encabezados de plata, del botón del filtro. */
const estilo = (num: number, letra: number, fondo: number, borde: number, alinear: string, sangria = 1) =>
  `<xf numFmtId="${num}" fontId="${letra}" fillId="${fondo}" borderId="${borde}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"${alinear && ` horizontal="${alinear}" indent="${sangria}"`}/></xf>`;
const ESTILOS = `<styleSheet xmlns="${NS}"><numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;$&quot;\\ #,##0;\\-&quot;$&quot;\\ #,##0;\\-"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="[$-2C0A]mmmm\\ yyyy"/></numFmts><fonts count="6">${[
  fuente("").replace("%", "1B1B19"), fuente("<b/>", 16).replace("%", "1B1B19"), fuente("").replace("%", "62625C"),
  fuente("<b/>").replace("%", "FFFFFF"), fuente("<b/>").replace("%", "1B1B19"), fuente("<b/>").replace("%", "B3261E"),
].join("")}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${
  ["1B1B19", "F4EEE4"].map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`).join("")}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFE6DFD3"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12">${[
  estilo(0, 0, 0, 0, ""), estilo(0, 1, 0, 0, ""), estilo(0, 2, 0, 0, ""), estilo(0, 3, 2, 0, "left"), estilo(49, 0, 0, 1, "left"), estilo(164, 0, 0, 1, "right"),
  estilo(165, 0, 0, 1, "left"), estilo(166, 0, 0, 1, "left"), estilo(0, 4, 3, 0, "left"), estilo(164, 4, 3, 0, "right"), estilo(49, 5, 0, 1, "left"), estilo(0, 3, 2, 0, "right", 3),
].join("")}</cellXfs></styleSheet>`;

/** Zip sin comprimir: son planillas chicas. */
function zip(archivos: Record<string, string>) {
  const partes: Buffer[] = [], indice: Buffer[] = [];
  let donde = 0;
  for (const [nombre, contenido] of Object.entries(archivos)) {
    const ruta = Buffer.from(nombre), datos = Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${contenido}`);
    const comun = Buffer.alloc(26);
    comun.writeUInt16LE(20, 0);
    comun.writeUInt16LE(0x21, 8); // 1/1/1980: el formato exige una fecha válida.
    comun.writeUInt32LE(crc32(datos), 10);
    comun.writeUInt32LE(datos.length, 14);
    comun.writeUInt32LE(datos.length, 18);
    comun.writeUInt16LE(ruta.length, 22);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    comun.copy(central, 6);
    central.writeUInt32LE(donde, 42);
    indice.push(central, ruta);
    partes.push(Buffer.from([0x50, 0x4b, 3, 4]), comun, ruta, datos);
    donde += 30 + ruta.length + datos.length;
  }
  const central = Buffer.concat(indice), fin = Buffer.alloc(22), n = indice.length / 2;
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(n, 8);
  fin.writeUInt16LE(n, 10);
  fin.writeUInt32LE(central.length, 12);
  fin.writeUInt32LE(donde, 16);
  return Buffer.concat([...partes, central, fin]);
}
