// Ventas de Wansoft contra las botellas en barra. Funciones puras: se prueban en tests/wansoft.test.mjs.
//
//  1. leerLibro: el Excel "Ventas por sucursal" de Wansoft → sucursal, periodo e items vendidos (clave, nombre, grupo, cantidad).
//  2. unirItems: cada item con lo que ya se decidió de él (cp_wansoft_items) y su receta (cp_wansoft_recetas). De los nuevos, solo
//     los que parecen llevar licor quedan "por decidir"; comida, refrescos, cerveza y botellas completas empiezan sin contarse.
//  3. consumosDe: ventas × receta = ml que debieron salir de cada producto.
//  4. armarGrupos: los reparte entre las botellas en barra. Wansoft no sabe de qué botella salió cada shot, así que se reparten
//     según lo que bajó cada una: la suma siempre es lo que dice el reporte.

import { round } from './calc.js';
import { norm, empatarProducto } from './pegado.js';
import { baseDe, calcPesaje, TOLERANCIA } from './peso.js';

const texto = (c) => String(c ?? '').replace(/\s+/g, ' ').trim();

/**
 * Lee las hojas del reporte. hojas: [[fila, …], …], cada fila un arreglo de celdas.
 * La hoja trae varias tablas lado a lado: se usan "Ventas por platillo / artículo" (Clave, Nombre, Grupo, Cantidad) y
 * "Ventas por modificador" (Grupo, Clave, Nombre, Tamaño, Cantidad). Regresa { sucursal, desde, hasta, items } o null si no es el reporte.
 */
export function leerLibro(hojas) {
  const items = new Map();
  let sucursal = null, desde = null, hasta = null, encontrada = false;
  const sumar = (clave, nombre, grupo, cantidad) => {
    if (!clave || !nombre || typeof cantidad !== 'number') return;
    const x = items.get(clave);
    if (x) x.cantidad = round(x.cantidad + cantidad, 4);
    else items.set(clave, { clave, nombre, grupo: grupo || null, cantidad });
  };
  for (const filas of hojas) {
    filas.forEach((f, i) => f.forEach((c) => {
      const m = typeof c === 'string' && /^Del (\d{4}-\d{2}-\d{2}) al (\d{4}-\d{2}-\d{2})/.exec(c.trim());
      if (!m || desde) return;
      [, desde, hasta] = m;
      sucursal = (filas[i + 1] || []).map(texto).find(Boolean) || null; // la sucursal va en el renglón de abajo
    }));
    const h = filas.findIndex((f) => f.some((c) => /^clave platillo/.test(norm(c))));
    if (h < 0 || encontrada) continue;
    const enc = filas[h].map((c) => norm(c).trim());
    enc.forEach((c, i) => {
      if (!/^clave platillo/.test(c)) return;
      const esItems = enc[i + 2] === 'grupo' && enc[i + 3] === 'cantidad';
      const esModif = enc[i - 1] === 'grupo' && enc[i + 3] === 'cantidad';
      if (!esItems && !esModif) return; // la tabla "por tamaño" repite las mismas ventas
      if (esItems) encontrada = true;
      for (const f of filas.slice(h + 1)) sumar(texto(f[i]), texto(f[i + 1]), texto(f[esItems ? i + 2 : i - 1]), f[i + 3]);
    });
  }
  return encontrada && items.size ? { sucursal, desde, hasta, items: [...items.values()] } : null;
}

/** 'licor' (puede llevar algo de una botella en barra), 'bebida' (cerveza, refresco, café…) u 'otro' (comida, arcade, envíos…). */
export function tipoItem({ nombre, grupo }) {
  const g = norm(grupo), n = norm(nombre);
  const sinAlcohol = /mocktail|kids|modificador/.test(g);
  if (!sinAlcohol && /destilad|mixolog|coctel|cocktail|licor|brandy|cognac|tequila|mezcal|whisk|vodka|ginebra|\bron(es)?\b|\bvinos?\b/.test(g)) return 'licor';
  const bebida = /refresco|cerveza|\btap\b|draft|barril|\bcafe|\bte\b|mocktail|mixolog|mixxer|bebida|jugo|agua|modificadores destilados/.test(g);
  if (/\bshot\b|carajillo|martini|spritz|margarita|mojito|negroni|sangria|cocktail|coctel/.test(n) && !/mocktail|kids|refresco/.test(g)) return 'licor';
  return bebida ? 'bebida' : 'otro';
}

/** Botella completa vendida en mesa: no sale de una botella en barra. */
export const esBotellaCompleta = ({ nombre, grupo }) => /botella/.test(norm(grupo)) || /^(bot|botella)\b|\b(bot|botella)$/.test(norm(nombre).replace(/\./g, ' ').trim());

/**
 * Items del reporte (o ya guardados) con su decisión y receta. Regresa [{ clave, nombre, grupo, cantidad, tipo, contar, receta, guardado }].
 * contar null = falta decidir.
 */
