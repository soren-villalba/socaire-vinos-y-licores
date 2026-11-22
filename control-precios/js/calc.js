// Lógica de cálculo del control de precios.
// Replica las fórmulas del Excel v9 (Tablero, Precios de venta, Compras del día,
// Registro de compras/ventas con PEPS, Por producto, Resultados, Gráfica, Cotización).
// Funciones puras: reciben los datos y regresan resultados; no tocan la base de datos.
import { existenciasPorUbicacion } from './ubicaciones.js';

export const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const N = (v) => (isNum(v) ? v : 0);
export const round = (v, d = 2) => {
  const f = Math.pow(10, d);
  return Math.round((v + Number.EPSILON * Math.sign(v)) * f) / f;
};

// ---------- Fechas (texto 'YYYY-MM-DD') ----------
export function toISO(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const hoyISO = () => toISO(new Date());
export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
export function diffDays(a, b) {
  // días de a a b (b - a)
  return Math.round((parseISO(b) - parseISO(a)) / 86400000);
}
export function addMonths(iso, n) {
  const d = parseISO(iso);
  return toISO(new Date(d.getFullYear(), d.getMonth() + n, 1));
}

// ---------- Impuestos ----------
export function aplicados(cfg) {
  return {
    iva: cfg.sumar_iva ? N(cfg.iva_tasa) : 0, // Config B16
    ieps: cfg.sumar_ieps ? 1 : 0, // Config B17
  };
}

// IEPS % por grado de alcohol (VLOOKUP aproximado sobre la tabla de tramos)
export function iepsPct(grado, tramos) {
  if (!isNum(grado)) return null;
  const orden = [...tramos].sort((a, b) => a.grado_desde - b.grado_desde);
  let tasa = null;
  for (const t of orden) if (t.grado_desde <= grado) tasa = Number(t.tasa);
  return tasa;
}

// Factor de impuestos de un producto: (1 + IEPS aplicado × IEPS%) × (1 + IVA aplicado)
export function factorImp(prod, cfg, tramos) {
  const ap = aplicados(cfg);
  const pct = prod ? N(iepsPct(prod.grado_alc, tramos)) : 0;
  return (1 + ap.ieps * pct) * (1 + ap.iva);
}

// ---------- Índices ----------
function porSku(rows) {
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.sku)) m.set(r.sku, []);
    m.get(r.sku).push(r);
  }
  return m;
}
const ordenFechaId = (a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id - b.id);

// ---------- Tablero (señal de compra por tendencia) ----------
export function calcTablero(productos, historial, cfg, tramos) {
  const h = porSku(historial);
  const ultimaGlobal = historial.reduce((m, r) => (m === null || r.fecha > m ? r.fecha : m), null);
  const filas = productos.map((p) => {
    const regs = (h.get(p.sku) || []).slice().sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
    const base = { sku: p.sku, producto: p.producto, categoria: p.categoria };
    if (!regs.length) return { ...base, senal: 'SIN DATOS', ultima: null };
    const ultima = regs[regs.length - 1].fecha;
    const promedioDe = (fecha) => {
      const xs = regs.filter((r) => r.fecha === fecha).map((r) => Number(r.precio));
      return xs.reduce((s, x) => s + x, 0) / xs.length;
    };
    const hoy = promedioDe(ultima);
    const previas = regs.filter((r) => r.fecha < ultima);
    const anterior = previas.length ? promedioDe(previas[previas.length - 1].fecha) : null;
    const desde = addDays(ultima, -N(cfg.dias_promedio));
    const ventana = regs.filter((r) => r.fecha > desde).map((r) => Number(r.precio));
    const promedio = ventana.reduce((s, x) => s + x, 0) / ventana.length;
    const vsProm = hoy / promedio - 1;
    const f = factorImp(p, cfg, tramos);
    let senal;
    if (ventana.length < N(cfg.min_registros)) senal = 'POCOS DATOS';
    else if (vsProm <= -cfg.umbral_comprar) senal = 'COMPRAR';
    else if (vsProm >= cfg.umbral_caro) senal = 'CARO - ESPERAR';
    else senal = 'NORMAL';
    return {
      ...base,
      senal,
      costoHoyImp: hoy * f,
      cambioVsAnterior: anterior === null ? null : hoy / anterior - 1,
      vsPromedio: vsProm,
      compraSiBajaDe: promedio * (1 - cfg.umbral_comprar) * f,
      ultima,
      atrasada: ultima < ultimaGlobal,
      precioHoy: hoy,
      precioAnterior: anterior,
      promedio,
      minimo: Math.min(...ventana),
      maximo: Math.max(...ventana),
      registros: ventana.length,
    };
  });
  const cuenta = (s) => filas.filter((f) => f.senal === s).length;
  return {
    filas,
    ultimaGlobal,
    resumen: { comprar: cuenta('COMPRAR'), normal: cuenta('NORMAL'), caros: cuenta('CARO - ESPERAR'), pocos: cuenta('POCOS DATOS'), sinDatos: cuenta('SIN DATOS') },
  };
}

