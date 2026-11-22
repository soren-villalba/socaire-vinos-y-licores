import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretarLista, empatarProducto } from '../js/pegado.js';

const P = (sku, producto, marca, palabra_distintiva = null) => ({ sku, producto, marca, palabra_distintiva });
const productos = [
  P('GLEN12', 'GLENFIDDICH 12 AÑOS 750 ML', 'Glenfiddich'),
  P('GLEV18', 'THE GLENLIVET 18 AÑOS 750 ML', 'The Glenlivet'),
  P('DJB', 'DON JULIO BLANCO 700 ML', 'Don Julio'),
  P('DJR', 'DON JULIO REPOSADO 700 ML', 'Don Julio'),
  P('DJA', 'DON JULIO AÑEJO 70 700 ML', 'Don Julio'),
  P('MAC12', 'THE MACALLAN 12 AÑOS DOUBLE CASK 700 ML', 'The Macallan', 'MACALLAN 12'),
  P('MAC18', 'THE MACALLAN 18 AÑOS DOUBLE CASK 700 ML', 'The Macallan', 'MACALLAN 18'),
  P('JWBLUE', 'JW BLUE LABEL 750 ML', 'Johnnie Walker', 'BLUE'),
  P('JWBLACK', 'JW BLACK LABEL 750 ML', 'Johnnie Walker', 'BLACK'),
  P('H1800R', '1800 REPOSADO 700 ML', '1800'),
  P('APE', 'APEROL 700 ML', 'Aperol'),
];
const una = (texto) => interpretarLista(texto, productos).renglones[0];

