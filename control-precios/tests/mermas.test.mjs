// Reporte de mermas por periodo, con datos inventados. Uso: node control-precios/tests/mermas.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { reporteMermas, periodoAnterior } from '../js/mermas.js';

// densidad 1 y shot de 40 g: 40 g = 40 ml = 1 shot
const bot = (id, sku, barra, extra = {}) => ({ id, sku, producto: sku, categoria: 'Ron', barra, presentacion_ml: 800, densidad: 1, liquido_g: 800, gramos_shot: 40, estado: 'En barra', fecha_alta: '2026-12-01', fecha_fin: null, ...extra });
const pes = (id, botella_id, fecha, base_g, vendidos, real_g, tol = 40) => { const teorico_g = base_g - vendidos * 40, diferencia_g = real_g - teorico_g;
  return { id, botella_id, fecha, base_g, shots_vendidos: vendidos, teorico_g, real_g, diferencia_g, resultado: Math.abs(diferencia_g) <= tol ? 'Cuadra' : diferencia_g < 0 ? 'Merma' : 'Sobrante' }; };
const botellas = [bot(1, 'A', 1), bot(2, 'A', 2), bot(3, 'B', 1), bot(4, 'C', 2), bot(5, 'B', 1, { estado: 'Terminada', fecha_fin: '2026-12-20' }), bot(6, 'B', 1, { estado: 'Terminada', fecha_fin: '2026-12-20' })];
const pesajes = [pes(1, 1, '2026-12-05', 800, 5, 520), pes(2, 1, '2026-12-15', 520, 5, 300), pes(3, 2, '2026-12-15', 800, 10, 280), pes(4, 3, '2026-12-16', 800, 5, 680),
  pes(5, 5, '2026-12-18', 800, 10, 400), pes(6, 6, '2026-12-20', 800, 20, 0), pes(7, 99, '2026-12-15', 800, 1, 0)];
const r = reporteMermas({ botellas, pesajes, desde: '2026-12-10', hasta: '2026-12-31', costos: new Map([['A', 200]]) });

test('suma solo los pesajes del periodo y de estas botellas', () => {
  const a = r.productos[0];
  assert.equal(a.sku, 'A'); assert.equal(a.pesajes, 2);
  assert.equal(a.merma, 3.5); assert.equal(a.mermaMl, 140); // 20 g dentro de tolerancia + 120 g fuera
  assert.equal(a.fueraTol, 1); assert.equal(a.pct, 140 / 740); // salieron 220 + 520
  assert.equal(r.total.pesajes, 5);
});
test('el sobrante va aparte y no compensa la merma', () => {
  const b = r.productos.find((x) => x.sku === 'B');
  assert.equal(b.merma, 0); assert.equal(b.sobrante, 2); assert.equal(b.fueraTol, 1); assert.equal(r.total.merma, 3.5);
});
test('costo: ml perdidos × costo por ml; sin precio queda en null y sin permiso no hay costo', () => {
  assert.equal(r.productos[0].costo, 35); assert.equal(r.total.costo, 35);
  assert.equal(r.productos.find((x) => x.sku === 'B').costo, null);
  const s = reporteMermas({ botellas, pesajes, desde: '2026-12-10', hasta: '2026-12-31' });
  assert.equal(s.total.costo, null); assert.equal(s.total.sinPrecio, 0); assert.ok(s.productos.every((x) => x.costo === null));
});
test('por barra', () => { assert.deepEqual(r.barras.map((x) => [x.barra, x.merma]).sort(), [[1, 0.5], [2, 3]]); });
test('avisa lo que no se pesó y lo que se terminó con líquido', () => {
  assert.deepEqual(r.sinPesar.map((x) => x.id), [4]);
  assert.deepEqual(r.sinCierre.map((x) => [x.id, x.quedaban]), [[5, 10]]);
});
test('una botella que aún no existía en el periodo no cuenta como sin pesar', () => {
  const v = reporteMermas({ botellas, pesajes, desde: '2026-11-01', hasta: '2026-11-30' });
  assert.equal(v.sinPesar.length, 0); assert.equal(v.total.pct, null); assert.deepEqual(v.productos, []);
});
test('periodo anterior de la misma duración', () => {
  assert.deepEqual(periodoAnterior('2026-12-10', '2026-12-16'), { desde: '2026-12-03', hasta: '2026-12-09' });
  assert.deepEqual(periodoAnterior('2026-12-10', '2026-12-10'), { desde: '2026-12-09', hasta: '2026-12-09' });
});