// ---------- Registro de compras (costo y acumulados para PEPS) ----------
export function calcCompras(compras, productosMap, cfg, tramos) {
  const filas = compras.slice().sort(ordenFechaId).map((c) => {
    const prod = productosMap.get(c.sku);
    const costoUnit = prod ? Number(c.precio_lista) * factorImp(prod, cfg, tramos) : null;
    return {
      ...c,
      producto: prod ? prod.producto : 'SKU no existe',
      costoUnit,
      costoTotal: costoUnit === null ? null : Number(c.cantidad) * costoUnit,
      recibida: c.estatus === 'Por surtir' ? 0 : Number(c.cantidad),
      kUnit: N(costoUnit),
    };
  });
  // Acumulado previo / con esta (por SKU, en orden fecha + captura)
  const acum = new Map();
  for (const f of filas) {
    const prev = acum.get(f.sku) || 0;
    f.acumPrevio = prev;
    f.acumCon = prev + f.recibida;
    acum.set(f.sku, f.acumCon);
  }
  return filas;
}

// ---------- Registro de ventas (costo PEPS) ----------
export function calcVentas(ventas, comprasCalc, productosMap) {
  const comprasPorSku = porSku(comprasCalc);
  const previas = new Map();
  return ventas.slice().sort(ordenFechaId).map((v) => {
    const prod = productosMap.get(v.sku);
    const cant = Number(v.cantidad);
    const prev = previas.get(v.sku) || 0;
    previas.set(v.sku, prev + cant);
    const cs = comprasPorSku.get(v.sku) || [];
    const recibidasHastaFecha = cs.filter((c) => c.fecha <= v.fecha).reduce((s, c) => s + c.recibida, 0);
    const ingreso = cant * Number(v.precio_unit);
    let costoTotal = null, sinCompras = false;
    if (recibidasHastaFecha < prev + cant) sinCompras = true;
    else {
      costoTotal = 0;
      for (const c of cs) {
        const ov = Math.min(c.acumCon, prev + cant) - Math.max(c.acumPrevio, prev);
        if (ov > 0) costoTotal += ov * c.kUnit;
      }
    }
    const util = costoTotal === null ? null : ingreso - costoTotal;
    return {
      ...v,
      producto: prod ? prod.producto : 'SKU no existe',
      ingreso,
      unidadesPrevias: prev,
      sinCompras,
      costoUnit: sinCompras ? null : cant > 0 ? costoTotal / cant : null,
      costoTotal,
      utilidad: util,
      margenCosto: util !== null && costoTotal > 0 ? util / costoTotal : null,
      margenVenta: util !== null && ingreso > 0 ? util / ingreso : null,
    };
  });
}

