import assert from 'node:assert/strict';
import { clavePlatillo, leerPegado, leerReporte } from '../cocina/js/ventas.js';

assert.equal(clavePlatillo('CO.  Gyro  Clásico'), 'GYRO CLASICO'); assert.equal(clavePlatillo('C. TACO'), 'TACO'); assert.equal(clavePlatillo('COSTRA'), 'COSTRA'); assert.equal(clavePlatillo('DE ENSALADA'), 'DE ENSALADA');
let r = leerPegado('Platillo\tTamaño\tCantidad\nCO. GYRO\tNORMAL\t1,188\nDE. GYRO\tNORMAL\t12\nTotal\t\t1200\n\nGrupo\tNombre\tTamaño\tCantidad\nMOD\tDE FILETE\tNORMAL\t7.5');
assert.deepEqual(r.items.map((x) => [x.nombre, x.cantidad]), [['GYRO', 1200], ['DE FILETE', 7.5]]); assert.equal(r.ignoradas, 1);
r = leerPegado('GYRO\tNORMAL\t5\nTACO\tNORMAL\t3'); assert.equal(r.items.length, 2);
assert.equal(leerPegado('hola').items.length, 0);
r = leerReporte([[['Del 2026-01-05 al 2026-01-11'], ['Sucursal'], ['Clave Platillo', 'Nombre', 'Grupo', 'Cantidad'], ['1', 'CO. GYRO', 'GYROS', 5], ['2', 'DE. GYRO', 'GYROS', 2]]]);
assert.deepEqual([r.desde, r.items.length, r.items[0].cantidad], ['2026-01-05', 1, 7]);
console.log('cocina-ventas: ok');
