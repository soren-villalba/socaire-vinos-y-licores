// Ida y vuelta del respaldo con ubicaciones y traspasos (XLSX simulado: las hojas son arreglos de renglones).
import test from 'node:test';
import assert from 'node:assert/strict';
import { armarRespaldo, leerRespaldo } from '../js/respaldo.js';

const XLSX = {
  utils: {
    book_new: () => ({ SheetNames: [], Sheets: {} }),
    aoa_to_sheet: (aoa) => ({ aoa: JSON.parse(JSON.stringify(aoa)) }),
    book_append_sheet: (wb, ws, n) => { wb.SheetNames.push(n); wb.Sheets[n] = ws; },
    sheet_to_json: (ws) => (ws.aoa || []),
  },
  SSF: { parse_date_code: () => null },
};
const db = {
  config: { iva_tasa: 0.16 },
  productos: [{ sku: 'A', producto: 'Tequila' }], historial: [], lista_precios: [], cotizaciones: [], ieps_tramos: [], categorias: [], palabras_categoria: [], codigos: [],
  ubicaciones: [{ id: 1, nombre: 'Almacén principal', principal: true, activa: true, orden: 1 }, { id: 7, nombre: 'Sucursal Norte', principal: false, activa: true, orden: 2 }],
  compras: [{ fecha: '2026-11-10', sku: 'A', cantidad: 10, precio_lista: 100, estatus: 'Recibido', ubicacion_id: null }, { fecha: '2026-11-11', sku: 'A', cantidad: 5, precio_lista: 100, estatus: 'Recibido', ubicacion_id: 7 }],
  ventas: [{ id: 41, fecha: '2026-11-12', sku: 'A', cantidad: 1, precio_unit: 250, cliente_folio: 'Bar', ubicacion_id: 7 }],
  ajustes: [{ fecha: '2026-11-13', sku: 'A', cantidad: -2, tipo: 'correccion', motivo: 'Faltante en traspaso TRP-0001', lote: 'TRP-0001', ubicacion_id: 7 }],
  traspasos: [{ id: 3, folio: 'TRP-0001', fecha: '2026-11-12', origen_id: 1, destino_id: 7, estatus: 'Recibido', nota: 'prueba', fecha_recibido: '2026-11-13', nota_recibo: null,
    items: [{ id: 9, traspaso_id: 3, sku: 'A', cantidad: 6, cantidad_recibida: 4, costo_unit: 100, precio_unit: 150 }] }],
};

test('las ubicaciones viajan por nombre, no por número', () => {
  const { datos } = leerRespaldo(XLSX, armarRespaldo(XLSX, db));
  assert.deepEqual(datos.ubicaciones.map((u) => u.nombre), ['Almacén principal', 'Sucursal Norte']);
  assert.deepEqual(datos.compras.map((c) => c.ubicacion), [null, 'Sucursal Norte']);
  assert.equal(datos.ventas[0].ubicacion, 'Sucursal Norte');
  assert.equal(datos.ajustes[0].ubicacion, 'Sucursal Norte');
});
test('el traspaso vuelve con sus renglones, origen y destino por nombre', () => {
  const { datos } = leerRespaldo(XLSX, armarRespaldo(XLSX, db));
  assert.equal(datos.traspasos.length, 1);
  const t = datos.traspasos[0];
  assert.deepEqual([t.folio, t.origen, t.destino, t.estatus, t.fecha_recibido], ['TRP-0001', 'Almacén principal', 'Sucursal Norte', 'Recibido', '2026-11-13']);
  assert.deepEqual(t.items.map((i) => [i.sku, i.cantidad, i.cantidad_recibida, i.costo_unit, i.precio_unit]), [['A', 6, 4, 100, 150]]);
  assert.ok(!('traspaso_items' in datos));
});
test('las botellas con código viajan con su ubicación y con los vínculos de su traspaso', () => {
  const dbb = { ...db, unidades: [{ id: 50, serie: '0001010000000053', sku: 'A', estado: 'extraviada', ubicacion_id: 7 }, { id: 51, serie: '0001010000000060', sku: 'A', estado: 'en_almacen', ubicacion_id: 7 }],
    traspasos: [{ ...db.traspasos[0], unidades: [{ id: 1, traspaso_id: 3, item_id: 9, unidad_id: 50, recibida: false }, { id: 2, traspaso_id: 3, item_id: 9, unidad_id: 51, recibida: true }] }] };
  const { datos } = leerRespaldo(XLSX, armarRespaldo(XLSX, dbb));
  assert.deepEqual(datos.botellas.map((b) => [b.serie, b.estado, b.ubicacion]), [['0001010000000053', 'extraviada', 'Sucursal Norte'], ['0001010000000060', 'en_almacen', 'Sucursal Norte']]);
  assert.deepEqual(datos.traspaso_unidades.map((v) => [v.folio, v.serie, v.sku, v.recibida]), [['TRP-0001', '0001010000000053', 'A', false], ['TRP-0001', '0001010000000060', 'A', true]]);
});
test('un respaldo viejo (sin hojas de ubicaciones y traspasos) no los manda: la base conserva los suyos', () => {
  const wb = armarRespaldo(XLSX, db);
  for (const h of ['ubicaciones', 'traspasos', 'traspaso_items', 'traspaso_unidades']) delete wb.Sheets[h];
  const { datos } = leerRespaldo(XLSX, wb);
  for (const h of ['ubicaciones', 'traspasos', 'traspaso_items', 'traspaso_unidades']) assert.ok(!(h in datos), h);
});
test('una base sin ubicaciones (antes de la actualización) se respalda igual', () => {
  const { datos } = leerRespaldo(XLSX, armarRespaldo(XLSX, { ...db, ubicaciones: undefined, traspasos: undefined, compras: [{ fecha: '2026-11-10', sku: 'A', cantidad: 1, precio_lista: 1, estatus: 'Recibido' }] }));
  assert.deepEqual(datos.compras.map((c) => c.ubicacion), [null]);
  assert.deepEqual(datos.traspasos, []);
});
