import assert from 'node:assert/strict';
import { lunesDe, masDias, mesDe, vigente, primeraEditable, ventaPorInsumo, evaluar, evaluarSemana, resumen, totales, costear, avisoConteo, paraCerrar, leerCelda } from '../cocina/js/calc.js';

assert.equal(lunesDe('2026-12-29'), '2026-12-28'); assert.equal(lunesDe('2027-01-03'), '2026-12-28'); assert.equal(lunesDe('2026-12-28'), '2026-12-28');
assert.equal(masDias('2026-12-28', 7), '2027-01-04'); assert.equal(mesDe('2026-08-31'), '2026-09', 'la semana es del mes en que termina');

// Fórmula del Excel
let e = evaluar({ inicial: 10, entrada: 50, merma: 1, venta: 52, final: 6 });
assert.deepEqual([e.teorico, e.dif, e.estado], [7, -1, 'OK']); // 1/60 = 1.7%
e = evaluar({ inicial: 10, entrada: 50, merma: 1, venta: 52, final: 4 }); assert.equal(e.estado, 'FALTANTE');
assert.equal(evaluar({ inicial: 10, entrada: 0, venta: 5, final: 6 }).estado, 'SOBRANTE');
assert.equal(evaluar({ inicial: 10, venta: 5, final: 3, cocido: 2 }).dif, 0, 'cocido se resta del teórico');
assert.equal(evaluar({ inicial: 10, venta: 5, final: 3, cocido: 2, cocidoExiste: true }).existencia, 5);
assert.equal(evaluar({ inicial: 10, venta: 8, final: 8, factor: 4 }).dif, 0);
assert.equal(evaluar({ inicial: 0, entrada: 0, venta: 0, final: 0 }).estado, 'OK');
for (const [d, s] of [[{ venta: 1, final: 1 }, 'SIN INICIAL'], [{ inicial: 1 }, 'SEMANA ABIERTA'], [{ inicial: 1, final: 1 }, 'FALTA VENTA'], [{ inicial: 1, venta: 1 }, 'FALTA FINAL'], [{ inicial: 1, venta: 1, final: 1, controlar: false }, 'SIN CONTROL']]) assert.equal(evaluar(d).estado, s);

// Recetas y precios sin retroactividad
const v = [{ desde: '2026-01-05', x: 1 }, { desde: '2026-02-02', x: 2 }];
assert.equal(vigente(v, '2026-01-26').x, 1); assert.equal(vigente(v, '2026-02-02').x, 2); assert.equal(vigente(v, '2025-12-29'), null);
assert.equal(primeraEditable([{ lunes: '2026-12-14', estado: 'cerrada' }, { lunes: '2026-12-21', estado: 'abierta' }], '2026-12-29'), '2026-12-21');
assert.equal(primeraEditable([{ lunes: '2026-12-28', estado: 'cerrada' }], '2026-12-29'), '2027-01-04');
assert.equal(primeraEditable([{ lunes: '2026-10-26', estado: 'cerrada' }], '2026-12-29'), '2026-12-28');

const insumos = [{ id: 1, nombre: 'CORDERO', unidad: 'KG', controlar: true, factor: 1, tolerancia: 0.03, orden: 1, activo: true }, { id: 2, nombre: 'PAN', unidad: 'PZA', controlar: true, factor: 1, tolerancia: 0.03, orden: 2, activo: true },
  { id: 3, nombre: 'QUESO', unidad: 'KG', controlar: true, factor: 1, tolerancia: 0.03, orden: 3, activo: true }];
const platillos = [{ id: 10, nombre: 'GYRO' }, { id: 11, nombre: 'REFRESCO' }, { id: 12, nombre: 'NUEVO' }];
const recetas = [{ id: 1, platillo_id: 10, desde: '2026-01-05', items: [{ insumo_id: 1, cantidad: 80, unidad: 'g' }, { insumo_id: 2, cantidad: 1, unidad: 'pza' }] },
  { id: 2, platillo_id: 10, desde: '2026-01-12', items: [{ insumo_id: 1, cantidad: 100, unidad: 'g' }, { insumo_id: 2, cantidad: 1, unidad: 'pza' }] }, { id: 3, platillo_id: 11, desde: '2026-01-05', items: [] }];
