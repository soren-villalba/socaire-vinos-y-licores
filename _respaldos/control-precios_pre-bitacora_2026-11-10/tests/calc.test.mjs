// Pruebas de la lógica de cálculo con casos calculados a mano.
// Uso: node tests/calc.test.mjs [ruta a v9.json opcional]
import { readFileSync } from 'node:fs';
import { calcularTodo, calcLineaCotizacion, totalesCotizacion, calcGrafica, calcListaPrecios } from '../js/calc.js';
import { revisarCaptura, armarCarga, sugerirAlta } from '../js/captura.js';

let fallas = 0;
const check = (c, m) => { if (!c) { console.error('FALLA:', m); fallas++; } else console.log('ok:', m); };
const cerca = (a, b, tol = 1e-6) => typeof a === 'number' && Math.abs(a - b) <= tol;

const cfg = { iva_tasa: 0.16, sumar_iva: false, sumar_ieps: false, margen: 0.1, tolerancia: 0.005, alerta_salto: 0.2, dias_promedio: 30, umbral_comprar: 0.03, umbral_caro: 0.03, min_registros: 5 };
const tramos = [{ grado_desde: 0, tasa: 0.265 }, { grado_desde: 14.01, tasa: 0.3 }, { grado_desde: 20.01, tasa: 0.53 }];
const productos = [
  { sku: 'A', producto: 'TEQUILA A 750 ML', categoria: 'Tequila', stock_min: 4, stock_max: 20, grado_alc: 38 },
  { sku: 'B', producto: 'RON B 700 ML', categoria: 'Ron', precio_ref_con_iva: 116, stock_min: 3, stock_max: 6 },
  { sku: 'C', producto: 'VODKA C 750 ML', categoria: 'Vodka', stock_min: 2, stock_max: 4 },
];
let id = 1;
const H = (fecha, sku, precio) => ({ id: id++, fecha, sku, precio });
const historial = [
  H('2026-10-01', 'A', 100), H('2026-10-02', 'A', 100), H('2026-10-03', 'A', 100), H('2026-10-04', 'A', 100), H('2026-10-05', 'A', 100), H('2026-10-06', 'A', 95),
  H('2026-10-06', 'B', 95),
  H('2026-10-01', 'C', 50), H('2026-10-02', 'C', 50), H('2026-10-03', 'C', 50), H('2026-10-04', 'C', 50), H('2026-10-05', 'C', 50), H('2026-10-06', 'C', 55),
];
const compras = [
  { id: 1, fecha: '2026-10-01', sku: 'A', cantidad: 10, precio_lista: 100, estatus: 'Recibido' },
  { id: 2, fecha: '2026-10-02', sku: 'A', cantidad: 10, precio_lista: 120, estatus: 'Recibido' },
  { id: 3, fecha: '2026-10-06', sku: 'A', cantidad: 50, precio_lista: 95, estatus: 'Por surtir' },
  { id: 4, fecha: '2026-10-05', sku: 'C', cantidad: 1, precio_lista: 50, estatus: 'Recibido' },
];
const ventas = [
  { id: 1, fecha: '2026-10-03', sku: 'A', cantidad: 15, precio_unit: 150 },
  { id: 2, fecha: '2026-10-01', sku: 'B', cantidad: 1, precio_unit: 200 },
];
const db = { productos, historial, compras, ventas, config: cfg, ieps_tramos: tramos, categorias: [{ nombre: 'Tequila' }, { nombre: 'Ron' }, { nombre: 'Vodka' }] };
const r = calcularTodo(db, { desde: '2026-10-01', hasta: '2026-10-31', gastos: 100 });