// ---------- Existencias (Catálogo J, P, Q) ----------
export function calcExistencias(productos, compras, ventas, ajustes = []) {
  const m = new Map(productos.map((p) => [p.sku, { existencia: 0, porSurtir: 0 }]));
  for (const c of compras) {
    const e = m.get(c.sku);
    if (!e) continue;
    if (c.estatus === 'Por surtir') e.porSurtir += Number(c.cantidad);
    else e.existencia += Number(c.cantidad);
  }
  for (const v of ventas) {
    const e = m.get(v.sku);
    if (e) e.existencia -= Number(v.cantidad);
  }
  // Ajustes de inventario (conteos, mermas, muestras): cantidad con signo, en botellas.
  for (const a of ajustes) {
    const e = m.get(a.sku);
    if (e) e.existencia += Number(a.cantidad);
  }
  for (const e of m.values()) e.conCamino = e.existencia + e.porSurtir;
  return m;
}

// ---------- Último precio de venta (Por producto P y Q, de todo el historial de ventas) ----------
function ultimaVenta(ventasSku) {
  const pos = ventasSku.filter((v) => Number(v.precio_unit) > 0);
  if (!pos.length) return { fecha: null, precio: null };
  const fecha = pos.reduce((m, v) => (v.fecha > m ? v.fecha : m), pos[0].fecha);
  const xs = pos.filter((v) => v.fecha === fecha).map((v) => Number(v.precio_unit));
  return { fecha, precio: xs.reduce((s, x) => s + x, 0) / xs.length };
}

// ---------- Precios de venta (¿sigo siendo competitivo?) ----------
export function calcPreciosVenta(productos, tablero, ventas, cfg, tramos) {
  const ap = aplicados(cfg);
  const tb = new Map(tablero.filas.map((f) => [f.sku, f]));
  const vs = porSku(ventas);
  const filas = productos.map((p) => {
    const t = tb.get(p.sku) || {};
    const f = factorImp(p, cfg, tramos);
    const costoLista = isNum(t.precioHoy) ? t.precioHoy : null;
    const costoTotal = costoLista === null ? null : costoLista * f;
    const precioVenta = costoTotal === null ? null : costoTotal * (1 + cfg.margen);
    const uv = ultimaVenta(vs.get(p.sku) || []);
    let base = null, origen = null;
    // Un precio de referencia fijado después de la última venta manda (botón "Usar precio sugerido").
    const refNueva = N(Number(p.precio_ref_con_iva)) > 0 && p.fecha_ref && uv.fecha && p.fecha_ref > uv.fecha;
    if (isNum(uv.precio) && !refNueva) { base = uv.precio; origen = 'Última venta registrada'; }
    else if (N(Number(p.precio_ref_con_iva)) > 0) { base = (Number(p.precio_ref_con_iva) / (1 + Number(cfg.iva_tasa))) * (1 + ap.iva); origen = refNueva ? 'Precio fijado el ' + p.fecha_ref.split('-').reverse().join('/') : 'Precio de referencia que capturaste en el Catálogo'; }
    else if (isNum(t.precioAnterior)) { base = t.precioAnterior * f * (1 + cfg.margen); origen = 'Estimado: costo anterior + tu margen'; }
    let estatus;
    if (precioVenta === null || base === null) estatus = 'SIN DATOS';
    else if (round(precioVenta, 2) > round(base * (1 + cfg.tolerancia), 2)) estatus = 'NEGADO';
    else if (round(precioVenta, 2) > round(base, 2)) estatus = 'AJUSTADO';
    else estatus = 'VENDER';
    const ok = precioVenta !== null && base !== null;
    const costoMax = base === null ? null : base / (f * (1 + cfg.margen));
    return {
      sku: p.sku, producto: p.producto, estatus, costoLista, costoTotal, precioVenta, base, origen,
      difPesos: ok ? precioVenta - base : null,
      difPct: ok && base !== 0 ? precioVenta / base - 1 : null,
      margenReal: costoTotal !== null && base !== null && costoTotal !== 0 ? base / costoTotal - 1 : null,
      costoMax,
      bajaNecesaria: costoLista !== null && costoMax !== null && costoLista !== 0 ? costoMax / costoLista - 1 : null,
      senal: t.senal || 'SIN DATOS',
      ultimaVentaFecha: uv.fecha,
      ultimaVentaPrecio: uv.precio,
    };
  });
  const cuenta = (s) => filas.filter((f) => f.estatus === s).length;
  return { filas, resumen: { vender: cuenta('VENDER'), ajustados: cuenta('AJUSTADO'), negados: cuenta('NEGADO'), sinDatos: cuenta('SIN DATOS') } };
}

