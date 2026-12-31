import test from 'node:test';
import assert from 'node:assert/strict';
import { leerLibro, tipoItem, unirItems, faltaEn, sugeridor, consumosDe, repartir, armarGrupos } from '../js/wansoft.js';

// Mismo acomodo que el Excel de Wansoft (tablas lado a lado), con nombres y cantidades inventados.
const N = null;
const portada = [[N, 'Ventas por Sucursal'], [N, N, 'Del 2026-01-05 al 2026-01-11'], [N, N, 'Sucursal Ejemplo']];
const resumen = [
  [N, N, 'Ventas por hora', N, N, 'Ventas por platillo / artículo'],
  [N, 'Hora', 'Monto', N, 'Clave Platillo/Artículo', 'Nombre Platillo/Artículo', 'Grupo', 'Cantidad', 'Subtotal', N,
    'Clave Platillo/Artículo', 'Nombre Platillo/Artículo', 'Tamaño', 'Cantidad', N, 'Grupo', 'Clave Platillo/Artículo', 'Nombre Platillo/Artículo', 'Tamaño', 'Cantidad'],
  [N, '13', 10, N, 'T1', 'DON JULIO 70 COPA', 'DESTILADOS POR COPA', 7, 100, N, 'T1', 'DON JULIO 70 COPA', 'Normal', 6, N, 'CAFE', 'S1', 'SHOT LICOR 43', 'Normal', 1],
  [N, N, N, N, 'C1', 'CARAJILLO', 'CAFE', 4, 100, N, 'T1', 'DON JULIO 70 COPA', 'Normal', 1, N, 'CAFE', 'S1', 'SHOT LICOR 43', 'Grande', 2],
  [N, N, N, N, 'S1', 'SHOT LICOR 43', 'CAFE', 0, 0, N, 'C1', 'CARAJILLO', 'Normal', 4],
  [N, N, N, N, 'B1', 'HAMBURGUESA', 'BURGERS', 20, 100],
];

test('lee el Excel: sucursal, periodo, items y modificadores, sin duplicar la tabla por tamaño', () => {
  const r = leerLibro([portada, resumen]);
  assert.deepEqual([r.sucursal, r.desde, r.hasta], ['Sucursal Ejemplo', '2026-01-05', '2026-01-11']);
  assert.deepEqual(r.items.map((x) => [x.clave, x.cantidad]), [['T1', 7], ['C1', 4], ['S1', 3], ['B1', 20]]);
  assert.equal(leerLibro([portada]), null);
});

const tipo = (nombre, grupo) => tipoItem({ nombre, grupo });
test('separa licor, otras bebidas y lo demás', () => {
  for (const g of ['DESTILADOS POR COPA', 'MIXOLOGÍA DE AUTOR', 'VINO COPEO', 'DOBLES TEQUILAS', 'BRANDY/COGNAC']) assert.equal(tipo('X', g), 'licor', g);
  for (const g of ['REFRESCOS', 'CERVEZA DE BOTELLA', 'TAP', 'MOCKTAIL KIDS', 'CAFE', 'MODIFICADORES DESTILADOS']) assert.equal(tipo('X', g), 'bebida', g);
  for (const g of ['BURGERS', 'PARA EL CENTRO', 'MODIFICADORES DE COMPOSICIÓN', 'ARCADE', null]) assert.equal(tipo('X', g), 'otro', String(g));
  assert.equal(tipo('CARAJILLO', 'CAFE'), 'licor');
  assert.equal(tipo('AGUA SANGRIA', 'REFRESCOS'), 'bebida');
});

test('items nuevos: licor por decidir; botella completa, refresco y comida sin contar; lo guardado manda', () => {
  const rep = [['1', 'DON JULIO 70 COPA', 'DESTILADOS POR COPA'], ['2', 'BOT DON JULIO 70', 'DESTILADOS POR BOTELLA'], ['3', 'COLA', 'REFRESCOS'], ['4', 'TACOS', 'PLATOS'], ['5', 'CARAJILLO', 'CAFE']]
    .map(([clave, nombre, grupo]) => ({ clave, nombre, grupo, cantidad: 1 }));
  const u = unirItems(rep, [{ clave: '5', nombre: 'CARAJILLO', contar: true }, { clave: '9', nombre: 'VIEJO', grupo: 'CAFE', contar: false }], [{ clave: '5', sku: 'L43', ml: 60 }]);
  assert.deepEqual(u.map((x) => x.contar), [null, false, false, false, true, false]);
  assert.deepEqual(u[4].receta, [{ sku: 'L43', ml: 60 }]);
  assert.equal(u[5].cantidad, null);
  assert.deepEqual([faltaEn(u[0]), faltaEn(u[1]), faltaEn(u[4]), faltaEn({ contar: true, receta: [] })], ['decidir', null, null, 'receta']);
});

