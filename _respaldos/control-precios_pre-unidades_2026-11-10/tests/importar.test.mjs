// Prueba del importador con el Excel v9. Uso: node tests/importar.test.mjs <node_modules> <xlsx>
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { leerExcelV9, tipoDeLibro, armarRespaldo, leerRespaldo } from '../js/respaldo.js';

const [nm, xlsxPath, outJson] = process.argv.slice(2);
const require = createRequire(pathToFileURL(path.join(nm, 'x.js')).href);
const XLSX = require('xlsx');
const wb = XLSX.read(readFileSync(xlsxPath), { cellFormula: true, cellDates: false });
const check = (c, m) => { if (!c) { console.error('FALLA:', m); process.exitCode = 1; } else console.log('ok:', m); };
check(tipoDeLibro(wb) === 'v9', 'reconoce el libro v9');
const { datos, avisos } = leerExcelV9(XLSX, wb);
console.log('avisos:', avisos);
console.log('config:', datos.config);
const c = (k) => datos[k].length;
console.log({ productos: c('productos'), historial: c('historial'), compras: c('compras'), ventas: c('ventas'), lista: c('lista_precios'), tramos: c('ieps_tramos'), palabras: c('palabras_categoria'), categorias: c('categorias') });
check(c('productos') === 52, '52 productos');
check(c('historial') === 52, '52 precios en historial');
check(c('compras') === 52 && datos.compras.every((x) => x.estatus === 'Por surtir'), '52 compras por surtir');
check(datos.compras.reduce((s, x) => s + x.cantidad, 0) === 775, '775 botellas');
check(c('lista_precios') === 693 && datos.lista_precios.filter((x) => x.sku).length === 74, 'lista de 693 con 74 ligados');
check(datos.historial[0].fecha === '2026-10-29', 'fechas sin desfase');
check(c('palabras_categoria') === 20, '20 palabras clave');
const mac = datos.productos.find((p) => p.sku === 'WHITM1ADC0070-18');
check(mac && mac.codigo_proveedor === 'WHITM1ADC0070' && mac.palabra_distintiva === 'MACALLAN 18', 'código repetido Macallan');
check(datos.config.margen === 0.1 && datos.config.sumar_iva === false && datos.config.cot_folio_prefijo === 'COT-', 'configuración');
// Ida y vuelta por el respaldo
const db = { ...datos, config: { ...datos.config, empresa: 'Mexico Label' }, cotizaciones: [{ folio: 'COT-009', fecha: '2026-11-01', cliente: 'Prueba', sumar_iva: true, iva_tasa: 0.16, vigencia_dias: 3, items: [{ orden: 1, sku: 'GINH7MXXX00750', producto: 'HENDRICKS 750 ML', cantidad: 2, precio_unit: 900, descuento: 0.05, precio_manual: true }] }] };
const wb2 = XLSX.read(XLSX.write(armarRespaldo(XLSX, db), { type: 'buffer', bookType: 'xlsx' }));
check(tipoDeLibro(wb2) === 'respaldo', 'reconoce el respaldo');
const r2 = leerRespaldo(XLSX, wb2).datos;
check(r2.productos.length === 52 && r2.historial.length === 52 && r2.compras.length === 52 && r2.lista_precios.length === 693, 'respaldo conserva tablas');
check(r2.historial[0].fecha === '2026-10-29' && r2.compras[0].estatus === 'Por surtir', 'respaldo conserva fechas y estatus');
check(r2.cotizaciones[0].items[0].precio_manual === true && r2.cotizaciones[0].items[0].descuento === 0.05, 'respaldo conserva cotizaciones');
check(r2.config.margen === 0.1 && r2.config.sumar_iva === false, 'respaldo conserva configuración');
if (outJson) writeFileSync(outJson, JSON.stringify(datos));