// ---------- Compras del día (qué comprar y cuánto) ----------
export const PRIORIDADES = ['COMPRAR YA', 'REVISAR PRECIO DE VENTA', 'REPONER (bajo mínimo)', 'REPONER MÍNIMO (precio caro)'];
export function calcComprasDia(productos, tablero, preciosVenta, existencias) {
  const tb = new Map(tablero.filas.map((f) => [f.sku, f]));
  const pv = new Map(preciosVenta.filas.map((f) => [f.sku, f]));
  const cand = [];
  productos.forEach((p, idx) => {
    const t = tb.get(p.sku) || {};
    const v = pv.get(p.sku) || {};
    const ex = existencias.get(p.sku) || { conCamino: 0 };
    const q = ex.conCamino;
    const min = isNum(p.stock_min) ? Number(p.stock_min) : null;
    const max = isNum(p.stock_max) ? Number(p.stock_max) : null;
    let tier = null;
    if (t.senal === 'COMPRAR') {
      if (!(max !== null && q >= max)) tier = v.estatus === 'NEGADO' ? 2 : 1;
    } else if (min !== null && N(t.precioHoy) > 0 && q < min) {
      tier = t.senal === 'CARO - ESPERAR' ? 4 : 3;
    }
    if (tier === null) return;
    const score = [400, 300, 200, 100][tier - 1]
      + (tier <= 2 ? -N(t.vsPromedio) * 100 : ((min - q) / Math.max(min, 1)) * 10)
      + (1000 - idx) / 1e6;
    const objetivo = [max, max, max !== null ? max : min, min][tier - 1];
    const cantidad = objetivo === null ? null : Math.max(0, objetivo - q);
    cand.push({
      sku: p.sku, producto: p.producto, tier, prioridad: PRIORIDADES[tier - 1], score,
      costoLista: v.costoLista ?? null, vsPromedio: isNum(t.vsPromedio) ? t.vsPromedio : null,
      precioVenta: v.precioVenta ?? null, base: v.base ?? null, estatusVenta: v.estatus,
      conCamino: q, min, max, cantidad,
      inversion: cantidad === null || !isNum(v.costoTotal) ? null : cantidad * v.costoTotal,
    });
  });
  cand.sort((a, b) => b.score - a.score);
  return {
    filas: cand,
    resumen: {
      comprarYa: cand.filter((c) => c.tier === 1).length,
      revisar: cand.filter((c) => c.tier === 2).length,
      reponer: cand.filter((c) => c.tier >= 3).length,
      inversion: cand.reduce((s, c) => s + N(c.inversion), 0),
    },
  };
}

// ---------- Por producto (periodo) ----------
export function calcPorProducto(productos, ventasCalc, comprasCalc, existencias, desde, hasta, cfg) {
  const vs = porSku(ventasCalc);
  const cs = porSku(comprasCalc);
  const dias = diffDays(desde, hasta) + 1;
  const filas = productos.map((p) => {
    const todas = vs.get(p.sku) || [];
    const per = todas.filter((v) => v.fecha >= desde && v.fecha <= hasta);
    const botellas = per.reduce((s, v) => s + Number(v.cantidad), 0);
    const ingresos = per.reduce((s, v) => s + v.ingreso, 0);
    const costo = per.reduce((s, v) => s + N(v.costoTotal), 0);
    const utilidad = ingresos - costo;
    const mCosto = costo > 0 ? utilidad / costo : null;
    const vendidasTotal = todas.reduce((s, v) => s + Number(v.cantidad), 0);
    let valorInv = 0;
    for (const c of cs.get(p.sku) || []) {
      const rest = c.acumCon - Math.max(c.acumPrevio, vendidasTotal);
      if (rest > 0) valorInv += rest * c.kUnit;
    }
    const existencia = (existencias.get(p.sku) || { existencia: 0 }).existencia;
    const uv = ultimaVenta(todas);
    return {
      sku: p.sku, producto: p.producto, categoria: p.categoria, botellas, ingresos, costo, utilidad,
      margenCosto: mCosto,
      margenVenta: ingresos > 0 ? utilidad / ingresos : null,
      vsObjetivo: mCosto === null ? null : mCosto - cfg.margen,
      existencia,
      costoUnitInv: existencia > 0 ? valorInv / existencia : null,
      valorInv,
      diasInv: botellas > 0 ? Math.max(existencia, 0) / (botellas / dias) : null,
      ultimaVenta: uv.fecha, ultimoPrecio: uv.precio,
      estatusMargen: mCosto === null ? null : round(mCosto, 4) < round(cfg.margen, 4) ? 'BAJO OBJETIVO' : 'OK',
    };
  });
  const totalUtil = filas.reduce((s, f) => s + f.utilidad, 0);
  for (const f of filas) f.pctUtilidad = totalUtil !== 0 ? f.utilidad / totalUtil : null;
  return filas;
}