// Tablero
const tA = r.tablero.filas.find((f) => f.sku === 'A');
check(cerca(tA.promedio, 595 / 6) && tA.senal === 'COMPRAR', 'Tablero: A baja 4.2% vs promedio → COMPRAR');
check(cerca(tA.cambioVsAnterior, -0.05), 'Tablero: cambio vs registro anterior -5%');
check(r.tablero.filas.find((f) => f.sku === 'B').senal === 'POCOS DATOS', 'Tablero: B con 1 registro → POCOS DATOS');
check(r.tablero.filas.find((f) => f.sku === 'C').senal === 'CARO - ESPERAR', 'Tablero: C sube 8.6% → CARO - ESPERAR');
check(cerca(tA.compraSiBajaDe, (595 / 6) * 0.97), 'Tablero: compra si baja de = promedio × 0.97');

// PEPS
const vA = r.ventasCalc.find((v) => v.sku === 'A');
check(cerca(vA.costoTotal, 10 * 100 + 5 * 120), 'PEPS: 15 botellas = 10 a $100 + 5 a $120 = $1,600');
check(cerca(vA.utilidad, 650) && cerca(vA.margenCosto, 650 / 1600), 'PEPS: utilidad $650 y margen s/costo');
check(r.ventasCalc.find((v) => v.sku === 'B').sinCompras, 'Venta sin compras previas → SIN COMPRAS');
const eA = r.existencias.get('A');
check(eA.existencia === 5 && eA.porSurtir === 50 && eA.conCamino === 55, 'Existencia 5, por surtir 50 (no cuenta en existencia)');
const ppA = r.porProducto.find((f) => f.sku === 'A');
check(cerca(ppA.valorInv, 5 * 120) && cerca(ppA.costoUnitInv, 120), 'Inventario PEPS: quedan 5 a $120 = $600');

// Precios de venta
const pvA = r.preciosVenta.filas.find((f) => f.sku === 'A');
check(cerca(pvA.precioVenta, 95 * 1.1) && pvA.base === 150 && pvA.estatus === 'VENDER', 'Precio de venta A: 95 × 1.10 = 104.50 vs última venta 150 → VENDER');
const pvB = r.preciosVenta.filas.find((f) => f.sku === 'B');
check(pvB.origen === 'Última venta registrada' && pvB.base === 200, 'B usa su última venta como base');
// Sin ventas: referencia del catálogo (sin IVA porque el switch está en No)
const r2 = calcularTodo({ ...db, ventas: [] });
const pvB2 = r2.preciosVenta.filas.find((f) => f.sku === 'B');
check(cerca(pvB2.base, 100) && pvB2.estatus === 'NEGADO', 'B con referencia 116 con IVA → base 100; calculado 104.50 → NEGADO');
// Precio fijado después de la última venta manda; uno anterior no
const fijar = (fecha) => calcularTodo({ ...db, productos: productos.map((p) => (p.sku === 'B' ? { ...p, precio_ref_con_iva: 232, fecha_ref: fecha } : p)) }).preciosVenta.filas.find((f) => f.sku === 'B');
const ventaB = db.ventas.filter((v) => v.sku === 'B').map((v) => v.fecha).sort().pop();
check(cerca(fijar('2099-01-01').base, 200) && fijar('2099-01-01').origen.startsWith('Precio fijado'), 'Precio fijado después de la última venta → base = referencia');
check(fijar('2000-01-01').origen === 'Última venta registrada', `Precio fijado antes de la última venta (${ventaB}) → sigue la venta`);
// Tolerancia: AJUSTADO
const r3 = calcularTodo({ ...db, ventas: [], productos: productos.map((p) => (p.sku === 'B' ? { ...p, precio_ref_con_iva: 104.3 * 1.16 } : p)) });
check(r3.preciosVenta.filas.find((f) => f.sku === 'B').estatus === 'AJUSTADO', 'Dentro de la tolerancia de 0.5% → AJUSTADO');
// Con IVA e IEPS
const r4 = calcularTodo({ ...db, config: { ...cfg, sumar_iva: true, sumar_ieps: true } });
const pvA4 = r4.preciosVenta.filas.find((f) => f.sku === 'A');
check(cerca(pvA4.costoTotal, 95 * 1.53 * 1.16), 'Con IEPS (38° → 53%) e IVA: costo = 95 × 1.53 × 1.16');
check(r4.alertas.ieps.startsWith('ATENCIÓN') , 'Alerta: IEPS activo y faltan grados alcohólicos');

