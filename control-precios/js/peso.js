// Control de inventario por peso (botellas abiertas en barra). Funciones puras: se prueban en tests/peso.test.mjs.
//
// Lógica (mapa del usuario, 21/11/2026):
//  1. Alta: la botella se pesa LLENA Y CERRADA. Líquido (g) = ml × densidad de su categoría.
//     Tara (vidrio, tapa, etiqueta) = peso lleno − líquido. Se guarda y después se descuenta sola.
//  2. Gramos por shot = ml del shot × densidad (por defecto 44 ml; 750 ml rinde 17 shots).
//  3. Teórico = líquido de partida − shots vendidos (Wansoft) × gramos por shot.
//     Líquido de partida = lo que dio el pesaje anterior (o el líquido lleno si es el primero).
//  4. Real = peso en báscula − tara. Diferencia = real − teórico.
//     |diferencia| ≤ tolerancia → Cuadra. Falta líquido → Merma. Sobra líquido → Sobrante.
//  La tolerancia es un % del líquido de la botella llena (5% de 712 g ≈ 36 g, menos de un shot).
//  Nunca se acepta el alta de una botella abierta (tara confiable y salubridad).

import { round } from './calc.js';

export const SHOT_ML = 44;          // 1.5 oz
export const TOLERANCIA = 0.05;     // 5 %
export const TARA_MIN_G = 50;       // menos que esto no es una botella de vidrio llena: algo está mal