// ---------- Resultados ----------
export function calcResultados({ productos, categorias, porProducto, ventasCalc, comprasCalc, existencias, desde, hasta, gastos, cfg }) {
  const sum = (xs, k) => xs.reduce((s, x) => s + N(x[k]), 0);
  const ingresos = sum(porProducto, 'ingresos');
  const costo = sum(porProducto, 'costo');
  const utilBruta = ingresos - costo;
  const margenCosto = costo > 0 ? utilBruta / costo : null;
  const margenVenta = ingresos > 0 ? utilBruta / ingresos : null;
  const utilOper = utilBruta - N(gastos);
  const puntoEq = margenVenta !== null && margenVenta > 0 ? N(gastos) / margenVenta : null;
  const valorInv = sum(porProducto, 'valorInv');
  const rotacion = valorInv > 0 ? costo / valorInv : null;
  const botellas = sum(porProducto, 'botellas');
  const comprasPeriodo = comprasCalc.filter((c) => c.fecha >= desde && c.fecha <= hasta).reduce((s, c) => s + N(c.costoTotal), 0);
  let existenciaTotal = 0;
  for (const p of productos) existenciaTotal += (existencias.get(p.sku) || { existencia: 0 }).existencia;

  // 12 meses que terminan en el mes de "hasta"
  const inicioMesHasta = hasta.slice(0, 7) + '-01';
  const meses = [];
  for (let i = -11; i <= 0; i++) {
    const ini = addMonths(inicioMesHasta, i);
    const fin = addMonths(inicioMesHasta, i + 1);
    const vv = ventasCalc.filter((v) => v.fecha >= ini && v.fecha < fin);
    const ing = sum(vv, 'ingreso'), cos = sum(vv, 'costoTotal'), ut = ing - cos;
    const d = parseISO(ini);
    meses.push({ mes: `${MESES[d.getMonth()]} ${d.getFullYear()}`, ingresos: ing, costo: cos, utilidad: ut, margenCosto: cos > 0 ? ut / cos : null, margenVenta: ing > 0 ? ut / ing : null });
  }
  const totMeses = { ingresos: sum(meses, 'ingresos'), costo: sum(meses, 'costo') };
  totMeses.utilidad = totMeses.ingresos - totMeses.costo;
  totMeses.margenCosto = totMeses.costo > 0 ? totMeses.utilidad / totMeses.costo : null;
  totMeses.margenVenta = totMeses.ingresos > 0 ? totMeses.utilidad / totMeses.ingresos : null;

  // Por categoría
  const cats = categorias.map((c) => {
    const xs = porProducto.filter((f) => f.categoria === c);
    const ing = sum(xs, 'ingresos'), cos = sum(xs, 'costo'), ut = ing - cos;
    return { categoria: c, ingresos: ing, costo: cos, utilidad: ut, margenCosto: cos > 0 ? ut / cos : null, margenVenta: ing > 0 ? ut / ing : null };
  });
  const totCat = { ingresos: sum(cats, 'ingresos'), costo: sum(cats, 'costo') };
  totCat.utilidad = totCat.ingresos - totCat.costo;
  for (const c of cats) c.pctUtilidad = totCat.utilidad !== 0 ? c.utilidad / totCat.utilidad : null;
  totCat.margenCosto = totCat.costo > 0 ? totCat.utilidad / totCat.costo : null;
  totCat.margenVenta = totCat.ingresos > 0 ? totCat.utilidad / totCat.ingresos : null;

  const conVentas = porProducto.map((f, i) => ({ ...f, i })).filter((f) => f.botellas > 0);
  const top = conVentas.slice().sort((a, b) => b.utilidad - a.utilidad || a.i - b.i).slice(0, 10);
  const peores = conVentas.filter((f) => f.margenCosto !== null).sort((a, b) => a.margenCosto - b.margenCosto || a.i - b.i).slice(0, 5);

  return {
    ingresos, costo, utilBruta, margenCosto,
    cumpleObjetivo: margenCosto === null ? null : round(margenCosto, 4) >= round(cfg.margen, 4),
    margenVenta, gastos: N(gastos), utilOper,
    margenOper: ingresos > 0 ? utilOper / ingresos : null,
    puntoEq, cobertura: puntoEq ? ingresos / puntoEq : null,
    valorInv, existenciaTotal, comprasPeriodo, rotacion,
    diasInv: rotacion ? (diffDays(desde, hasta) + 1) / rotacion : null,
    botellas,
    precioPromedio: botellas > 0 ? ingresos / botellas : null,
    utilPorBotella: botellas > 0 ? utilBruta / botellas : null,
    bajoObjetivo: porProducto.filter((f) => f.estatusMargen === 'BAJO OBJETIVO').length,
    ventasSinCosto: ventasCalc.filter((v) => v.sinCompras).length,
    meses, totMeses, cats, totCat,
    sinCategoria: Math.abs(totCat.ingresos - ingresos) > 0.005 || Math.abs(totCat.costo - costo) > 0.005,
    top, peores,
  };
}