// Compras del día
const cdA = r.comprasDia.filas.find((f) => f.sku === 'A');
check(!cdA, 'A no se sugiere: con lo que viene en camino (55) ya rebasa el máximo (20)');
const rSinCamino = calcularTodo({ ...db, compras: compras.filter((c) => c.id !== 3) });
const cdA2 = rSinCamino.comprasDia.filas.find((f) => f.sku === 'A');
check(cdA2 && cdA2.prioridad === 'COMPRAR YA' && cdA2.cantidad === 15 && cerca(cdA2.inversion, 15 * 95), 'A: COMPRAR YA, 15 botellas hasta el máximo, inversión 15 × 95');
const cdC = r.comprasDia.filas.find((f) => f.sku === 'C');
check(cdC && cdC.prioridad === 'REPONER MÍNIMO (precio caro)' && cdC.cantidad === 1, 'C: caro y bajo mínimo → solo hasta el mínimo (1)');
check(r.comprasDia.filas[0].tier <= r.comprasDia.filas[r.comprasDia.filas.length - 1].tier, 'Compras del día ordenadas por prioridad');

// Resultados
const res = r.resultados;
check(cerca(res.ingresos, 2250 + 200) && cerca(res.costo, 1600), 'Resultados: ingresos y costo (la venta sin compras no suma costo)');
check(res.ventasSinCosto === 1 && res.meses.length === 12 && res.meses[11].mes === 'Oct 2026', 'Resultados: 12 meses y ventas sin costo');
check(cerca(res.utilOper, 2450 - 1600 - 100), 'Resultados: utilidad operativa');

// Gráfica
const g = calcGrafica('A', historial, r.tablero, cfg);
check(g.length === 6 && g[5].precio === 95 && cerca(g[0].lineaCompra, (595 / 6) * 0.97), 'Gráfica: puntos, promedio y línea de compra');

// Cotización
const lin = calcLineaCotizacion({ sku: 'A', cantidad: 10, descuento: 0.05 }, r.productosMap, r.preciosVenta, r.existencias, cfg);
check(lin.precio === 104.5 && lin.importe === 992.75, 'Cotización: precio 104.50, 10 piezas con 5% = 992.75');
check(lin.aviso.includes('Margen') && lin.aviso.includes('Excede existencia (hay 5, en camino 50)'), 'Cotización: avisa margen bajo y que excede existencia');
const tot = totalesCotizacion([992.75, 100], true, 0.16);
check(tot.subtotal === 1092.75 && tot.iva === 174.84 && tot.total === 1267.59, 'Cotización: subtotal, IVA 16% y total');

// Lista de precios
const lp = calcListaPrecios([{ descripcion: 'Tequila A', precio_con_iva: 110, sku: 'A' }, { descripcion: 'Otra', precio_con_iva: 50 }], r.productosMap, r.preciosVenta, cfg);
check(lp[0].estatus === 'VENDER' && lp[1].estatus === null, 'Lista de precios: compara contra el precio calculado');

