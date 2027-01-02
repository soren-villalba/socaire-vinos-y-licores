import test from 'node:test';
import assert from 'node:assert/strict';
import { existenciasPorUbicacion, existenciaEn, valorTraspaso, cargaTraspaso, faltaEnOrigen, resumenTraspasos, hayVariasUbicaciones, unirItems, ubDeBotella, unirUnidades, cuentaRecepcion, clientesEnBarra, clienteDeUbicacion, deCliente, porCliente } from '../js/ubicaciones.js';
import { calcExistencias } from '../js/calc.js';

const ubicaciones = [{ id: 1, nombre: 'Almacén principal', principal: true, activa: true }, { id: 2, nombre: 'Norte', principal: false, activa: true }, { id: 3, nombre: 'Sur', principal: false, activa: true }];
const productos = [{ sku: 'A' }, { sku: 'B' }];
const base = () => ({
  ubicaciones, productos,
  compras: [{ sku: 'A', cantidad: 20, estatus: 'Recibido' }, { sku: 'A', cantidad: 50, estatus: 'Por surtir' }, { sku: 'B', cantidad: 10, estatus: 'Recibido', ubicacion_id: 2 }],
  ventas: [{ sku: 'A', cantidad: 2 }, { sku: 'B', cantidad: 1, ubicacion_id: 2 }],
  ajustes: [], traspasos: [],
});
const total = (db, sku) => calcExistencias(db.productos, db.compras, db.ventas, db.ajustes).get(sku).existencia;
const enEmpresa = (db, por, sku) => {
  let s = por.transito.get(sku) || 0;
  for (const v of por.porSku.get(sku)?.values() || []) s += v;
  return s;
};

