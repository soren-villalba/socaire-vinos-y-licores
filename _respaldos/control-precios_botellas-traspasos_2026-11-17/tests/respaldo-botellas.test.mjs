// Ida y vuelta del respaldo con botellas y bitácora, usando un XLSX simulado (las hojas son arreglos de renglones).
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
  config: { iva_tasa: 0.16, cod_cuenta: '0001', cod_sitio: '01' },
  productos: [{ sku: 'A', producto: 'Tequila' }], historial: [], compras: [], lista_precios: [], cotizaciones: [],
  ieps_tramos: [], categorias: [], palabras_categoria: [], codigos: [], ajustes: [],
  ventas: [{ id: 41, fecha: '2026-11-10', sku: 'A', cantidad: 2, precio_unit: 250, cliente_folio: 'Bar' }],
  unidades: [{ id: 4, serie: '0001010000000046', sku: 'A', estado: 'vendida', fecha_alta: '2026-11-11', impresa: true, venta_id: 41, cliente_folio: 'Bar', precio_venta: 250, fecha_venta: '2026-11-12', creado: '2026-11-11T01:05:40Z' }],
  unidad_movs: [{ id: 1, unidad_id: 4, serie: '0001010000000046', sku: 'A', tipo: 'alta', fecha: '2026-11-11', creado: '2026-11-11T01:05:40Z', hacia: '01' },
    { id: 2, unidad_id: 4, serie: '0001010000000046', sku: 'A', tipo: 'venta', fecha: '2026-11-12', creado: '2026-11-12T10:00:00Z', desde: '01', hacia: 'cliente', venta_id: 41, cliente: 'Bar', precio: 250 }],
};

test('el respaldo trae botellas, bitácora, número de venta y cuenta/sitio del código', () => {
  const wb = armarRespaldo(XLSX, db);
  assert.ok(wb.SheetNames.includes('botellas') && wb.SheetNames.includes('bitacora_botellas'));
  // el código va como texto (16 dígitos no caben exactos como número en Excel)
  assert.equal(typeof wb.Sheets.botellas.aoa[1][1], 'string');
  const { datos } = leerRespaldo(XLSX, wb);
  assert.equal(datos.ventas[0].id, 41);
  assert.deepEqual(datos.botellas.map((b) => [b.serie, b.estado, b.venta_id, b.impresa, b.fecha_venta]), [['0001010000000046', 'vendida', 41, true, '2026-11-12']]);
  assert.deepEqual(datos.bitacora_botellas.map((m) => [m.serie, m.tipo, m.hacia]), [['0001010000000046', 'alta', '01'], ['0001010000000046', 'venta', 'cliente']]);
  assert.equal(datos.config.cod_cuenta, '0001');
  assert.equal(datos.config.cod_sitio, '01');
});
test('un respaldo viejo sin hojas de botellas no manda botellas (la base no se toca)', () => {
  const wb = armarRespaldo(XLSX, db);
  for (const h of ['botellas', 'bitacora_botellas', 'codigos', 'ajustes']) delete wb.Sheets[h];
  const { datos } = leerRespaldo(XLSX, wb);
  for (const h of ['botellas', 'bitacora_botellas', 'codigos', 'ajustes']) assert.ok(!(h in datos), h);
});