const ventas = [{ semana_id: 1, platillo_id: 10, cantidad: 100 }, { semana_id: 1, platillo_id: 11, cantidad: 9 }, { semana_id: 1, platillo_id: 12, cantidad: 4 }];
let r = ventaPorInsumo({ ventas, platillos, recetas }, '2026-01-05');
assert.equal(r.porInsumo.get(1), 8); assert.equal(r.porInsumo.get(2), 100); assert.deepEqual(r.sinReceta.map((x) => x.platillo.nombre), ['NUEVO'], 'sin insumos no es lo mismo que por decidir');
assert.equal(ventaPorInsumo({ ventas, platillos, recetas }, '2026-01-12').porInsumo.get(1), 10);

const db = { cocina: { cocido_existe: false }, insumos, platillos, recetas, cierres: [], ventas: ventas.map((x) => ({ ...x, semana_id: 2 })),
  semanas: [{ id: 1, lunes: '2026-01-05', estado: 'cerrada' }, { id: 2, lunes: '2026-01-12', estado: 'abierta' }],
  movimientos: [{ semana_id: 2, insumo_id: 1, tipo: 'entrada', cantidad: 5.1 }, { semana_id: 2, insumo_id: 1, tipo: 'entrada', cantidad: 5.2 }, { semana_id: 2, insumo_id: 1, tipo: 'merma', cantidad: 0.3 }, { semana_id: 2, insumo_id: 2, tipo: 'entrada', cantidad: 100 }],
  conteos: [{ semana_id: 1, insumo_id: 1, final: 4 }, { semana_id: 1, insumo_id: 2, final: 10 }, { semana_id: 2, insumo_id: 1, final: 2 }, { semana_id: 2, insumo_id: 2, final: 10 }, { semana_id: 2, insumo_id: 3, inicial: 1, final: 1 }],
  precios: [{ insumo_id: 1, desde: '2026-01-05', costo: 200 }, { insumo_id: 1, desde: '2026-02-02', costo: 999 }] };
const s = evaluarSemana(db, db.semanas[1]);
const [c, p, q] = s.filas;
assert.deepEqual([c.inicial, c.entrada, c.merma, c.venta, c.teorico, c.dif, c.estado, c.costo, c.$faltante, c.$merma], [4, 10.3, 0.3, 10, 4, -2, 'FALTANTE', 200, 400, 60]);
assert.equal(p.estado, 'OK'); assert.equal(p.$faltante, null, 'sin precio no se inventa dinero'); assert.equal(q.estado, 'SIN RECETA');
assert.equal(totales(s.filas).pctOk, 0.5); assert.equal(resumen(s.filas)[0].insumo.nombre, 'CORDERO');
assert.ok(!('insumo' in paraCerrar(s.filas)[0]));

const k = costear(recetas[1].items, db.precios, insumos, '2026-01-12'); assert.equal(k.costo, 20); assert.deepEqual(k.faltan, ['PAN']);
assert.match(avisoConteo({ final: 1800, inicial: 1.9, entrada: 0, unidad: 'KG' }), /gramos/); assert.equal(avisoConteo({ final: 3, inicial: 2, entrada: 2, unidad: 'KG' }), null);
assert.match(avisoConteo({ final: 30, inicial: 10, entrada: 2, unidad: 'PZA' }), /más de lo que había/);
for (const [t, previo, acumula, v] of [['', 5, true, null], ['12.5', 5, true, 12.5], ['12+8', 5, true, 20], ['+8', 5, true, 13], ['+8', null, true, 8], ['1,5', null, false, 1.5], ['1,250', null, false, 1250], ['0', null, false, 0],
  ['+8', 5, false, NaN], ['-3', 5, true, NaN], ['abc', 5, true, NaN], ['1.2.3', 5, true, NaN], ['8+', 5, true, NaN]]) assert.deepEqual(leerCelda(t, previo, acumula), v, `celda ${t}`);
console.log('cocina-calc: ok');
