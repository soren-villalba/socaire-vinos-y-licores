// Pesar varias botellas con el reporte de ventas de Wansoft pegado. Funciones puras: se prueban en tests/wansoft.test.mjs.
//
//  1. leerReporte: texto copiado de Excel (columnas) o renglones sueltos → [{ nombre, cantidad }], sumando nombres repetidos.
//  2. sugerir: empata cada nombre con el Catálogo. Solo se cuenta solo lo que coincide por completo; un coctel, una botella
//     completa o un nombre a medias queda "por revisar" y lo decide la persona.
//  3. aplicarMemoria: las decisiones de la persona se recuerdan por nombre, para no repetirlas en cada corte.
//  4. armarGrupos: junta las ventas por producto y las reparte entre sus botellas. Wansoft no sabe de qué botella salió
//     cada shot, así que se reparten según lo que bajó cada una: la suma siempre es lo que dice el reporte.

import { round } from './calc.js';
import { norm, empatarProducto, indiceProductos } from './pegado.js';
import { baseDe, calcPesaje, SHOT_ML, TOLERANCIA } from './peso.js';

const LETRAS = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/;
const TOTAL = /^(sub\s*-?\s*total|total(es)?|gran total)\b/;
const COL_CANTIDAD = /^(cant\b|cantidad|cantidades|vendid|unidades|piezas|pzas?\b|qty)/;
const COL_NOMBRE = /^(producto|platillo|descripcion|articulo|nombre|concepto)/;

/** "4", "4.00", "1,250" → número. Importes con $, porcentajes y textos → null. */
export function numeroCelda(c) {
  const t = String(c ?? '').trim();
  if (!/^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(t)) return null;
  return Number(t.replace(/,/g, ''));
}

/** Clave para recordar un nombre del reporte sin importar acentos, mayúsculas ni signos. */
export const claveNombre = (t) => norm(t).replace(/[^a-z0-9ñ.]+/g, ' ').trim();

