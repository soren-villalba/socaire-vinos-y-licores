import test from 'node:test';
import assert from 'node:assert/strict';
import { leerReporte, leerServicio, sugerir, aplicarMemoria, repartir, armarGrupos, claveNombre } from '../js/wansoft.js';

const P = (sku, producto) => ({ sku, producto });
const productos = [
  P('DJ70', 'DON JULIO AÑEJO 70 700 ML'), P('DJB', 'DON JULIO BLANCO 700 ML'), P('DJR', 'DON JULIO REPOSADO 700 ML'),
  P('1800R', '1800 REPOSADO 700 ML'), P('ABS', 'ABSOLUT REGULAR 750 ML'), P('ABM', 'ABSOLUT MANGO 750 ML'),
  P('JCR', 'JOSE CUERVO TRADICIONAL REPOSADO 695 ML'), P('B18', 'BUCHANANS 18 AÑOS 750 ML'), P('L43', 'LICOR 43 700 ML'),
];
const bot = (id, sku, extra = {}) => ({ id, sku, producto: sku, densidad: 0.95, liquido_g: 712.5, tara_g: 500, shot_ml: 44, gramos_shot: 41.8, ...extra });

test('reporte con encabezados: usa sus columnas, salta totales y suma repetidos', () => {
  const t = 'Clave\tProducto\tPrecio\tCantidad\tImporte\n101\tDON JULIO 70\t180.00\t4.00\t720.00\n\tTEQUILAS\t\t\t\n102\tSHOT 1800 REPOSADO\t120\t3\t360\n101\tDon Julio 70\t180\t2\t360\n\tTotal\t\t9\t1440';
  const r = leerReporte(t, productos);
  assert.equal(r.conEncabezado, true);
  assert.deepEqual(r.lineas.map((l) => [l.nombre, l.cantidad]), [['DON JULIO 70', 6], ['SHOT 1800 REPOSADO', 3]]);
  assert.deepEqual(r.sinCantidad, ['TEQUILAS']);
});

test('columnas sin encabezado: primer número después del nombre, o el de antes', () => {
  assert.deepEqual(leerReporte('101\tDON JULIO 70\t4\t$720.00\n3\tLICOR 43', productos).lineas.map((l) => l.cantidad), [4, 3]);
  assert.equal(leerReporte('DON JULIO 70   5   $900.00', productos).lineas[0].cantidad, 5);
});

test('renglones sueltos: no confunde los números del nombre con la cantidad', () => {
  const r = leerReporte('1800 Reposado 4\n4 Don Julio 70\nDon Julio 70 x2\nLicor 43', productos);
  assert.deepEqual(r.lineas.map((l) => [l.nombre, l.cantidad]), [['1800 Reposado', 4], ['Don Julio 70', 6]]);
  assert.deepEqual(r.sinCantidad, ['Licor 43']);
});

test('servicio: doble, onzas y ml; la presentación no es una medida servida', () => {
  assert.deepEqual(leerServicio('SHOT Don Julio 70'), { limpio: 'don julio 70', ml: null, botella: false });
  assert.equal(leerServicio('Don Julio 70 doble').ml, 88);
  assert.equal(leerServicio('Don Julio 70 1.5 oz').ml, null);
  assert.equal(leerServicio('Don Julio 70 2oz').ml, 59.1);
  assert.equal(leerServicio('Absolut 60 ml').ml, 60);
  assert.equal(leerServicio('Absolut 750 ml').ml, null);
  assert.equal(leerServicio('Botella Absolut').botella, true);
});

const una = (nombre, barra) => sugerir([{ clave: claveNombre(nombre), nombre, cantidad: 1 }], productos, barra)[0];

test('solo se cuenta solo lo que coincide por completo', () => {
  assert.equal(una('SHOT DON JULIO 70', ['DJ70']).contar, true);
  assert.equal(una('Buchanans 18', ['B18']).contar, true);
  assert.equal(una('Don Julio', ['DJB']).contar, null); // ¿cuál Don Julio?
  assert.equal(una('Paloma Jose Cuervo Tradicional Reposado', ['JCR']).contar, null); // coctel
  assert.equal(una('Carajillo Licor 43', ['L43']).contar, null);
  assert.equal(una('Botella Don Julio 70', ['DJ70']).motivo, 'botella');
  assert.equal(una('Botella Don Julio 70', ['DJ70']).contar, null);
  assert.deepEqual([una('Don Julio Blanco', ['DJ70']).sku, una('Don Julio Blanco', ['DJ70']).motivo], ['DJB', 'fuera']);
  assert.equal(una('Tacos de ribeye', ['DJ70']).motivo, 'ajeno');
});

