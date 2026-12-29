// Sin argumentos prueba con datos inventados. Con el Excel real como argumento (y el paquete xlsx instalado) compara cada renglón:
//   node cocina-importar.test.mjs "archivo.xlsx"
import assert from 'node:assert/strict';
import { leerExcelCocina } from '../cocina/js/importar.js';
import { evaluar, resumen, totales, dinero, mesDe } from '../cocina/js/calc.js';

const b = (l, p, ini, usado, ent, venta, fin, teo, est) => { const f = Array(37).fill(null); Object.assign(f, { 0: l, 3: p, 5: ini, 7: usado, 8: ent, 9: 0, 12: venta, 13: fin, 14: teo, 15: fin, 16: fin - teo, 19: 0, 20: est, 28: 0.03 }); return f; };
const x = leerExcelCocina({
  Catalogo: [['Cocido y crudos cuentan como existencia (SI/NO)', 'NO'], ['PRODUCTO', 'GRUPO', 'UNIDAD'], ['CARNE', 'CARNE', 'KG', 'SI', 1, 0.03, 200, null, 'RES'], ['PAN', 'ABARROTE', 'PZA', 'NO', 1, 0.05], ['NOTAS Y SUPUESTOS'], ['OTRO', '', 'KG']],
  RECETAS: [['PLATILLO', 'PRODUCTO DE INVENTARIO'], ['TACO', 'CARNE', 50, 'g'], ['TACO', 'PAN', 1, 'pza'], ['AGUA'], ['RARO', 'CARNE', null, 'g']],
  Base: [['SEMANA (lunes)'], b(46202, 'RES', 5, 5, 10, 11, 4, 4, 'OK'), b(46209, 'CARNE', 4, 4, 10, 10, 4, 4, 'OK'), b(46216, 'CARNE', 9, 9, 0, 1, 8, 8, 'OK'), b(46223, 'CARNE', null, 8, null, null, null, null, 'SEMANA ABIERTA')],
});
assert.deepEqual(x.insumos.map((i) => [i.nombre, i.controlar, i.costo]), [['CARNE', true, 200], ['PAN', false, null]]);
assert.deepEqual(x.platillos.map((p) => p.items && p.items.length), [2, 0, null], 'con receta, sin inventario y por decidir');
assert.deepEqual(x.semanas.map((s) => [s.lunes, s.filas[0].inicial_real]), [['2026-06-29', 5], ['2026-07-06', null], ['2026-07-13', 9]]);
assert.equal(x.avisos.length, 2);

if (process.argv[2]) {
  const XLSX = (await import('xlsx')).default;
  const wb = XLSX.readFile(process.argv[2]), hojas = Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, blankrows: true })]));
  const r = leerExcelCocina(hojas), ins = new Map(r.insumos.map((i) => [i.nombre, i])), cerca = (a, c, t) => assert.ok(a === c || Math.abs(a - c) < 0.0011, `${t}: ${a} ≠ ${c}`);
  let n = 0; const filas = [];
  for (const s of r.semanas) for (const f of s.filas) {
    const i = ins.get(f.insumo), e = evaluar({ ...f, controlar: i.controlar, factor: i.factor, tolerancia: i.tolerancia, cocidoExiste: r.cocido_existe }), t = `${s.lunes} ${f.insumo}`;
    cerca(e.teorico, f.teorico, t + ' teórico'); cerca(e.dif, f.dif, t + ' dif'); assert.equal(e.estado, f.estado, t); n++;
    filas.push({ ...f, insumo: i, insumo_id: f.insumo, mes: mesDe(s.lunes), ...dinero(f) });
  }
  for (const m of r.meses) { const y = totales(filas.filter((f) => f.mes === m)); console.log(m, y.evaluados, y.ok, y.faltantes, y.sobrantes, y.pctOk); }
  for (const y of resumen(filas.filter((f) => f.mes === '2026-10')).slice(0, 5)) console.log(y.insumo.nombre, y.pctFaltante, y.faltante);
  console.log(`${n} renglones iguales al Excel, ${r.semanas.length} semanas, ${r.insumos.length} insumos, ${r.platillos.length} platillos`); console.log(r.avisos.join('\n'));
}
console.log('cocina-importar: ok');
