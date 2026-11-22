// Prueba del lector de PDF con pdf.js real.
// Uso: node tests/pdf.test.mjs <ruta a node_modules> <ruta al PDF>
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { leerPdfProveedor } from '../js/pdf-proveedor.js';

const [nm, pdfPath] = process.argv.slice(2);
const pdfjs = await import(pathToFileURL(path.join(nm, 'pdfjs-dist/legacy/build/pdf.mjs')).href);
const buf = readFileSync(pdfPath);
const file = { arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
const r = await leerPdfProveedor(file, pdfjs);
const unidades = r.filas.reduce((s, f) => s + f.unidades, 0);
console.log({ folio: r.folio, fecha: r.fecha, subtotal: r.subtotal, porSurtir: r.porSurtir, filas: r.filas.length, unidades, suma: r.sumaImportes });
const check = (c, m) => { if (!c) { console.error('FALLA:', m); process.exitCode = 1; } else console.log('ok:', m); };
check(r.folio === 'W-MTY316', 'folio');
check(r.fecha === '2026-10-29', 'fecha');
check(r.subtotal === 418969.76, 'subtotal');
check(r.porSurtir === true, 'POR SURTIR');
check(r.filas.length === 52, '52 filas');
check(unidades === 775, '775 botellas');
check(Math.abs(r.sumaImportes - r.subtotal) <= 0.02, 'cuadra contra subtotal');
const ojo = r.filas.find((f) => f.articulo === 'MEZODTJ7M0020');
check(ojo && ojo.nombre === 'OJO DE TIGRE JOVEN 750 ML + OJO DE TIGRE REPOSADO 200 ML', 'nombre en dos renglones');
const hend = r.filas.find((f) => f.articulo === 'GINH7MXXX00750');
check(hend && hend.descto === null && hend.importe === 731.9, 'fila sin descuento');
check(!r.filas.some((f) => /SURTIR|CUATROCIENTOS/.test(f.nombre)), 'no mezcla el pie del documento');