test('sin ubicación = ubicación principal; "Por surtir" no cuenta', () => {
  const por = existenciasPorUbicacion(base());
  assert.equal(existenciaEn(por, 'A', 1), 18);
  assert.equal(existenciaEn(por, 'A', 2), 0);
  assert.equal(existenciaEn(por, 'B', 2), 9);
  assert.equal(existenciaEn(por, 'B', 1), 0);
});
test('traspaso en tránsito: sale del origen, no está en el destino, sí en la empresa', () => {
  const db = base();
  db.traspasos = [{ id: 1, estatus: 'En tránsito', origen_id: 1, destino_id: 2, items: [{ sku: 'A', cantidad: 5 }] }];
  const por = existenciasPorUbicacion(db);
  assert.equal(existenciaEn(por, 'A', 1), 13);
  assert.equal(existenciaEn(por, 'A', 2), 0);
  assert.equal(por.transito.get('A'), 5);
  assert.equal(enEmpresa(db, por, 'A'), total(db, 'A'));
});
test('traspaso recibido completo: entra al destino y el total de la empresa no cambia', () => {
  const db = base();
  db.traspasos = [{ id: 1, estatus: 'Recibido', origen_id: 1, destino_id: 2, items: [{ sku: 'A', cantidad: 5, cantidad_recibida: 5 }] }];
  const por = existenciasPorUbicacion(db);
  assert.equal(existenciaEn(por, 'A', 1), 13);
  assert.equal(existenciaEn(por, 'A', 2), 5);
  assert.equal(enEmpresa(db, por, 'A'), total(db, 'A'));
});
test('traspaso con faltante: el destino queda con lo que llegó y la empresa pierde lo faltante', () => {
  const db = base();
  db.traspasos = [{ id: 1, estatus: 'Recibido', origen_id: 1, destino_id: 2, items: [{ sku: 'A', cantidad: 5, cantidad_recibida: 3 }] }];
  // la base anota el faltante como un ajuste en el destino
  db.ajustes = [{ sku: 'A', cantidad: -2, ubicacion_id: 2, tipo: 'correccion' }];
  const por = existenciasPorUbicacion(db);
  assert.equal(existenciaEn(por, 'A', 1), 13);
  assert.equal(existenciaEn(por, 'A', 2), 3);
  assert.equal(enEmpresa(db, por, 'A'), total(db, 'A'));
  assert.equal(total(db, 'A'), 16);
});
test('traspaso cancelado no mueve nada', () => {
  const db = base();
  db.traspasos = [{ id: 1, estatus: 'Cancelado', origen_id: 1, destino_id: 2, items: [{ sku: 'A', cantidad: 5 }] }];
  const por = existenciasPorUbicacion(db);
  assert.equal(existenciaEn(por, 'A', 1), 18);
  assert.equal(por.transito.get('A') || 0, 0);
});
test('ventas y ajustes en una sucursal bajan solo esa sucursal; traspaso en cadena A→B→C', () => {
  const db = base();
  db.traspasos = [
    { id: 1, estatus: 'Recibido', origen_id: 1, destino_id: 2, items: [{ sku: 'A', cantidad: 10, cantidad_recibida: 10 }] },
    { id: 2, estatus: 'Recibido', origen_id: 2, destino_id: 3, items: [{ sku: 'A', cantidad: 4, cantidad_recibida: 4 }] },
  ];
  db.ventas.push({ sku: 'A', cantidad: 3, ubicacion_id: 3 });
  db.ajustes.push({ sku: 'A', cantidad: -1, ubicacion_id: 2, tipo: 'merma' });
  const por = existenciasPorUbicacion(db);
  assert.deepEqual([existenciaEn(por, 'A', 1), existenciaEn(por, 'A', 2), existenciaEn(por, 'A', 3)], [8, 5, 1]);
  assert.equal(enEmpresa(db, por, 'A'), total(db, 'A'));
});
test('valor del traspaso: costo, precio y faltante', () => {
  const v = valorTraspaso([{ cantidad: 5, cantidad_recibida: 3, costo_unit: 100, precio_unit: 150 }, { cantidad: 2, cantidad_recibida: 2, costo_unit: 50, precio_unit: null }]);
  assert.deepEqual(v, { botellas: 7, recibidas: 5, costo: 600, precio: 750, costoFaltante: 200, botellasFaltantes: 2, renglonesSinCosto: 0 });
  assert.equal(valorTraspaso([{ cantidad: 1, costo_unit: null }]).renglonesSinCosto, 1);
});
test('carga del traspaso: une renglones repetidos y quita los vacíos', () => {
  const c = cargaTraspaso({ fecha: '2026-11-17', origen_id: 1, destino_id: 2, nota: '', recibir_ya: 1, filas: [{ sku: 'A', cantidad: 2, costo_unit: 10 }, { sku: 'A', cantidad: 3, costo_unit: 10 }, { sku: 'B', cantidad: 0 }, { sku: null, cantidad: 4 }] });
  assert.deepEqual(c.items, [{ sku: 'A', cantidad: 5, costo_unit: 10, precio_unit: null }]);
  assert.equal(c.recibir_ya, true);
  assert.equal(c.nota, null);
});
test('aviso de faltante en el origen', () => {
  const por = existenciasPorUbicacion(base());
  assert.deepEqual(faltaEnOrigen([{ sku: 'A', cantidad: 20 }, { sku: 'B', cantidad: 1 }], por, 1), [{ sku: 'A', pide: 20, hay: 18 }, { sku: 'B', pide: 1, hay: 0 }]);
  assert.deepEqual(faltaEnOrigen([{ sku: 'A', cantidad: 18 }], por, 1), []);
});
test('la carga del traspaso lleva las botellas con código de cada producto (sin repetir y hasta la cantidad)', () => {
  const series = [{ id: 10, serie: 's10', sku: 'A' }, { id: 11, serie: 's11', sku: 'A' }, { id: 10, serie: 's10', sku: 'A' }, { id: 12, serie: 's12', sku: 'B' }];
  const c = cargaTraspaso({ fecha: 'f', origen_id: 1, destino_id: 2, filas: [{ sku: 'A', cantidad: 1 }, { sku: 'A', cantidad: 1 }, { sku: 'B', cantidad: 3 }, { sku: 'C', cantidad: 2 }], series });
  assert.deepEqual(c.items.map((i) => [i.sku, i.cantidad, i.unidades]), [['A', 2, [10, 11]], ['B', 3, [12]], ['C', 2, undefined]]);
  const corta = cargaTraspaso({ fecha: 'f', origen_id: 1, destino_id: 2, filas: [{ sku: 'A', cantidad: 1 }], series });
  assert.deepEqual(corta.items[0].unidades, [10]);
});
test('ubicación de una botella y unión de vínculos con el traspaso', () => {
  assert.equal(ubDeBotella({ ubicacion_id: null }, 1), 1);
  assert.equal(ubDeBotella({ ubicacion_id: 3 }, 1), 3);
  const ts = unirUnidades([{ id: 1 }, { id: 2 }], [{ id: 8, traspaso_id: 2, unidad_id: 5 }, { id: 7, traspaso_id: 2, unidad_id: 4 }]);
  assert.deepEqual(ts.map((t) => t.unidades.map((v) => v.unidad_id)), [[], [4, 5]]);
});
test('recepción con botellas: lo escaneado más lo que llegó sin código; las no escaneadas quedan extraviadas', () => {
  const items = [{ id: 1, cantidad: 5 }, { id: 2, cantidad: 2 }];
  const vinc = [{ item_id: 1, unidad_id: 10 }, { item_id: 1, unidad_id: 11 }, { item_id: 1, unidad_id: 12 }];
  const r = cuentaRecepcion(items, vinc, new Set([10, 11]), {});
  assert.deepEqual(r.renglones.map((x) => [x.conCodigo, x.escaneadas, x.sinCodigo, x.recibidas, x.faltan]), [[3, 2, 2, 4, 1], [0, 0, 2, 2, 0]]);
  assert.equal(r.extraviadas, 1);
  assert.equal(r.faltan, 1);
  const peor = cuentaRecepcion(items, vinc, new Set(), { 1: 1, 2: 2 });
  assert.deepEqual([peor.faltan, peor.extraviadas], [4, 3]); // 5 enviadas, solo 1 sin código llegó
});
test('resumen, una sola ubicación y unión de renglones', () => {
  assert.deepEqual(resumenTraspasos([{ estatus: 'Recibido' }, { estatus: 'En tránsito' }, { estatus: 'En tránsito' }]), { 'En tránsito': 2, Recibido: 1, Cancelado: 0 });
  assert.equal(hayVariasUbicaciones([ubicaciones[0]]), false);
  assert.equal(hayVariasUbicaciones(ubicaciones), true);
  assert.equal(hayVariasUbicaciones([ubicaciones[0], { ...ubicaciones[1], activa: false }]), false);
  const ts = unirItems([{ id: 1 }, { id: 2 }], [{ id: 5, traspaso_id: 2 }, { id: 4, traspaso_id: 2 }, { id: 6, traspaso_id: 1 }]);
  assert.deepEqual(ts.map((t) => t.items.map((i) => i.id)), [[6], [4, 5]]);
});
test('clientes: cada quien con sus items, y sin la migración todo queda como antes', () => {
  const clientes = [{ id: 1, nombre: 'Alfa' }, { id: 2, nombre: 'Beta' }, { id: 3, nombre: 'Solo cocina' }];
  const ubs = [{ id: 1, principal: true, cliente_id: 1 }, { id: 2, cliente_id: 2 }, { id: 3, cliente_id: 2 }];
  const items = [{ clave: '10', cliente_id: 1 }, { clave: '10', cliente_id: 2 }];
  assert.deepEqual(clientesEnBarra({ clientes, ubicaciones: ubs }).map((c) => c.id), [1, 2]);
  assert.equal(clienteDeUbicacion({ ubicaciones: ubs }, 3), 2);
  assert.equal(clienteDeUbicacion({ ubicaciones: ubs }, null), 1); // sin ubicación = la principal
  assert.deepEqual(deCliente(items, 2), [items[1]]);
  // gente de sucursal: la base ya mandó solo lo de su cliente, sin cliente_id en cada item
  assert.equal(clienteDeUbicacion({ cliente_id: 2, ubicaciones: [{ id: 3 }] }, 3), 2);
  assert.equal(deCliente([{ clave: '10' }], 2).length, 1);
  // sin la migración
  assert.equal(clienteDeUbicacion({ ubicaciones }, 2), null);
  assert.equal(deCliente([{ clave: '10' }], null).length, 1);
  assert.deepEqual(porCliente(clientes, ubs).map((g) => [g.nombre, g.tiendas.length]), [['Alfa', 1], ['Beta', 2]]);
  assert.deepEqual(porCliente(undefined, ubicaciones).map((g) => [g.nombre, g.tiendas.length]), [['', 3]]);
});
test('guía de productos: cada cliente ve la guía, lo suyo y lo que pesa', async () => {
  const { dbDeCliente } = await import('../js/ubicaciones.js');
  const db = { ubicaciones: [{ id: 1, principal: true, cliente_id: 1 }, { id: 2, cliente_id: 2 }], productos: ['G', 'A', 'B', 'D'].map((sku) => ({ sku })), codigos: [{ sku: 'G', codigo: '1' }, { sku: 'D', codigo: '4' }],
    guia_productos: [{ sku: 'G', estado: 'general' }, { sku: 'A', estado: 'pendiente', cliente_id: 1, codigo: '9' }, { sku: 'B', estado: 'privado', cliente_id: 2, codigo: '9' }, { sku: 'D', estado: 'pendiente', cliente_id: null }],
    botellas_peso: [{ sku: 'D', ubicacion_id: null }] }; // sin ubicación = la principal, del cliente 1
  const ve = (c) => { const d = dbDeCliente(db, c); return [d.productos.map((p) => p.sku).join(''), d.codigos.map((x) => x.sku + x.codigo).join(' ')]; };
  assert.deepEqual(ve(1), ['GAD', 'A9 G1 D4']);
  assert.deepEqual(ve(2), ['GB', 'B9 G1']);
  assert.equal(dbDeCliente({ ...db, sucursal: 2 }, 2).productos.length, 4); // la base ya lo filtró
  assert.equal(dbDeCliente({ ...db, guia_productos: null }, 2).productos.length, 4); // sin la migración
});