// ---------- Gráfica (últimos 30 registros de un SKU) ----------
export function calcGrafica(sku, historial, tablero, cfg) {
  const t = tablero.filas.find((f) => f.sku === sku);
  const fechas = [...new Set(historial.filter((r) => r.sku === sku).map((r) => r.fecha))].sort().slice(-30);
  return fechas.map((fecha) => {
    const xs = historial.filter((r) => r.sku === sku && r.fecha === fecha).map((r) => Number(r.precio));
    const promedio = t && isNum(t.promedio) ? t.promedio : null;
    return { fecha, precio: xs.reduce((s, x) => s + x, 0) / xs.length, promedio, lineaCompra: promedio === null ? null : promedio * (1 - cfg.umbral_comprar) };
  });
}

// ---------- Lista de precios (tu lista anterior vs. precio calculado hoy) ----------
export function calcListaPrecios(lista, productosMap, preciosVenta, cfg) {
  const pv = new Map(preciosVenta.filas.map((f) => [f.sku, f]));
  return lista.map((r) => {
    if (!r.sku) return { ...r, productoCat: null, calculado: null, vsLista: null, estatus: null };
    const prod = productosMap.get(r.sku);
    const calc = prod && pv.get(r.sku) ? pv.get(r.sku).precioVenta : null;
    const e = isNum(r.precio_con_iva) ? Number(r.precio_con_iva) : null;
    const vsLista = isNum(calc) && e !== null && e > 0 ? calc / e - 1 : null;
    let estatus = null;
    if (vsLista !== null) estatus = round(calc, 2) > round(e * (1 + cfg.tolerancia), 2) ? 'NEGADO' : round(calc, 2) > round(e, 2) ? 'AJUSTADO' : 'VENDER';
    return { ...r, productoCat: prod ? prod.producto : 'SKU no existe', calculado: calc, vsLista, estatus };
  });
}