export function unirItems(delReporte, guardados = [], recetas = []) {
  const porClave = new Map((guardados || []).map((x) => [x.clave, x]));
  const receta = new Map();
  for (const r of recetas || []) { if (!receta.has(r.clave)) receta.set(r.clave, []); receta.get(r.clave).push({ sku: r.sku, ml: r.ml ?? null }); }
  const vistas = new Set((delReporte || []).map((x) => x.clave));
  const todos = [...(delReporte || []), ...(guardados || []).filter((x) => !vistas.has(x.clave)).map((x) => ({ ...x, cantidad: null }))];
  return todos.map((x) => {
    const g = porClave.get(x.clave), tipo = tipoItem(x);
    return { clave: x.clave, nombre: x.nombre, grupo: x.grupo, cantidad: x.cantidad, tipo, guardado: !!g,
      contar: g ? g.contar ?? null : tipo === 'licor' && !esBotellaCompleta(x) ? null : false, receta: receta.get(x.clave) || [] };
  });
}

/** Lo que falta para poder contar un item: 'decidir', 'receta' o null. */
export const faltaEn = (x) => (x.contar === null ? 'decidir' : x.contar && !x.receta.length ? 'receta' : null);

const ABREVIA = [[/\bj\s*\.?\s*w\b\.?/g, 'jw'], [/\bmtro\b\.?/g, 'maestro'], [/\b(teq|ted|mez|tradicional(?= (plata|reposado|cristalino)))\b\.?/g, (m) => (m.startsWith('trad') ? 'jose cuervo tradicional' : ' ')],
  [/\bbucanans?/g, 'buchanans'], [/\b(copas?|cop|shots?|derecho|caballito)\b\.?/g, ' '], [/[´’']/g, '']];
const PALABRA_CORTA = new Set(['ml', 'del', 'los', 'las', 'con', 'anos', 'ano', 'the']);
const palabras = (t) => norm(t).replace(/[´’']/g, '').split(/[^a-z0-9ñ]+/).filter((w) => w && !PALABRA_CORTA.has(w));

/**
 * Prepara la búsqueda de "copas" en el Catálogo. Si un producto existe en varios tamaños, gana el que está en barra y luego el
 * más cercano a 750 ml. Regresa una función: item → { sku, seguro, doble } o null.
 */
export function sugeridor(productos, skusEnBarra = []) {
  const enBarra = new Set(skusEnBarra);
  const orden = (p) => (enBarra.has(p.sku) ? 0 : 1 + Math.abs((Number(p.presentacion_ml) || 750) - 750));
  const porNombre = new Map();
  for (const p of productos) {
    const k = norm(p.producto).replace(/\b\d{3,4}\s*ml\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!porNombre.has(k) || orden(p) < orden(porNombre.get(k).p)) porNombre.set(k, { p, k });
  }
  const unicos = [...porNombre.values()].map(({ p, k }) => ({ sku: p.sku, producto: k, marca: null, palabra_distintiva: p.palabra_distintiva }));
  const pals = new Map(unicos.map((p) => [p.sku, new Set(palabras(p.producto))]));
  return (item) => {
    let t = norm(item.nombre);
    for (const [re, por] of ABREVIA) t = t.replace(re, por);
    t = t.replace(/\s+/g, ' ').trim();
    const e = empatarProducto(t, unicos);
    if (!e.sku || e.confianza === 'dudoso') return null;
    const suyas = pals.get(e.sku);
    // Seguro solo si el nombre no trae nada de más ("Mezcal Berries") y ningún otro producto tiene esas mismas palabras ("Don Julio" a secas).
    const w = palabras(t).filter((x) => !/^dobles?$/.test(x));
    const caben = [...pals.values()].filter((x) => w.every((y) => x.has(y)));
    const seguro = w.every((y) => suyas.has(y)) && (caben.length === 1 || w.length === suyas.size);
    return { sku: e.sku, seguro, doble: /\bdobles?\b/.test(t) };
  };
}

/** Ventas × receta. Regresa [{ sku, ml, cantidad, item }]; ml null = un shot de la botella. */
export const consumosDe = (items) => items.filter((x) => x.contar && x.cantidad).flatMap((x) => x.receta.map((r) => ({ sku: r.sku, ml: r.ml, cantidad: x.cantidad, item: x.nombre })));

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
 * Un grupo por producto en barra: { sku, producto, ml, shots, estado, errores[], filas: [{ botella, base, peso, shots, r }] }.
 *   consumos: de consumosDe(). pesos: { [botella_id]: gramos }. estado: 'sin-pesar' | 'incompleto' | 'error' | 'listo'.
 */
export function armarGrupos({ botellas, pesajes, consumos, pesos, tolerancia = TOLERANCIA }) {
  const porSku = new Map();
  for (const b of botellas) { if (!porSku.has(b.sku)) porSku.set(b.sku, []); porSku.get(b.sku).push(b); }
  return [...porSku].map(([sku, bs]) => {
    const shotMl = Number(bs[0].shot_ml);
    const ml = consumos.filter((c) => c.sku === sku).reduce((a, c) => a + c.cantidad * (c.ml || shotMl), 0);
    const filas = bs.map((b) => ({ botella: b, base: baseDe(b, pesajes), peso: pesos[b.id] ?? null, shots: null, r: null }));
    const pesadas = filas.filter((f) => f.peso > 0).length;
    const g = { sku, producto: bs[0].producto || sku, ml, shots: round(ml / shotMl, 2), errores: [], filas };
    if (!pesadas) return { ...g, estado: 'sin-pesar' };
    if (pesadas < filas.length) return { ...g, estado: 'incompleto' };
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
