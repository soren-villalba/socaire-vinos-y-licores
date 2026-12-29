// Lee el Excel de inventario de cocina (hojas Catalogo, RECETAS y Base) para no volver a capturar nada. Función pura: recibe las celdas ya leídas.
// Pruebas: ../../tests/cocina-importar.test.mjs (acepta el archivo real como argumento; ese archivo no va en el repositorio).
import { clavePlatillo } from './ventas.js';
import { mesDe } from './calc.js';

const txt = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fecha = (v) => (num(v) ? new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10) : null);
const UNIDAD = { KG: 'KG', KILO: 'KG', LT: 'LT', L: 'LT', LITRO: 'LT', PZA: 'PZA', PZ: 'PZA', PIEZA: 'PZA' };
const filaDe = (filas, t) => filas.findIndex((f) => (f || []).some((c) => txt(c).toUpperCase() === t));

/** hojas: { nombre: [[celda, …], …] }, con fechas como número de Excel. */
export function leerExcelCocina(hojas) {
  const { Catalogo: cat, RECETAS: rec, Base: base } = hojas;
  if (!cat || !rec || !base) throw new Error('No parece el Excel de cocina: faltan las hojas Catalogo, RECETAS o Base.');
  const avisos = [], insumos = [], alias = new Map();
  const cocido_existe = txt((cat.find((f) => /^cocido y crudos cuentan/i.test(txt(f && f[0]))) || [])[1]).toUpperCase() === 'SI';
  for (const f of cat.slice(filaDe(cat, 'PRODUCTO') + 1)) {
    const nombre = txt(f && f[0]), u = UNIDAD[txt(f && f[2]).toUpperCase()];
    if (/^notas y supuestos/i.test(nombre)) break;
    if (!nombre || !u || alias.has(nombre.toUpperCase())) continue;
    insumos.push({ nombre, grupo: txt(f[1]) || null, unidad: u, controlar: txt(f[3]).toUpperCase() === 'SI', factor: num(f[4]) > 0 ? f[4] : 1, tolerancia: num(f[5]) ?? 0.03, costo: num(f[6]), orden: insumos.length + 1 });
    for (const a of [nombre, ...txt(f[8]).split(',')]) if (txt(a)) alias.set(txt(a).toUpperCase(), nombre);
  }
  const platillos = new Map();
  for (const f of rec.slice(filaDe(rec, 'PRODUCTO DE INVENTARIO') + 1)) {
    const nombre = txt(f && f[0]).toUpperCase(), clave = clavePlatillo(nombre);
    if (!clave) continue;
    if (!platillos.has(clave)) platillos.set(clave, { clave, nombre, items: [] });
    const p = platillos.get(clave), prod = txt(f[1]).toUpperCase();
    if (!prod) continue;
    const unidad = txt(f[3]).toLowerCase() === 'g' ? 'g' : 'pza', cantidad = num(f[2]);
    if (!alias.has(prod) || !(cantidad > 0)) { p.items = null; avisos.push(`Receta de ${nombre}: falta la cantidad o ${prod} no está en el catálogo. Quedó por decidir.`); continue; }
    if (p.items && !p.items.some((i) => i.insumo === alias.get(prod))) p.items.push({ insumo: alias.get(prod), cantidad, unidad });
  }
  const semanas = new Map(), cierre = new Map();
  const ib = filaDe(base, 'SEMANA (LUNES)');
  for (const f of base.slice(ib + 1)) {
    const lunes = fecha(f && f[0]), insumo = alias.get(txt(f && f[3]).toUpperCase());
    if (!lunes || !txt(f[3])) continue;
    if (!insumo) { avisos.push(`${txt(f[3])} (${lunes}) no está en el catálogo: no se importó.`); continue; }
    if (!semanas.has(lunes)) semanas.set(lunes, { lunes, filas: [] });
    if (semanas.get(lunes).filas.some((x) => x.insumo === insumo)) continue;
    const ini = num(f[5]), antes = cierre.get(insumo + '|' + (Date.parse(lunes) - 6048e5));
    const x = { insumo, inicial_real: ini !== null && (antes === undefined || Math.abs(ini - antes) > 0.0005) ? ini : null,
      inicial: num(f[7]), entrada: num(f[8]) || 0, merma: num(f[9]) || 0, cocido: num(f[10]), crudos: num(f[11]), venta: num(f[12]), final: num(f[13]),
      teorico: num(f[14]), existencia: num(f[15]), dif: num(f[16]), pct: num(f[19]), estado: txt(f[20]), costo: num(f[29]), tolerancia: num(f[28]) };
    if (antes !== undefined && x.inicial_real !== null) x.corregido = antes;
    if (x.existencia !== null) cierre.set(insumo + '|' + Date.parse(lunes), x.existencia);
    semanas.get(lunes).filas.push(x);
  }
  // Solo semanas con conteo final: las que quedaron vacías en la plantilla no se importan.
  const lista = [...semanas.values()].filter((s) => s.filas.some((f) => f.final !== null)).sort((a, b) => (a.lunes < b.lunes ? -1 : 1));
  for (const s of lista) {
    const rotos = s.filas.filter((f) => f.corregido !== undefined);
    if (rotos.length) avisos.push(`Semana del ${s.lunes}: ${rotos.length} insumos empiezan con un inicial distinto al cierre anterior (${rotos.slice(0, 3).map((f) => f.insumo).join(', ')}${rotos.length > 3 ? '…' : ''}).`);
    for (const f of s.filas) delete f.corregido;
  }
  if (!insumos.length) throw new Error('No encontré insumos en la hoja Catalogo.');
  return { cocido_existe, desde: lista[0]?.lunes || '2026-01-05', insumos, platillos: [...platillos.values()], semanas: lista, avisos, meses: [...new Set(lista.map((s) => mesDe(s.lunes)))] };
}