// ---------- Cotización ----------
// item: { sku, cantidad, descuento, precio_manual (bool), precio_unit (si es manual) }
export function calcLineaCotizacion(item, productosMap, preciosVenta, existencias, cfg) {
  const ap = aplicados(cfg);
  const prod = item.sku ? productosMap.get(item.sku) : null;
  const pv = item.sku ? preciosVenta.filas.find((f) => f.sku === item.sku) : null;
  let precio = null;
  if (item.precio_manual && isNum(item.precio_unit)) precio = item.precio_unit;
  else if (pv && isNum(pv.precioVenta)) precio = round(pv.precioVenta / (1 + ap.iva), 2);
  const cant = isNum(item.cantidad) ? item.cantidad : null;
  const desc = N(item.descuento);
  const importe = precio === null || cant === null ? null : round(cant * precio * (1 - desc), 2);
  const ex = item.sku ? existencias.get(item.sku) : null;
  const costoSinIva = pv && isNum(pv.costoTotal) ? pv.costoTotal / (1 + ap.iva) : null;
  const margen = precio !== null && costoSinIva ? (precio * (1 - desc)) / costoSinIva - 1 : null;
  let aviso = 'OK';
  if (!prod && item.sku) aviso = 'Producto no está en el catálogo';
  else if (precio === null) aviso = 'SIN PRECIO: captura precio manual';
  else {
    const partes = [];
    if (margen !== null && margen < cfg.margen - 0.0001) partes.push(`Margen ${(margen * 100).toFixed(1)}% bajo objetivo.`);
    if (cant !== null && ex && cant > ex.existencia) partes.push(`Excede existencia (hay ${ex.existencia}, en camino ${ex.porSurtir})`);
    if (partes.length) aviso = partes.join(' ');
  }
  return { precio, importe, existencia: ex ? ex.existencia : null, porSurtir: ex ? ex.porSurtir : null, costoSinIva, margen, aviso, marca: prod ? prod.marca : item.marca, producto: prod ? prod.producto : item.producto };
}
export function totalesCotizacion(importes, sumarIva, ivaTasa) {
  const subtotal = round(importes.reduce((s, x) => s + N(x), 0), 2);
  const iva = sumarIva ? round(subtotal * ivaTasa, 2) : 0;
  return { subtotal, iva, total: round(subtotal + iva, 2) };
}

// ---------- Todo junto ----------
export function calcularTodo(db, opciones = {}) {
  const { productos, historial, compras, ventas, config: cfg, ieps_tramos: tramos } = db;
  const productosMap = new Map(productos.map((p) => [p.sku, p]));
  const tablero = calcTablero(productos, historial, cfg, tramos);
  const comprasCalc = calcCompras(compras, productosMap, cfg, tramos);
  const ventasCalc = calcVentas(ventas, comprasCalc, productosMap);
  const existencias = calcExistencias(productos, compras, ventas, db.ajustes || []);
  const preciosVenta = calcPreciosVenta(productos, tablero, ventas, cfg, tramos);
  const comprasDia = calcComprasDia(productos, tablero, preciosVenta, existencias);
  const desde = opciones.desde, hasta = opciones.hasta;
  let porProducto = null, resultados = null;
  if (desde && hasta) {
    porProducto = calcPorProducto(productos, ventasCalc, comprasCalc, existencias, desde, hasta, cfg);
    resultados = calcResultados({ productos, categorias: db.categorias.map((c) => c.nombre), porProducto, ventasCalc, comprasCalc, existencias, desde, hasta, gastos: opciones.gastos, cfg });
  }
  const ap = aplicados(cfg);
  const sinGrado = productos.filter((p) => !isNum(p.grado_alc)).length;
  const alertas = {
    ieps: ap.ieps === 1 && sinGrado > 0 ? `ATENCIÓN: IEPS activo y faltan ${sinGrado} grados alcohólicos en el Catálogo: ese IEPS se calcula en 0` : 'OK',
    porSurtir: compras.filter((c) => c.estatus === 'Por surtir').length,
  };
  const listaPrecios = calcListaPrecios(db.lista_precios || [], productosMap, preciosVenta, cfg);
  const porUbicacion = existenciasPorUbicacion(db);
  return { productosMap, tablero, comprasCalc, ventasCalc, existencias, porUbicacion, preciosVenta, comprasDia, porProducto, resultados, alertas, listaPrecios };
}