test('sugiere el producto de cada copa, con las abreviaturas de Wansoft', () => {
  const P = (sku, producto, presentacion_ml) => ({ sku, producto: `${producto} ${presentacion_ml} ML`, presentacion_ml });
  const prods = [P('DJ70', 'DON JULIO AÑEJO 70', 700), P('DJB', 'DON JULIO BLANCO', 700), P('MD3', 'MAESTRO DOBEL DIAMANTE', 3000), P('MD', 'MAESTRO DOBEL DIAMANTE', 700),
    P('JWB', 'JW BLACK LABEL', 750), P('JCP', 'JOSE CUERVO TRADICIONAL PLATA', 695), P('JCR', 'JOSE CUERVO TRADICIONAL REPOSADO', 695), P('APE', 'APEROL', 700)];
  const s = sugeridor(prods);
  const de = (nombre, f = s) => { const r = f({ nombre }); return r && r.seguro ? r.sku : null; };
  assert.equal(de('DON JULIO 70 COPA'), 'DJ70');
  assert.equal(de('MTRO TEQ DOBEL DIAMANTE COPA'), 'MD');
  assert.equal(de('MTRO TEQ DOBEL DIAMANTE COPA', sugeridor(prods, ['MD3'])), 'MD3');
  assert.equal(de('J.W. BLACK LABEL COPA'), 'JWB');
  assert.equal(de('TRADICIONAL PLATA COPA'), 'JCP');
  assert.equal(de('APEROL SPRITZ'), null); // coctel: necesita receta
  assert.equal(de('DON JULIO COPA'), null); // ¿cuál?
  assert.equal(s({ nombre: 'DOBLE DON JULIO BLANCO' }).doble, true);
});

test('ventas por receta: un coctel descuenta los ml de cada licor', () => {
  const c = consumosDe([{ nombre: 'NEGRONI', contar: true, cantidad: 2, receta: [{ sku: 'A', ml: 66 }, { sku: 'B', ml: null }] },
    { nombre: 'COPA A', contar: true, cantidad: 3, receta: [{ sku: 'A', ml: null }] }, { nombre: 'NO', contar: false, cantidad: 9, receta: [{ sku: 'A', ml: 50 }] }]);
  const g = armarGrupos({ botellas: [bot(1, 'A'), bot(2, 'B')], pesajes: [], consumos: c, pesos: {} });
  assert.deepEqual(g.map((x) => x.shots), [6, 2]);
});

const bot = (id, sku, extra = {}) => ({ id, sku, producto: sku, densidad: 0.95, liquido_g: 712.5, tara_g: 500, shot_ml: 44, gramos_shot: 41.8, ...extra });

test('repartir conserva el total y respeta los topes', () => {
  assert.deepEqual(repartir(6, [4, 2], [17, 17]), [4, 2]);
  const r = repartir(10, [9, 1], [5, 17]);
  assert.ok(Math.abs(r[0] - 5) < 1e-9 && Math.abs(r[1] - 5) < 1e-9);
  assert.deepEqual(repartir(4, [0, 0], [10, 10]), [2, 2]);
  assert.deepEqual(repartir(25, [1, 1], [10, 10]), [15, 10]);
  assert.deepEqual(repartir(0, [3, 1], [10, 10]), [0, 0]);
});

const venta = (sku, cantidad, ml = null) => ({ sku, cantidad, ml, item: sku });
const grupo = (x) => armarGrupos({ pesajes: [], ...x })[0];

test('una botella: mismo cálculo que el pesaje individual', () => {
  const g = grupo({ botellas: [bot(1, 'A')], consumos: [venta('A', 4)], pesos: { 1: 1212.5 - 4 * 41.8 } });
  assert.equal(g.estado, 'listo');
  assert.equal(g.filas[0].shots, 4);
  assert.equal(g.filas[0].r.resultado, 'Cuadra');
});

test('dos botellas del mismo producto: los shots se reparten según lo que bajó cada una', () => {
  const pesos = { 1: 1212.5 - 4 * 41.8, 2: 1212.5 - 2 * 41.8 };
  const g = grupo({ botellas: [bot(1, 'A'), bot(2, 'A')], consumos: [venta('A', 6)], pesos });
  assert.deepEqual(g.filas.map((f) => f.shots), [4, 2]);
  const falta = grupo({ botellas: [bot(1, 'A'), bot(2, 'A')], consumos: [venta('A', 3)], pesos });
  assert.equal(falta.filas[0].r.resultado, 'Merma');
});

test('no deja guardar a medias: falta pesar, venta imposible o cancelaciones de más', () => {
  const dos = [bot(1, 'A'), bot(2, 'A')];
  assert.equal(grupo({ botellas: dos, consumos: [], pesos: { 1: 900 } }).estado, 'incompleto');
  assert.equal(grupo({ botellas: [dos[0]], consumos: [venta('A', 40)], pesos: { 1: 600 } }).estado, 'error');
  assert.equal(grupo({ botellas: [dos[0]], consumos: [venta('A', -1)], pesos: { 1: 900 } }).estado, 'error');
});

test('parte del pesaje anterior', () => {
  const g = grupo({ botellas: [bot(1, 'A')], pesajes: [{ id: 9, botella_id: 1, real_g: 400 }], consumos: [], pesos: { 1: 900 } });
  assert.equal(g.filas[0].base, 400);
  assert.equal(g.filas[0].r.resultado, 'Cuadra');
});
