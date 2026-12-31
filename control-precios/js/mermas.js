// Reporte de mermas del control por peso, por periodo. Funciones puras: se prueban en tests/mermas.test.mjs.
//  * Suma los pesajes con fecha dentro del periodo. Un pesaje compara desde el anterior, así que su merma cuenta el día en que se pesó.
//  * Merma = todo lo que faltó, también lo que quedó dentro de la tolerancia (igual que Botellas en barra y que Cocina).
//    `fueraTol` cuenta los pesajes que pasaron la tolerancia, por falta o por sobra. El sobrante va aparte: no se resta.
//  * pct = merma ÷ lo que salió de la botella (pesaje anterior − pesaje nuevo).
import { addDays, diffDays, round } from './calc.js';

const N = (v) => Number(v) || 0;
const vacia = () => ({ pesajes: 0, fueraTol: 0, vendidos: 0, merma: 0, mermaMl: 0, sobrante: 0, salioMl: 0 });

/** Un pesaje en shots y ml de su botella. */
export function renglon(p, b) {
  const dif = N(p.diferencia_g), gs = N(b.gramos_shot), d = N(b.densidad), falta = Math.max(0, -dif);
  return { ...p, botella: b, difShots: gs ? round(dif / gs, 1) : 0, vendidos: N(p.shots_vendidos), merma: gs ? falta / gs : 0, mermaMl: d ? falta / d : 0,
    sobrante: gs ? Math.max(0, dif) / gs : 0, salioMl: d ? Math.max(0, N(p.base_g) - N(p.real_g)) / d : 0, fueraTol: p.resultado === 'Cuadra' ? 0 : 1 };
}
function sumar(t, r) {
  t.pesajes += 1;
  for (const k of ['fueraTol', 'vendidos', 'merma', 'mermaMl', 'sobrante', 'salioMl']) t[k] += r[k];
  return t;
}
const cerrar = (t) => ({ ...t, merma: round(t.merma, 1), sobrante: round(t.sobrante, 1), vendidos: round(t.vendidos, 1), mermaMl: round(t.mermaMl, 0), pct: t.salioMl > 0 ? Math.min(1, t.mermaMl / t.salioMl) : null });

/**
 * botellas: [{ ...cp_botellas_peso, barra }]; costos (solo Control de precios): Map(sku → costo de una botella) o null.
 * Regresa { total, productos, barras, sinPesar, sinCierre }. costo null = no se puede calcular (sin permiso o sin precio).
 */
export function reporteMermas({ botellas, pesajes, desde, hasta, costos = null }) {
  const porId = new Map(botellas.map((b) => [b.id, b])), total = vacia(), prod = new Map(), barras = new Map(), pesadas = new Set(), ultimo = new Map();
  for (const p of pesajes) {
    const b = porId.get(p.botella_id);
    if (!b) continue;
    const u = ultimo.get(b.id);
    if (!u || p.id > u.id) ultimo.set(b.id, p);
    if (p.fecha < desde || p.fecha > hasta) continue;
    const r = renglon(p, b);
    pesadas.add(b.id); sumar(total, r);
    if (!prod.has(b.sku)) prod.set(b.sku, { ...vacia(), sku: b.sku, producto: b.producto || b.sku, categoria: b.categoria, costo: 0, filas: [] });
    const x = sumar(prod.get(b.sku), r);
    x.filas.push(r);
    const c = costos && costos.get(b.sku);
    if (!(c > 0 && b.presentacion_ml > 0)) x.costo = null; else if (x.costo !== null) x.costo += r.mermaMl / b.presentacion_ml * c;
    if (!barras.has(b.barra)) barras.set(b.barra, { ...vacia(), barra: b.barra });
    sumar(barras.get(b.barra), r);
  }
  const productos = [...prod.values()].map((x) => ({ ...cerrar(x), costo: x.costo === null ? null : round(x.costo, 2), filas: x.filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id) }))
    .sort((a, b) => b.mermaMl - a.mermaMl || a.producto.localeCompare(b.producto, 'es'));
  // Lo que el reporte no puede ver: botellas que estuvieron en barra sin pesarse, y las terminadas con líquido que nadie comparó.
  const sinPesar = botellas.filter((b) => !pesadas.has(b.id) && b.fecha_alta <= hasta && (b.estado === 'En barra' || (b.fecha_fin && b.fecha_fin > hasta)));
  const sinCierre = botellas.filter((b) => b.estado === 'Terminada' && b.fecha_fin >= desde && b.fecha_fin <= hasta)
    .map((b) => ({ ...b, quedaban: b.gramos_shot > 0 ? round((ultimo.has(b.id) ? N(ultimo.get(b.id).real_g) : N(b.liquido_g)) / b.gramos_shot, 1) : 0 })).filter((b) => b.quedaban >= 1);
  const conPrecio = productos.filter((x) => x.costo !== null);
  return { total: { ...cerrar(total), costo: conPrecio.length ? round(conPrecio.reduce((a, x) => a + x.costo, 0), 2) : null, sinPrecio: costos ? productos.filter((x) => x.costo === null && x.mermaMl > 0).length : 0 },
    productos, barras: [...barras.values()].map(cerrar), sinPesar, sinCierre };
}

/** El periodo de la misma duración que termina un día antes. */
export function periodoAnterior(desde, hasta) {
  const fin = addDays(desde, -1);
  return { desde: addDays(fin, -diffDays(desde, hasta)), hasta: fin };
}