/** Densidades de referencia (g/ml) por categoría, para pruebas y para precargar. Fuentes en la migración 2026-11-22. */
export const DENSIDADES_REF = {
  'Vino tinto': 0.99, 'Vino blanco': 0.99, 'Vino rosado': 1.00, Espumoso: 1.00,
  Tequila: 0.95, Mezcal: 0.95, Whisky: 0.95, Ron: 0.96, Vodka: 0.96, Ginebra: 0.95,
  Licor: 1.17, 'Licor de crema': 1.06, Aperitivo: 0.94, 'Brandy / Cognac': 0.96, Cerveza: 1.01,
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Densidad de la categoría del producto (null si la categoría no la tiene). densidades: filas de cp_densidades. */
export function densidadDe(producto, densidades) {
  if (!producto) return null;
  const c = (densidades || []).find((x) => x.categoria === producto.categoria);
  const d = c ? num(Number(c.densidad)) : null;
  return d && d > 0 ? d : null;
}

/** Cuántos shots completos salen de una botella. */
export const shotsPorBotella = (ml, shotMl = SHOT_ML) => (ml > 0 && shotMl > 0 ? Math.floor(ml / shotMl + 1e-9) : 0);

/** Tara promedio de las botellas ya dadas de alta del mismo SKU (para detectar una botella abierta o incompleta). */
export function taraReferencia(botellas, sku, sinId) {
  const t = (botellas || []).filter((b) => b.sku === sku && b.id !== sinId).map((b) => Number(b.tara_g)).filter((x) => x > 0);
  return t.length ? round(t.reduce((a, b) => a + b, 0) / t.length, 1) : null;
}

/**
 * Alta de una botella. Regresa { ok, errores[], liquido_g, tara_g, gramos_shot, shots }.
 * d = { ml, densidad, pesoLlenoG, shotMl, sellada, taraRef, tolerancia }
 */
export function calcAlta({ ml, densidad, pesoLlenoG, shotMl = SHOT_ML, sellada, taraRef = null, tolerancia = TOLERANCIA }) {
  const errores = [];
  if (sellada !== true) errores.push('Solo se dan de alta botellas llenas, cerradas y con su sello. Una botella abierta no se acepta: su tara no es confiable y por salubridad no debe entrar a la barra.');
  if (!(ml > 0)) errores.push('El producto no tiene presentación en ml. Corrígelo en Catálogo.');
  if (!(densidad > 0)) errores.push('La categoría del producto no tiene densidad. Agrégala en Configuración de precios → Categorías.');
  if (!(pesoLlenoG > 0)) errores.push('Escribe lo que marca la báscula, en gramos.');
  if (!(shotMl > 0)) errores.push('El tamaño del shot debe ser mayor a 0 ml.');
  if (errores.length) return { ok: false, errores };

  const liquido_g = round(ml * densidad, 1);
  const tara_g = round(pesoLlenoG - liquido_g, 1);
  const gramos_shot = round(shotMl * densidad, 2);
  const shots = shotsPorBotella(ml, shotMl);
  if (tara_g < TARA_MIN_G) {
    errores.push(`Con ${pesoLlenoG} g la botella pesa casi lo mismo que su líquido (${liquido_g} g): no está llena o el peso está mal escrito. No se puede dar de alta.`);
  } else if (taraRef > 0) {
    const tol = tolerancia * liquido_g;
    if (Math.abs(tara_g - taraRef) > tol) {
      errores.push(`El vidrio de esta botella saldría de ${tara_g} g y las otras del mismo producto pesan ${taraRef} g (se acepta ±${round(tol, 0)} g). `
        + (tara_g < taraRef ? 'Le falta líquido: puede estar abierta o incompleta. No se acepta.' : 'Revisa el peso o el producto elegido.'));
    }
  }
  return { ok: !errores.length, errores, liquido_g, tara_g, gramos_shot, shots };
}

/** Líquido de partida para el siguiente pesaje: el real del último pesaje, o el líquido lleno si no hay. */
export function baseDe(botella, pesajes) {
  const mios = (pesajes || []).filter((p) => p.botella_id === botella.id);
  if (!mios.length) return Number(botella.liquido_g);
  const ult = mios.reduce((a, b) => (b.id > a.id ? b : a));
  return Number(ult.real_g);
}

/**
 * Pesaje de una botella abierta. Regresa { ok, errores[], base_g, teorico_g, real_g, diferencia_g, tolerancia_g, resultado,
 *   shots_teoricos, shots_reales, shots_diferencia }.
 * d = { botella: { liquido_g, tara_g, gramos_shot }, baseG, pesoBrutoG, shotsVendidos, tolerancia }
 */
export function calcPesaje({ botella, baseG, pesoBrutoG, shotsVendidos, tolerancia = TOLERANCIA }) {
  const errores = [];
  if (!(pesoBrutoG > 0)) errores.push('Escribe lo que marca la báscula, en gramos.');
  if (shotsVendidos === null || shotsVendidos === undefined || !(shotsVendidos >= 0)) errores.push('Escribe los shots vendidos según Wansoft (0 si no hubo).');
  if (errores.length) return { ok: false, errores };
  const tara = Number(botella.tara_g), gs = Number(botella.gramos_shot), lleno = Number(botella.liquido_g);
  const base = baseG ?? lleno;
  const real_g = round(pesoBrutoG - tara, 1);
  if (real_g < -tolerancia * lleno) {
    return { ok: false, errores: [`La báscula marca menos (${pesoBrutoG} g) que el vidrio solo (${tara} g). Revisa que sea la botella correcta.`] };
  }
  const teorico_g = round(Math.max(0, base - shotsVendidos * gs), 1);
  const diferencia_g = round(real_g - teorico_g, 1);
  const tolerancia_g = round(tolerancia * lleno, 1);
  const resultado = Math.abs(diferencia_g) <= tolerancia_g ? 'Cuadra' : diferencia_g < 0 ? 'Merma' : 'Sobrante';
  if (base - shotsVendidos * gs < -tolerancia_g) errores.push(`Wansoft registra más shots (${shotsVendidos}) de los que cabían en la botella. Revisa el corte.`);
  return {
    ok: !errores.length, errores, base_g: round(base, 1), teorico_g, real_g: Math.max(0, real_g), diferencia_g, tolerancia_g, resultado,
    shots_teoricos: round(teorico_g / gs, 1), shots_reales: round(Math.max(0, real_g) / gs, 1), shots_diferencia: round(diferencia_g / gs, 1),
  };
}

/** Resumen por botella para la lista: último pesaje, líquido que queda y merma acumulada. */
export function resumenBotellas(botellas, pesajes) {
  const por = new Map();
  for (const p of pesajes || []) {
    if (!por.has(p.botella_id)) por.set(p.botella_id, []);
    por.get(p.botella_id).push(p);
  }
  return (botellas || []).map((b) => {
    const ps = (por.get(b.id) || []).sort((a, c) => a.id - c.id);
    const ult = ps[ps.length - 1] || null;
    const queda = ult ? Number(ult.real_g) : Number(b.liquido_g);
    const merma = ps.reduce((a, p) => a + Math.min(0, Number(p.diferencia_g)), 0);
    return {
      ...b, pesajes: ps.length, ultimo: ult, queda_g: queda,
      queda_pct: b.liquido_g > 0 ? queda / Number(b.liquido_g) : null,
      shots_quedan: b.gramos_shot > 0 ? round(queda / Number(b.gramos_shot), 1) : null,
      merma_g: round(merma, 1), merma_shots: b.gramos_shot > 0 ? round(merma / Number(b.gramos_shot), 1) : null,
      resultado: ult ? ult.resultado : null,
    };
  });
}

// ---------- Producto nuevo desde el alta (botellas que aún no están en el Catálogo) ----------
// Pedido del usuario (30/11/2026): pesar muchas botellas en el CEDIS de un cliente, incluidas las que no están en el
// Catálogo. Se da de alta un producto mínimo (nombre, categoría y ml) y, si se escaneó, se liga su código de barras para
// que la siguiente botella igual se reconozca sola. No toca existencias: un producto sin compras tiene existencia 0.

/** Presentaciones más comunes, para elegir con un toque en el celular. */
export const PRESENTACIONES_ML = [750, 1000, 700, 1750, 375, 200];
export const PREFIJO_SKU_PESO = 'PESO-';

/** Siguiente SKU libre para un producto dado de alta desde el control por peso: PESO-0001, PESO-0002… */
export function skuNuevo(productos, prefijo = PREFIJO_SKU_PESO) {
  const re = new RegExp('^' + prefijo.replace(/[-]/g, '\\-') + '(\\d+)$', 'i');
  const max = (productos || []).reduce((m, p) => { const x = re.exec(String(p.sku || '')); return x ? Math.max(m, Number(x[1])) : m; }, 0);
  return prefijo + String(max + 1).padStart(4, '0');
}

const GENERICAS = new Set('tequila mezcal ron vodka ginebra gin whisky whiskey brandy cognac licor vino cerveza de del la el los y con ml lt litro botella'.split(' '));
const palabrasDe = (t) => new Set(String(t || '').normalize('NFD').replace(/[\u0300-\u036f'’´`]/g, '').toLowerCase().replace(/\b\d+\s*(ml|lt?)\b/g, ' ').split(/[^a-z0-9]+/).filter((w) => w && !GENERICAS.has(w)));
/** Productos con nombre parecido ("Don Julio 70" y "Tequila Don Julio 70"): todas las palabras de uno están en el otro. Primero los de los mismos ml. */
export function parecidos({ sku, producto, ml }, productos, max = 5) {
  const a = palabrasDe(producto);
  if (![...a].some((w) => w.length > 2)) return [];
  const lejos = (p) => Math.abs((Number(p.presentacion_ml) || 0) - (Number(ml) || 0));
  return (productos || []).filter((p) => {
    if (p.sku === sku) return false;
    const b = palabrasDe(p.producto), [x, y] = a.size <= b.size ? [a, b] : [b, a];
    return x.size > 0 && [...x].every((w) => y.has(w));
  }).sort((p, q) => lejos(p) - lejos(q)).slice(0, max);
}

/** ¿Parece un código de barras de fábrica (EAN/UPC) y no un nombre? */
export const pareceCodigoBarras = (t) => /^\d{8,14}$/.test(String(t || '').replace(/[\s-]/g, ''));

/** Revisa el producto nuevo. Regresa la lista de errores (vacía si está bien). */
export function validarProductoNuevo({ producto, categoria, ml, densidad }, productos = []) {
  const errores = [];
  const nombre = String(producto || '').trim();
  if (nombre.length < 3) errores.push('Escribe el nombre del producto (marca y variedad), por ejemplo "Don Julio 70".');
  if (!categoria) errores.push('Elige la categoría.');
  if (!(ml > 0) || ml > 20000) errores.push('Escribe la presentación en ml (por ejemplo 750).');
  if (!(densidad > 0.5 && densidad < 2)) errores.push('La categoría no tiene densidad: escríbela (por ejemplo 0.95 para destilados).');
  const igual = (productos || []).find((p) => String(p.producto || '').trim().toLowerCase() === nombre.toLowerCase() && Number(p.presentacion_ml) === Number(ml));
  if (nombre && igual) errores.push(`Ya existe en el Catálogo como ${igual.producto} · ${igual.sku}. Elígelo en la lista de productos.`);
  return errores;
}
