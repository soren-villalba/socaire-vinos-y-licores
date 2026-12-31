// Ventas de Wansoft para cocina. Funciones puras: se prueban en ../../tests/cocina-ventas.test.mjs.
import { leerLibro } from '../../js/wansoft.js';

const limpio = (c) => String(c ?? '').replace(/\s+/g, ' ').trim();
/** Quita el prefijo de canal (CO. DE. TG. RP. UE. C.): el mismo platillo vendido por varios canales se suma. */
export const sinPrefijo = (n) => limpio(n).replace(/^(CO|DE|TG|RP|UE|C)\.\s+/i, '');
export const clavePlatillo = (n) => sinPrefijo(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

/** [{ nombre, grupo, cantidad }] → [{ clave, nombre, grupo, cantidad }], uno por platillo. */
export function juntar(items) {
  const m = new Map();
  for (const x of items) {
    const clave = clavePlatillo(x.nombre);
    if (!clave || typeof x.cantidad !== 'number' || !Number.isFinite(x.cantidad)) continue;
    const a = m.get(clave);
    if (a) { a.cantidad = Math.round((a.cantidad + x.cantidad) * 1e4) / 1e4; a.grupo ||= x.grupo || null; } else m.set(clave, { clave, nombre: sinPrefijo(x.nombre).toUpperCase(), grupo: x.grupo || null, cantidad: x.cantidad });
  }
  return [...m.values()].sort((a, b) => b.cantidad - a.cantidad);
}

const numero = (t) => { const s = limpio(t).replace(/[,$\s]/g, ''); return s !== '' && Number.isFinite(Number(s)) ? Number(s) : null; };
const ENC_NOMBRE = /^(platillo|nombre|articulo|producto|modificador)\b/, sinAc = (t) => limpio(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/**
 * Texto pegado de Excel: Platillo, Tamaño, Cantidad; debajo puede venir la tabla de modificadores con su propio encabezado.
 * Con encabezado se usan sus columnas; sin él, la primera celda es el platillo y el último número la cantidad.
 */
export function leerPegado(txt) {
  let cn = 0, cc = null; const items = []; let ignoradas = 0;
  for (const linea of String(txt || '').split(/\r?\n/)) {
    if (!linea.trim()) continue;
    const c = linea.split('\t').map(limpio), enc = c.map(sinAc);
    const iC = enc.findIndex((x) => /^cantidad/.test(x)), iN = enc.findIndex((x) => ENC_NOMBRE.test(x) && !/^clave/.test(x));
    if (iC >= 0 && iN >= 0) { cn = iN; cc = iC; continue; }
    let q = null;
    if (cc !== null) q = numero(c[cc]); else for (let i = c.length - 1; i > cn && q === null; i--) q = numero(c[i]);
    if (!c[cn] || q === null || /^(sub)?total/.test(enc[cn]) || numero(c[cn]) !== null) { ignoradas++; continue; }
    items.push({ nombre: c[cn], grupo: null, cantidad: q });
  }
  return { items: juntar(items), ignoradas, desde: null, hasta: null };
}

/** Hojas del Excel de Wansoft (filas de celdas). Regresa { items, sucursal, desde, hasta } o null si no lo reconoce. */
export function leerReporte(hojas) {
  const r = leerLibro(hojas);
  return r && { ...r, items: juntar(r.items) };
}