test('la decisión de la persona manda y se recuerda por nombre', () => {
  const l = [una('Carajillo Licor 43', ['L43'])];
  const m = { [claveNombre('CARAJILLO  Licor 43')]: { sku: 'L43', contar: true, ml: 60 } };
  assert.deepEqual((({ contar, ml, motivo }) => ({ contar, ml, motivo }))(aplicarMemoria(l, m, ['L43'])[0]), { contar: true, ml: 60, motivo: 'decidido' });
  assert.equal(aplicarMemoria(l, m, ['DJ70'])[0].motivo, 'fuera');
});

test('repartir conserva el total y respeta los topes', () => {
  assert.deepEqual(repartir(6, [4, 2], [17, 17]), [4, 2]);
  const r = repartir(10, [9, 1], [5, 17]);
  assert.ok(Math.abs(r[0] - 5) < 1e-9 && Math.abs(r[1] - 5) < 1e-9);
  assert.deepEqual(repartir(4, [0, 0], [10, 10]), [2, 2]);
  assert.deepEqual(repartir(25, [1, 1], [10, 10]), [15, 10]);
  assert.deepEqual(repartir(0, [3, 1], [10, 10]), [0, 0]);
});

const venta = (sku, cantidad, extra = {}) => ({ clave: sku, nombre: sku, sku, cantidad, contar: true, ml: null, ...extra });
const grupo = (x) => armarGrupos({ pesajes: [], ...x })[0];

test('una botella: mismo cálculo que el pesaje individual', () => {
  const g = grupo({ botellas: [bot(1, 'A')], lineas: [venta('A', 4)], pesos: { 1: 1212.5 - 4 * 41.8 } });
  assert.equal(g.estado, 'listo');
  assert.equal(g.filas[0].shots, 4);
  assert.equal(g.filas[0].r.resultado, 'Cuadra');
});

test('dos botellas del mismo producto: los shots se reparten según lo que bajó cada una', () => {
  const pesos = { 1: 1212.5 - 4 * 41.8, 2: 1212.5 - 2 * 41.8 };
  const g = grupo({ botellas: [bot(1, 'A'), bot(2, 'A')], lineas: [venta('A', 6)], pesos });
  assert.deepEqual(g.filas.map((f) => f.shots), [4, 2]);
  const falta = grupo({ botellas: [bot(1, 'A'), bot(2, 'A')], lineas: [venta('A', 3)], pesos });
  assert.equal(falta.filas[0].r.resultado, 'Merma');
});

test('un coctel cuenta por sus ml', () => {
  const g = grupo({ botellas: [bot(1, 'A')], lineas: [venta('A', 2, { ml: 66 })], pesos: {} });
  assert.equal(g.shots, 3);
  assert.equal(g.estado, 'sin-pesar');
});

test('no deja guardar a medias: falta pesar, falta revisar, venta imposible o cancelaciones de más', () => {
  const dos = [bot(1, 'A'), bot(2, 'A')];
  assert.equal(grupo({ botellas: dos, lineas: [], pesos: { 1: 900 } }).estado, 'incompleto');
  assert.equal(grupo({ botellas: [dos[0]], lineas: [venta('A', 1, { contar: null })], pesos: { 1: 900 } }).estado, 'por-revisar');
  assert.equal(grupo({ botellas: [dos[0]], lineas: [venta('A', 40)], pesos: { 1: 600 } }).estado, 'error');
  assert.equal(grupo({ botellas: [dos[0]], lineas: [venta('A', -1)], pesos: { 1: 900 } }).estado, 'error');
});

test('parte del pesaje anterior', () => {
  const g = grupo({ botellas: [bot(1, 'A')], pesajes: [{ id: 9, botella_id: 1, real_g: 400 }], lineas: [], pesos: { 1: 900 } });
  assert.equal(g.filas[0].base, 400);
  assert.equal(g.filas[0].r.resultado, 'Cuadra');
});