test('cantidad al inicio: "3 Glenfiddich 12"', () => {
  const r = una('3 Glenfiddich 12');
  assert.equal(r.sku, 'GLEN12');
  assert.equal(r.cantidad, 3);
});
test('marcas de cantidad: 6x, x6, 6 pzas, cantidad:', () => {
  assert.deepEqual([una('6x Aperol').cantidad, una('Aperol x6').cantidad, una('Aperol 6 pzas').cantidad, una('Aperol cantidad: 6').cantidad], [6, 6, 6, 6]);
  for (const t of ['6x Aperol', 'Aperol x6', 'Aperol 6 pzas', 'Aperol cantidad: 6']) assert.equal(una(t).sku, 'APE', t);
});
test('cantidad al final tras separador: "Glenfiddich 12 - 4"', () => {
  const r = una('Glenfiddich 12 - 4');
  assert.equal(r.sku, 'GLEN12');
  assert.equal(r.cantidad, 4);
});
test('el 12 de "Glenfiddich 12" no se toma como cantidad cuando hay marca clara', () => {
  const r = una('Glenfiddich 12 años x 2');
  assert.equal(r.cantidad, 2);
  assert.equal(r.sku, 'GLEN12');
});
test('número al final sin separador: "Aperol 9" es cantidad; "Glenfiddich 12" sigue siendo el producto', () => {
  assert.deepEqual([una('Aperol 9').sku, una('Aperol 9').cantidad], ['APE', 9]);
  assert.deepEqual([una('don julio blanco 3').sku, una('don julio blanco 3').cantidad], ['DJB', 3]);
  assert.deepEqual([una('Don Julio Añejo 70 3').sku, una('Don Julio Añejo 70 3').cantidad], ['DJA', 3]);
  assert.deepEqual([una('Glenfiddich 12').sku, una('Glenfiddich 12').cantidad], ['GLEN12', 1]);
  assert.deepEqual([una('Macallan 18').sku, una('Macallan 18').cantidad], ['MAC18', 1]);
  assert.deepEqual([una('Macallan 12 6').sku, una('Macallan 12 6').cantidad], ['MAC12', 6]);
});
test('litros se leen como ml: "3 litros" empata con el de 3000 ML', () => {
  const grande = [...productos, P('MDD3', 'MAESTRO DOBEL DIAMANTE 3000 ML', 'Maestro Dobel'), P('MDD7', 'MAESTRO DOBEL DIAMANTE 700 ML', 'Maestro Dobel')];
  const r = interpretarLista('2 Maestro Dobel Diamante 3 litros', grande).renglones[0];
  assert.equal(r.sku, 'MDD3');
  assert.equal(r.cantidad, 2);
});
test('sin cantidad: pone 1 y avisa', () => {
  const r = una('Aperol');
  assert.equal(r.cantidad, 1);
  assert.ok(r.avisos.some((a) => /cantidad/i.test(a)));
});
test('precio con $ o @', () => {
  assert.equal(una('2 Don Julio Blanco $950').precio, 950);
  assert.equal(una('2 Don Julio Blanco @ 1,250.50').precio, 1250.5);
  assert.equal(una('2 Don Julio Blanco $950').cantidad, 2);
  assert.equal(una('2 Don Julio Blanco $950').sku, 'DJB');
});
test('Don Julio: distingue blanco, reposado y añejo', () => {
  assert.equal(una('1 don julio reposado').sku, 'DJR');
  assert.equal(una('1 don julio blanco').sku, 'DJB');
  assert.equal(una('1 don julio añejo').sku, 'DJA');
});
test('Macallan 12 contra 18: el número manda', () => {
  assert.equal(una('1 Macallan 12').sku, 'MAC12');
  assert.equal(una('1 Macallan 18').sku, 'MAC18');
});
test('un número que ningún producto tiene no se empata a otro (Glenfiddich 18)', () => {
  const r = una('2 Glenfiddich 18');
  assert.notEqual(r.confianza, 'seguro');
  assert.ok(r.sku !== 'GLEN12' || r.confianza !== 'probable');
});
test('palabra distintiva: JW Blue / JW Black', () => {
  assert.equal(una('1 JW Blue').sku, 'JWBLUE');
  assert.equal(una('1 JW Black').sku, 'JWBLACK');
});
test('por SKU exacto, en mayúsculas o minúsculas', () => {
  assert.equal(una('glen12 3').sku, 'GLEN12');
  assert.equal(una('glen12 3').cantidad, 3);
  assert.equal(una('H1800R x 2').sku, 'H1800R');
  assert.equal(una('H1800R x 2').cantidad, 2);
});
test('acentos y mayúsculas no estorban; viñetas y numeración se quitan', () => {
  const rs = interpretarLista('- 2 aperol\n• 3 GLENFIDDICH 12 AÑOS\n1) 1 Don Julio Reposado', productos).renglones;
  assert.deepEqual(rs.map((r) => [r.sku, r.cantidad]), [['APE', 2], ['GLEN12', 3], ['DJR', 1]]);
});
test('tabla copiada de Excel (con tabuladores): producto, cantidad y precio', () => {
  const r = una('Producto\tCantidad\tPrecio\nDon Julio Blanco\t6\t$950.00');
  assert.equal(r.sku, 'DJB');
  assert.equal(r.cantidad, 6);
  assert.equal(r.precio, 950);
});
test('encabezados y líneas sin letras se ignoran', () => {
  const { renglones } = interpretarLista('Cantidad Producto\n----\n12345\n2 Aperol', productos);
  assert.equal(renglones.length, 1);
  assert.equal(renglones[0].sku, 'APE');
});
test('lo que no existe queda "sin" producto, para elegirlo a mano', () => {
  const r = una('4 Vino de la casa tinto');
  assert.equal(r.sku, null);
  assert.equal(r.confianza, 'sin');
  assert.equal(r.cantidad, 4);
});
test('la charla ("Buenas tardes, me mandas:") no es un renglón; un renglón con cantidad y sin producto sí', () => {
  const r = interpretarLista('Buenas tardes, me puedes mandar:\n2 Aperol\n5 vino de la casa', productos);
  assert.deepEqual(r.renglones.map((x) => [x.sku, x.cantidad]), [['APE', 2], [null, 5]]);
  assert.equal(r.ignoradas.length, 1);
});
test('número al inicio es cantidad sin avisos; número al final tras guion sí avisa', () => {
  assert.deepEqual(una('3 Aperol').avisos, []);
  assert.equal(una('Aperol - 3').avisos.length, 1);
});
test('mismo producto en dos líneas: se suman', () => {
  const { renglones } = interpretarLista('2 Aperol\n3 aperol 700 ml', productos);
  assert.equal(renglones.length, 1);
  assert.equal(renglones[0].cantidad, 5);
  const sin = interpretarLista('2 Aperol\n3 aperol', productos, { sumarRepetidos: false }).renglones;
  assert.equal(sin.length, 2);
});
test('"Don Julio" a secas es dudoso (hay varios) y ofrece alternativas', () => {
  const e = empatarProducto('Don Julio', productos);
  assert.ok(['dudoso', 'probable'].includes(e.confianza));
  assert.ok(e.alternativas.length >= 3);
});
test('texto vacío', () => {
  assert.deepEqual(interpretarLista('', productos).renglones, []);
  assert.deepEqual(interpretarLista('   \n\n', productos).renglones, []);
});
