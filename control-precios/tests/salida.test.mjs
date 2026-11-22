import test from 'node:test';
import assert from 'node:assert/strict';
import { planSalida, cargaSalida } from '../js/salida.js';

const filas = [{ sku: 'A', cant: 3, precio: 100 }, { sku: 'B', cant: 2, precio: 50 }, { sku: 'C', cant: 0, precio: 10 }];
const series = [{ id: 1, serie: 's1', sku: 'A' }, { id: 2, serie: 's2', sku: 'B' }, { id: 3, serie: 's3', sku: 'B' }];

test('híbrido: las que traen código se venden con ese código; las demás reciben uno nuevo', () => {
  const p = planSalida(filas, series, true);
  assert.deepEqual(p.renglones.map((r) => [r.sku, r.unidades, r.nuevas]), [['A', [1], 2], ['B', [2, 3], 0]]);
  assert.equal(p.conCodigo, 3);
  assert.equal(p.nuevas, 2);
});
test('sin etiquetar al vender no se crean códigos nuevos', () => {
  const p = planSalida(filas, series, false);
  assert.equal(p.nuevas, 0);
  assert.equal(p.conCodigo, 3);
});
test('si bajan la cantidad, sobran botellas escaneadas y no se mandan de más; sin duplicados', () => {
  const p = planSalida([{ sku: 'B', cant: 1, precio: 50 }], [...series, series[1]], true);
  assert.deepEqual(p.renglones[0].unidades, [2]);
  assert.equal(p.renglones[0].nuevas, 0);
});
test('cantidades con fracción: solo botellas completas reciben código', () => {
  const p = planSalida([{ sku: 'A', cant: 2.5, precio: 10 }], [], true);
  assert.equal(p.nuevas, 2);
  assert.equal(p.renglones[0].cantidad, 2.5);
});
test('lo que se manda a la base no lleva el conteo de nuevas', () => {
  const c = cargaSalida({ fecha: '2026-11-10', cliente: 'Bar', etiquetar: 1, renglones: planSalida(filas, series, true).renglones });
  assert.deepEqual(c, { fecha: '2026-11-10', cliente: 'Bar', etiquetar: true, renglones: [
    { sku: 'A', cantidad: 3, precio: 100, unidades: [1] }, { sku: 'B', cantidad: 2, precio: 50, unidades: [2, 3] }] });
});

test('con varias ubicaciones, la salida lleva la ubicación de donde sale', () => {
  const c = cargaSalida({ fecha: '2026-11-17', cliente: 'Bar', etiquetar: false, renglones: planSalida(filas, [], false).renglones, ubicacion_id: 2 });
  assert.equal(c.ubicacion_id, 2);
  assert.equal('ubicacion_id' in cargaSalida({ fecha: 'f', cliente: 'c', renglones: [], ubicacion_id: null }), false);
});

import { etiquetadasEnAlmacen } from '../js/salida.js';
test('aviso: botellas etiquetadas en almacén del producto, sin contar las que ya están en la salida', () => {
  const U = [
    { serie: 'x1', sku: 'A', estado: 'en_almacen' }, { serie: 'x2', sku: 'A', estado: 'en_almacen' },
    { serie: 'x3', sku: 'A', estado: 'vendida' }, { serie: 'x4', sku: 'B', estado: 'en_almacen' },
  ];
  assert.equal(etiquetadasEnAlmacen(U, 'A'), 2);
  assert.equal(etiquetadasEnAlmacen(U, 'A', [{ serie: 'x1' }]), 1);
  assert.equal(etiquetadasEnAlmacen(U, 'A', [{ serie: 'x1' }, { serie: 'x2' }]), 0);
  assert.equal(etiquetadasEnAlmacen(U, 'C'), 0);
  assert.equal(etiquetadasEnAlmacen(undefined, 'A'), 0);
});
test('con varias ubicaciones solo cuentan las etiquetadas que están en esa ubicación (sin ubicación = principal)', () => {
  const U = [
    { serie: 'x1', sku: 'A', estado: 'en_almacen', ubicacion_id: null }, { serie: 'x2', sku: 'A', estado: 'en_almacen', ubicacion_id: 1 },
    { serie: 'x3', sku: 'A', estado: 'en_almacen', ubicacion_id: 2 }, { serie: 'x4', sku: 'A', estado: 'en_transito', ubicacion_id: 1 },
  ];
  assert.equal(etiquetadasEnAlmacen(U, 'A', [], 1, 1), 2);
  assert.equal(etiquetadasEnAlmacen(U, 'A', [], 2, 1), 1);
  assert.equal(etiquetadasEnAlmacen(U, 'A'), 3);
});