// Captura del día
const filasPdf = [
  { articulo: 'A', nombre: 'TEQUILA A 750 ML', unidades: 2, precio: 90, importe: 180.01 },
  { articulo: 'C', nombre: 'VODKA C 750 ML', unidades: null, precio: 80, importe: null },
  { articulo: 'NUEVO1', nombre: 'TEQUILA DON X REPOSADO 700 ML', unidades: 1, precio: 300, importe: 300 },
  { articulo: 'A', nombre: 'TEQUILA A 750 ML', unidades: 1, precio: 90, importe: 90 },
  { articulo: 'B', nombre: 'RON B 700 ML', unidades: 1, precio: 0, importe: 0 },
  { articulo: 'Artículo', nombre: 'Nombre', unidades: null, precio: null },
];
const rev = revisarCaptura(filasPdf, { fecha: '2026-10-07', productos, historial, tablero: r.tablero, cfg, palabras: [{ palabra: 'TEQUILA', categoria: 'Tequila' }], subtotal: 570 });
const est = rev.filas.map((f) => f.estado);
check(JSON.stringify(est) === JSON.stringify(['OK', 'DUDOSO', 'SKU NUEVO', 'DUPLICADO', 'PRECIO INVÁLIDO', 'IGNORAR']), 'Captura: estados OK, DUDOSO, SKU NUEVO, DUPLICADO, PRECIO INVÁLIDO, IGNORAR');
check(cerca(rev.filas[0].neto, 90.005), 'Captura: precio neto = Importe ÷ Unidades');
check(rev.nuevos.length === 1 && rev.nuevos[0].categoria === 'Tequila' && rev.nuevos[0].presentacion_ml === 700, 'Captura: SKU nuevo con categoría y ml sugeridos');
const revYa = revisarCaptura(filasPdf.slice(0, 1), { fecha: '2026-10-06', productos, historial, tablero: r.tablero, cfg, palabras: [] });
check(revYa.filas[0].estado === 'YA CARGADO', 'Captura: precio de esa fecha ya cargado → YA CARGADO');
const carga = armarCarga(rev, { fecha: '2026-10-07', folio: 'X1', altas: rev.nuevos });
check(carga.precios.length === 3 && carga.compras.length === 0, 'Cargar del día: 3 precios (OK, DUDOSO, alta) y ninguna compra (las compras nacen del pedido)');
const cargaSinDudosos = armarCarga(rev, { fecha: '2026-10-07', altas: [], incluirDudosos: false });
check(cargaSinDudosos.precios.length === 1, 'Cargar del día sin dudosos ni altas: 1 precio');
check(sugerirAlta('MOET & CHANDON NECTAR 750 ML', [{ producto: 'MOET & CHANDON ICE 750 ML', categoria: 'Espumoso', marca: 'Moët & Chandon' }], []).marca === 'Moët & Chandon', 'Alta: marca sugerida por las dos primeras palabras');

// Datos reales del v9
const v9 = process.argv[2];
if (v9) {
  const d = JSON.parse(readFileSync(v9, 'utf8'));
  let n = 1;
  for (const t of ['historial', 'compras', 'ventas']) d[t] = d[t].map((x) => ({ id: n++, ...x }));
  const rv = calcularTodo({ ...d, config: { ...cfg, ...d.config } }, { desde: '2026-09-26', hasta: '2026-10-31', gastos: 0 });
  check(rv.tablero.resumen.pocos === 52, 'v9: los 52 productos con POCOS DATOS (un solo día de historial)');
  check(rv.alertas.porSurtir === 52, 'v9: 52 renglones por surtir');
  let exist = 0, camino = 0;
  for (const e of rv.existencias.values()) { exist += e.existencia; camino += e.porSurtir; }
  check(exist === 0 && camino === 775, 'v9: existencia 0 y 775 en camino');
  const s = rv.preciosVenta.resumen;
  console.log('v9 precios de venta:', s, 'compras del día:', rv.comprasDia.resumen);
  const macal = rv.preciosVenta.filas.find((f) => f.sku === 'WHITM1ADC0070-18');
  console.log('v9 Macallan 18:', { costo: macal.costoLista, venta: macal.precioVenta, base: macal.base, estatus: macal.estatus });
  check(s.vender + s.ajustados + s.negados + s.sinDatos === 52, 'v9: todos los productos tienen estatus de venta');
}
console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exitCode = fallas ? 1 : 0;
