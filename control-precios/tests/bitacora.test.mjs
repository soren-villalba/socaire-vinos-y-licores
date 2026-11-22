import test from 'node:test';
import assert from 'node:assert/strict';
import { movimientosConteo, historialDe, detalleMov, TIPOS_MOV } from '../js/bitacora.js';

const U = [
  { id: 1, serie: '0001010000000015', sku: 'A', estado: 'en_almacen' },
  { id: 2, serie: '0001010000000022', sku: 'A', estado: 'en_almacen' },
  { id: 3, serie: '0001010000000039', sku: 'B', estado: 'vendida' },
];

test('conteo: vistas, avisos de vendidas y no encontradas, sin repetir', () => {
  const m = movimientosConteo({ unidades: U, series: ['0001010000000015', '0001010000000015'], raras: [U[2]], faltantes: [U[1]], documento: 'CONTEO X', fecha: '2026-11-10', sitio: '01' });
  assert.deepEqual(m.map((x) => [x.unidad_id, x.tipo]), [[1, 'conteo'], [3, 'conteo'], [2, 'no_encontrada']]);
  assert.match(m[1].nota, /vendida/);
  assert.ok(m.every((x) => x.documento === 'CONTEO X' && x.fecha === '2026-11-10' && x.desde === '01'));
});
test('conteo: una botella vista no se marca como no encontrada; series desconocidas se ignoran', () => {
  const m = movimientosConteo({ unidades: U, series: ['0001010000000015', '9999'], faltantes: [U[0]], documento: 'C', fecha: 'f' });
  assert.deepEqual(m.map((x) => [x.unidad_id, x.tipo]), [[1, 'conteo']]);
  assert.deepEqual(movimientosConteo({ unidades: U }), []);
});
test('historial ordenado por momento y solo de esa botella', () => {
  const movs = [
    { id: 5, unidad_id: 1, tipo: 'venta', creado: '2026-11-10T18:00:00Z' },
    { id: 2, unidad_id: 2, tipo: 'alta', creado: '2026-11-09T10:00:00Z' },
    { id: 1, unidad_id: 1, tipo: 'alta', creado: '2026-11-09T10:00:00Z' },
    { id: 3, unidad_id: 1, tipo: 'impresion', creado: '2026-11-09T10:00:00Z' },
  ];
  assert.deepEqual(historialDe(movs, 1).map((m) => m.id), [1, 3, 5]);
  assert.deepEqual(historialDe(null, 1), []);
});
test('detalle del movimiento y nombres de todos los tipos de la base', () => {
  assert.equal(detalleMov({ cliente: 'Bar X', precio: 500, documento: 'Venta 7', desde: '01', hacia: 'cliente' }), 'Cliente: Bar X · Precio: $500.00 · Venta 7 · Sitio 01 → cliente');
  assert.equal(detalleMov({}), '');
  assert.equal(detalleMov({ documento: 'PED-1', hacia: '01' }), 'PED-1 · Entró a sitio 01');
  assert.equal(detalleMov({ desde: '01' }), 'En sitio 01');
  // Los mismos tipos que permite la restricción de cp_unidad_movs
  const sql = ['alta', 'impresion', 'venta', 'venta_deshecha', 'merma', 'muestra', 'conteo', 'no_encontrada', 'traspaso_enviado', 'traspaso_recibido', 'traspaso_faltante', 'traspaso_cancelado', 'baja_deshecha', 'apertura', 'lectura_peso', 'correccion'];
  assert.deepEqual(Object.keys(TIPOS_MOV).sort(), sql.sort());
});
test('traspasos: los lugares pueden ser el nombre de una ubicación', () => {
  assert.equal(detalleMov({ documento: 'TRP-0001', desde: 'Almacén principal', hacia: 'Sucursal Norte' }), 'TRP-0001 · Almacén principal → Sucursal Norte');
  assert.equal(detalleMov({ desde: 'Sucursal Norte', hacia: 'cliente' }), 'Sucursal Norte → cliente');
  assert.equal(detalleMov({ hacia: 'Sucursal Norte', nota: 'Estaba como extraviada' }), 'Entró a Sucursal Norte · Estaba como extraviada');
});
test('conteo por sucursal: la nota dice en qué ubicación figuraba la botella escaneada', () => {
  const u = { id: 9, serie: '0001010000000077', sku: 'A', estado: 'en_almacen', ubicacion_id: 2 };
  const m = movimientosConteo({ unidades: [u], raras: [u], documento: 'C', fecha: 'f', nombreUb: () => 'Sucursal Norte' });
  assert.match(m[0].nota, /figuraba como en almacén en Sucursal Norte/);
  const t = { id: 8, serie: '0001010000000084', sku: 'A', estado: 'en_transito' };
  assert.match(movimientosConteo({ unidades: [t], raras: [t], documento: 'C', fecha: 'f' })[0].nota, /en transito/);
});