/** Renglón sin columnas: "4 Don Julio 70", "Don Julio 70 x4", "1800 Reposado 4". Gana la lectura cuyo nombre empata mejor. */
function leerRenglon(linea, productos, indice) {
  const t = linea.replace(/\$\s*[\d.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  let m = /^(\d+)\s*[x×]\s+(\S.*)$/i.exec(t);
  if (m) return { nombre: m[2], cantidad: Number(m[1]) };
  m = /^(.*\S)\s+[x×]\s*(\d+)$/i.exec(t);
  if (m) return { nombre: m[1], cantidad: Number(m[2]) };
  const lecturas = [];
  if ((m = /^(.*\S)\s+(\d+(?:\.\d+)?)$/.exec(t))) lecturas.push({ nombre: m[1].replace(/\s*[-–—:,;|]+$/, ''), cantidad: Number(m[2]) });
  if ((m = /^(\d+(?:\.\d+)?)\s+(\S.*)$/.exec(t))) lecturas.push({ nombre: m[2], cantidad: Number(m[1]) });
  lecturas.push({ nombre: t, cantidad: null });
  const puntos = (x) => empatarProducto(x.nombre, productos, indice).puntos;
  return lecturas.filter((x) => LETRAS.test(x.nombre)).reduce((a, b) => (puntos(b) > puntos(a) ? b : a));
}

/**
 * Lee el reporte. Regresa { lineas: [{ clave, nombre, cantidad }], sinCantidad: [nombre], conEncabezado }.
 * Con encabezados se usan sus columnas; sin ellos, la cantidad es el primer número después del nombre (o el último antes).
 */
export function leerReporte(texto, productos = []) {
  const indice = indiceProductos(productos);
  const porClave = new Map();
  const sinCantidad = [];
  let cols = null, conEncabezado = false;
  for (const crudo of String(texto || '').split(/\r?\n/)) {
    const linea = crudo.replace(/\u00a0/g, ' ');
    if (!LETRAS.test(linea)) continue;
    const celdas = (linea.includes('\t') ? linea.split('\t') : linea.trim().split(/\s{2,}/)).map((c) => c.trim());
    if (celdas.some((c) => TOTAL.test(norm(c)))) continue;
    const iCant = celdas.findIndex((c) => COL_CANTIDAD.test(norm(c)));
    const iNom = celdas.findIndex((c) => COL_NOMBRE.test(norm(c)));
    if (iCant >= 0 && iNom >= 0 && iCant !== iNom && !celdas.some((c) => numeroCelda(c) !== null)) {
      cols = linea.includes('\t') ? { iCant, iNom } : null;
      conEncabezado = conEncabezado || !!cols;
      continue;
    }
    let nombre, cantidad;
    if (cols && linea.includes('\t')) {
      nombre = celdas[cols.iNom] || '';
      cantidad = numeroCelda(celdas[cols.iCant]);
      if (!LETRAS.test(nombre)) continue;
    } else if (celdas.filter(Boolean).length >= 2) {
      // el nombre es la celda con letras más larga (la clave "TEQ01" o la categoría corta no ganan)
      const i = celdas.reduce((a, c, j) => (LETRAS.test(c) && (a < 0 || c.length > celdas[a].length) ? j : a), -1);
      const nums = celdas.map((c, j) => ({ j, n: numeroCelda(c) })).filter((x) => x.n !== null);
      const despues = nums.find((x) => x.j > i), antes = nums.filter((x) => x.j < i).pop();
      nombre = celdas[i];
      cantidad = (despues || antes || { n: null }).n;
    } else ({ nombre, cantidad } = leerRenglon(linea.trim(), productos, indice));
    const clave = claveNombre(nombre);
    if (!clave) continue;
    if (cantidad === null) { sinCantidad.push(nombre); continue; }
    const x = porClave.get(clave);
    if (x) x.cantidad = round(x.cantidad + cantidad, 4);
    else porClave.set(clave, { clave, nombre, cantidad });
  }
  return { lineas: [...porClave.values()], sinCantidad, conEncabezado };
}

const SERVICIO = /\b(shots?|copas?|copeo|derech[oa]s?|caballitos?|tragos?|onzas?|oz|dobles?)\b/g;

/** Qué se sirvió: quita las palabras de servicio del nombre y saca los ml si los dice. ml null = un shot normal. */
export function leerServicio(nombre, shotMl = SHOT_ML) {
  let t = norm(nombre), ml = null;
  const botella = /\b(botellas?|bot|btl)\b/.test(t);
  t = t.replace(/(\d+(?:\.\d+)?)\s*(?:oz|onzas?)\b/g, (m, n) => { ml = Number(n) * 29.5735; return ' '; });
  // hasta 120 ml es una medida servida; más que eso es la presentación de la botella ("750 ml")
  t = t.replace(/(\d+(?:\.\d+)?)\s*ml\b/g, (m, n) => { if (Number(n) > 120) return m; ml = Number(n); return ' '; });
  if (ml === null && /\bdobles?\b/.test(t)) ml = 2 * shotMl;
  if (ml !== null) ml = Math.abs(ml - shotMl) <= 1 ? null : round(ml, 1);
  return { limpio: t.replace(SERVICIO, ' ').replace(/\s+/g, ' ').trim(), ml, botella };
}

/**
 * Empata cada línea con el Catálogo (completo, para notar los nombres ambiguos). Regresa las líneas con
 * { sku, contar, ml, motivo }: contar true = se cuenta; null = por revisar; false = no se cuenta.
 */
export function sugerir(lineas, productos, skusEnBarra, shotMl = SHOT_ML) {
  const indice = indiceProductos(productos);
  const enBarra = new Set(skusEnBarra);
  // ¿El nombre trae alguna palabra que el producto no tiene? "Paloma José Cuervo Tradicional": puede ser un coctel con otra medida
  const sobra = (limpio, sku) => {
    const pal = [...indice.get(sku)];
    return limpio.split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 3 && !['ml', 'del', 'los', 'las', 'con', 'anos', 'ano'].includes(w))
      .some((w) => !pal.some((x) => x === w || (w.length >= 4 && x.length >= 4 && (x.startsWith(w) || w.startsWith(x)))));
  };
  return lineas.map((l) => {
    const s = leerServicio(l.nombre, shotMl);
    const e = empatarProducto(s.limpio, productos, indice);
    const candidatos = [...new Set([e.sku, ...(e.sku ? e.alternativas : [])])].filter(Boolean);
    const cand = enBarra.has(e.sku) ? e.sku : e.confianza === 'seguro' ? null : candidatos.find((x) => enBarra.has(x)) || null;
    if (!cand) {
      const vendido = e.sku && e.confianza !== 'dudoso' && !s.botella && !sobra(s.limpio, e.sku);
      return { ...l, sku: vendido ? e.sku : null, contar: false, ml: s.ml, motivo: vendido ? 'fuera' : 'ajeno' };
    }
    if (s.botella) return { ...l, sku: cand, contar: null, ml: s.ml, motivo: 'botella' };
    const seguro = e.sku === cand && e.confianza === 'seguro' && (!sobra(s.limpio, cand) || e.puntos >= 0.95);
    return { ...l, sku: cand, contar: seguro ? true : null, ml: s.ml, motivo: seguro ? 'seguro' : 'parecido' };
  });
}

/** Aplica lo que la persona ya decidió. memoria: { [clave]: { sku, contar, ml } }. */
export function aplicarMemoria(lineas, memoria, skusEnBarra) {
  const enBarra = new Set(skusEnBarra);
  return lineas.map((l) => {
    const m = (memoria || {})[l.clave];
    if (!m) return l;
    if (m.contar && !enBarra.has(m.sku)) return { ...l, ...m, contar: false, motivo: 'fuera' };
    return { ...l, ...m, motivo: 'decidido' };
  });
}

/** Reparte `total` según `pesos`, sin pasar los `topes`; lo que no cabe en ninguno queda en el primero (y calcPesaje avisa). */
export function repartir(total, pesos, topes) {
  const r = pesos.map(() => 0);
  let falta = total;
  for (let vuelta = 0; vuelta <= pesos.length && falta > 1e-9; vuelta++) {
    const libres = r.map((_, i) => i).filter((i) => topes[i] - r[i] > 1e-9);
    if (!libres.length) break;
    let w = libres.map((i) => pesos[i]);
    if (!(w.reduce((a, b) => a + b, 0) > 0)) w = libres.map((i) => topes[i] - r[i]);
    const suma = w.reduce((a, b) => a + b, 0), porDar = falta;
    libres.forEach((i, k) => { const x = Math.min(porDar * w[k] / suma, topes[i] - r[i]); r[i] += x; falta -= x; });
  }
  if (falta > 1e-9 && r.length) r[0] += falta;
  return r;
}

/**
 * Un grupo por producto en barra: { sku, producto, ml, shots, pendientes, estado, errores[], filas: [{ botella, base, peso, shots, r }] }.
 *   pesos: { [botella_id]: gramos }. estado: 'sin-pesar' | 'incompleto' | 'por-revisar' | 'error' | 'listo'.
 */
export function armarGrupos({ botellas, pesajes, lineas, pesos, tolerancia = TOLERANCIA }) {
  const porSku = new Map();
  for (const b of botellas) { if (!porSku.has(b.sku)) porSku.set(b.sku, []); porSku.get(b.sku).push(b); }
  return [...porSku].map(([sku, bs]) => {
    const shotMl = Number(bs[0].shot_ml);
    const mias = lineas.filter((l) => l.sku === sku);
    const ml = mias.filter((l) => l.contar === true).reduce((a, l) => a + l.cantidad * (l.ml || shotMl), 0);
    const pendientes = mias.filter((l) => l.contar === null).length;
    const filas = bs.map((b) => ({ botella: b, base: baseDe(b, pesajes), peso: pesos[b.id] ?? null, shots: null, r: null }));
    const pesadas = filas.filter((f) => f.peso > 0).length;
    const g = { sku, producto: bs[0].producto || sku, ml, shots: round(ml / shotMl, 2), pendientes, errores: [], filas };
    if (!pesadas) return { ...g, estado: 'sin-pesar' };
    if (pesadas < filas.length) return { ...g, estado: 'incompleto' };
    if (pendientes) return { ...g, estado: 'por-revisar' };
    if (ml < 0) return { ...g, estado: 'error', errores: ['El reporte trae más cancelaciones que ventas de este producto. Revisa el corte.'] };
    const dens = (b) => Number(b.densidad);
    const partes = repartir(ml, filas.map((f) => Math.max(0, (f.base - (f.peso - Number(f.botella.tara_g))) / dens(f.botella))), filas.map((f) => f.base / dens(f.botella)));
    filas.forEach((f, i) => {
      f.shots = round(partes[i] / Number(f.botella.shot_ml), 2);
      f.r = calcPesaje({ botella: f.botella, baseG: f.base, pesoBrutoG: f.peso, shotsVendidos: f.shots, tolerancia });
      for (const e of f.r.errores) g.errores.push(filas.length > 1 ? `#${f.botella.id}: ${e}` : e);
    });
    return { ...g, estado: g.errores.length ? 'error' : 'listo' };
  });
}
