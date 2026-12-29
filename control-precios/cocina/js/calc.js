// Cálculo semanal de cocina. Funciones puras: se prueban en ../../tests/cocina-calc.test.mjs. Mismas fórmulas que la hoja "Base"
// del Excel de cocina:
//   teórico    = inicial + entradas − merma − (cocido + crudos, si no cuentan como existencia) − venta ÷ factor
//   diferencia = existencia al cierre − teórico        (negativa = faltante)
//   %          = diferencia ÷ (inicial + entradas)     dentro de la tolerancia = OK
// Una semana va de lunes a domingo y pertenece al mes en que termina.

export const round = (v, d = 3) => { const m = 10 ** d; return Math.sign(v) * Math.round(Math.abs(v) * m + 1e-7) / m; };
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ---------- Fechas (texto AAAA-MM-DD, sin zona horaria) ----------
const aUTC = (iso) => new Date(iso + 'T00:00:00Z');
const aISO = (d) => d.toISOString().slice(0, 10);
export const masDias = (iso, n) => { const d = aUTC(iso); d.setUTCDate(d.getUTCDate() + n); return aISO(d); };
export const lunesDe = (iso) => masDias(iso, -((aUTC(iso).getUTCDay() + 6) % 7));
export const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const mesDe = (lunes) => masDias(lunes, 6).slice(0, 7);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const fechaCorta = (iso) => `${Number(iso.slice(8, 10))} ${MESES[Number(iso.slice(5, 7)) - 1]}`;
export const nombreSemana = (lunes) => `${fechaCorta(lunes)} al ${fechaCorta(masDias(lunes, 6))} ${masDias(lunes, 6).slice(0, 4)}`;
export const nombreMes = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

// ---------- Vigencias: recetas y precios ----------
/** La versión que manda en esa semana: la más reciente con desde ≤ lunes. */
export function vigente(versiones, lunes) {
  let r = null;
  for (const v of versiones || []) if (v.desde <= lunes && (!r || v.desde > r.desde)) r = v;
  return r;
}
/** Primera semana a la que puede aplicar un cambio: nunca una cerrada. */
export function primeraEditable(semanas, hoy = hoyISO()) {
  const abiertas = semanas.filter((s) => s.estado === 'abierta').map((s) => s.lunes).sort();
  if (abiertas.length) return abiertas[0];
  const ultima = semanas.map((s) => s.lunes).sort().pop();
  const actual = lunesDe(hoy);
  return ultima && ultima >= actual ? masDias(ultima, 7) : actual;
}

/** g → kg, ml → litro; piezas igual. */
export const aInventario = (cantidad, unidad) => (unidad === 'pza' ? cantidad : cantidad / 1000);
export const agrupar = (filas, k) => { const m = new Map(); for (const f of filas || []) { if (!m.has(f[k])) m.set(f[k], []); m.get(f[k]).push(f); } return m; };

/**
 * Ventas × receta vigente. Regresa { capturada, porInsumo: Map(insumo_id → cantidad), conReceta: Set, sinReceta: [{ platillo, cantidad }] }.
 * conReceta: insumos que aparecen en alguna receta vigente (si no se vendió nada, su venta es 0 y no "falta").
 */
export function ventaPorInsumo({ ventas, platillos, recetas }, lunes) {
  const versiones = agrupar(recetas, 'platillo_id');
  const porInsumo = new Map(), conReceta = new Set(), sinReceta = [], vendido = new Map(ventas.map((v) => [v.platillo_id, v.cantidad]));
  for (const p of platillos) {
    const r = vigente(versiones.get(p.id), lunes), n = vendido.get(p.id);
    if (!r) { if (n) sinReceta.push({ platillo: p, cantidad: n }); continue; }
    for (const i of r.items) {
      conReceta.add(i.insumo_id);
      if (n) porInsumo.set(i.insumo_id, round((porInsumo.get(i.insumo_id) || 0) + round(n * aInventario(i.cantidad, i.unidad))));
    }
  }
  return { capturada: ventas.length > 0, porInsumo, conReceta, sinReceta: sinReceta.sort((a, b) => b.cantidad - a.cantidad) };
}

/** Un insumo en una semana. null = no capturado. */
export function evaluar({ inicial, entrada, merma, cocido, crudos, venta, final, controlar = true, factor = 1, tolerancia = 0.03, cocidoExiste = false }) {
  const extra = (num(cocido) || 0) + (num(crudos) || 0);
  const teorico = num(inicial) === null || num(venta) === null ? null
    : round(inicial + (num(entrada) || 0) - (num(merma) || 0) - (cocidoExiste ? 0 : extra) - venta / (factor || 1));
  const existencia = num(final) === null ? null : round(final + (cocidoExiste ? extra : 0));
  const dif = !controlar || teorico === null || existencia === null ? null : round(existencia - teorico);
  const mov = (num(inicial) || 0) + (num(entrada) || 0);
  const pct = dif === null ? null : mov === 0 ? 0 : dif / mov;
  const estado = !controlar ? 'SIN CONTROL' : num(inicial) === null ? 'SIN INICIAL' : num(venta) === null && num(final) === null ? 'SEMANA ABIERTA'
    : num(venta) === null ? 'FALTA VENTA' : num(final) === null ? 'FALTA FINAL' : Math.abs(pct) <= tolerancia ? 'OK' : dif < 0 ? 'FALTANTE' : 'SOBRANTE';
  return { teorico, existencia, dif, pct, estado };
}
export const EVALUADO = new Set(['OK', 'FALTANTE', 'SOBRANTE']);

/** Inicial de cada insumo: lo corregido a mano o, si no, el cierre de la semana anterior. */
export function iniciales(db, semana) {
  const ant = db.semanas.find((s) => s.lunes === masDias(semana.lunes, -7));
  const de = (id) => new Map(db.conteos.filter((c) => c.semana_id === id).map((c) => [c.insumo_id, c]));
  const antes = ant ? de(ant.id) : new Map(), ahora = de(semana.id);
  return new Map(db.insumos.map((i) => {
    const a = antes.get(i.id), c = ahora.get(i.id);
    const cadena = a && num(a.final) !== null ? round(a.final + (db.cocina.cocido_existe ? (a.cocido || 0) + (a.crudos || 0) : 0)) : null;
    const manual = c ? num(c.inicial) : null;
    return [i.id, { cadena, manual, inicial: manual ?? cadena, corregido: manual !== null && cadena !== null && Math.abs(manual - cadena) > 0.0005 }];
  }));
}
export function sumarMovimientos(db, semanaId) {
  const m = new Map();
  for (const x of db.movimientos) {
    if (x.semana_id !== semanaId) continue;
    if (!m.has(x.insumo_id)) m.set(x.insumo_id, { entrada: 0, merma: 0 });
    const f = m.get(x.insumo_id); f[x.tipo] = round(f[x.tipo] + x.cantidad, 4);
  }
  return m;
}

/** Dinero de un renglón; null si el insumo no tiene precio. */
export function dinero(f) {
  const c = num(f.costo);
  const de = (v) => (c === null ? null : round(v * c, 2));
  const falt = EVALUADO.has(f.estado) ? Math.max(0, -(f.dif || 0)) : 0, sob = EVALUADO.has(f.estado) ? Math.max(0, f.dif || 0) : 0;
  return { faltante: falt, sobrante: sob, $faltante: de(falt), $sobrante: de(sob), $merma: de(f.merma || 0) };
}

/** Renglones de una semana: { filas, sinReceta, ventasCapturadas }. Cerrada = la foto guardada; abierta = calculada al momento. */
export function evaluarSemana(db, semana) {
  const insumo = new Map(db.insumos.map((i) => [i.id, i]));
  const armar = (f) => ({ ...f, insumo: insumo.get(f.insumo_id), ...dinero(f) });
  if (semana.estado === 'cerrada') return { filas: db.cierres.filter((c) => c.semana_id === semana.id && insumo.has(c.insumo_id)).map(armar).sort((a, b) => a.insumo.orden - b.insumo.orden || a.insumo_id - b.insumo_id), sinReceta: [], ventasCapturadas: true };
  const v = ventaPorInsumo({ ventas: db.ventas.filter((x) => x.semana_id === semana.id), platillos: db.platillos, recetas: db.recetas }, semana.lunes);
  const ini = iniciales(db, semana), mov = sumarMovimientos(db, semana.id), precios = agrupar(db.precios, 'insumo_id');
  const conteo = new Map(db.conteos.filter((c) => c.semana_id === semana.id).map((c) => [c.insumo_id, c]));
  const filas = db.insumos.filter((i) => i.activo || mov.has(i.id) || conteo.has(i.id)).map((i) => {
    const c = conteo.get(i.id) || {}, m = mov.get(i.id) || { entrada: 0, merma: 0 }, x = ini.get(i.id);
    const base = { insumo_id: i.id, inicial: x.inicial, entrada: m.entrada, merma: m.merma, cocido: num(c.cocido), crudos: num(c.crudos), final: num(c.final),
      venta: !v.capturada || !v.conReceta.has(i.id) ? null : v.porInsumo.get(i.id) || 0, tolerancia: i.tolerancia, costo: vigente(precios.get(i.id), semana.lunes)?.costo ?? null };
    const e = evaluar({ ...base, controlar: i.controlar, factor: i.factor, cocidoExiste: db.cocina.cocido_existe });
    if (e.estado === 'FALTA VENTA' && v.capturada) e.estado = 'SIN RECETA';
    return armar({ ...base, ...e, corregido: x.corregido, cadena: x.cadena });
  });
  return { filas, sinReceta: v.sinReceta, ventasCapturadas: v.capturada };
}
const COLUMNAS_CIERRE = ['insumo_id', 'inicial', 'entrada', 'merma', 'cocido', 'crudos', 'venta', 'final', 'teorico', 'existencia', 'dif', 'pct', 'tolerancia', 'costo', 'estado'];
export const paraCerrar = (filas) => filas.map((f) => Object.fromEntries(COLUMNAS_CIERRE.map((k) => [k, f[k] ?? null])));

/** Suma de varias semanas por insumo, con los mayores faltantes primero (por dinero; los que no tienen precio, por % después). */
export function resumen(filas) {
  const m = new Map();
  for (const f of filas) {
    if (!m.has(f.insumo_id)) m.set(f.insumo_id, { insumo: f.insumo, insumo_id: f.insumo_id, faltante: 0, sobrante: 0, merma: 0, mov: 0, evaluadas: 0, fuera: 0, sinPrecio: 0, $faltante: 0, $sobrante: 0, $merma: 0 });
    const r = m.get(f.insumo_id);
    r.merma += f.merma || 0; r.$merma += f.$merma || 0;
    if (f.costo === null && (f.faltante || f.sobrante || f.merma)) r.sinPrecio++;
    if (!EVALUADO.has(f.estado)) continue;
    r.evaluadas++; if (f.estado !== 'OK') r.fuera++;
    r.mov += (f.inicial || 0) + (f.entrada || 0);
    r.faltante += f.faltante; r.sobrante += f.sobrante; r.$faltante += f.$faltante || 0; r.$sobrante += f.$sobrante || 0;
  }
  return [...m.values()].map((r) => ({ ...r, neto: r.sobrante - r.faltante, pctFaltante: r.mov ? r.faltante / r.mov : 0 }))
    .sort((a, b) => b.$faltante - a.$faltante || b.pctFaltante - a.pctFaltante);
}
export function totales(filas) {
  const n = (e) => filas.filter((f) => f.estado === e).length, s = (k) => filas.reduce((a, f) => a + (f[k] || 0), 0);
  const ok = n('OK'), faltantes = n('FALTANTE'), sobrantes = n('SOBRANTE'), ev = ok + faltantes + sobrantes;
  return { ok, faltantes, sobrantes, evaluados: ev, pctOk: ev ? ok / ev : null, $faltante: s('$faltante'), $sobrante: s('$sobrante'), $merma: s('$merma'),
    sinPrecio: new Set(filas.filter((f) => f.costo === null && (f.faltante || f.merma)).map((f) => f.insumo_id)).size };
}

/** Costo de una receta con los precios vigentes esa semana. faltan: insumos sin precio (el costo queda incompleto). */
export function costear(items, precios, insumos, lunes) {
  const porInsumo = precios instanceof Map ? precios : agrupar(precios, 'insumo_id'), ins = new Map(insumos.map((i) => [i.id, i]));
  const partes = items.map((i) => {
    const p = vigente(porInsumo.get(i.insumo_id), lunes), f = ins.get(i.insumo_id)?.factor || 1;
    return { ...i, insumo: ins.get(i.insumo_id), precio: p ? p.costo : null, costo: p && num(i.cantidad) !== null ? aInventario(i.cantidad, i.unidad) / f * p.costo : null };
  });
  return { partes, costo: partes.reduce((a, p) => a + (p.costo || 0), 0), faltan: partes.filter((p) => p.costo === null).map((p) => p.insumo?.nombre) };
}

/**
 * Aviso de captura rara. Solo usa lo que el operador ya sabe (inicial, entradas y su propio número): nunca lo que debería quedar.
 */
export function avisoConteo({ final, inicial, entrada, unidad }) {
  if (num(final) === null) return null;
  const habia = (inicial || 0) + (entrada || 0);
  if (num(inicial) === null || final <= habia * 1.02 + 0.05) return null;
  return unidad !== 'PZA' && final > Math.max(50, habia * 20) ? '¿Lo escribiste en gramos? Va en ' + (unidad === 'KG' ? 'kilos' : 'litros') + '.' : 'Es más de lo que había más lo que entró. Revisa el conteo o si falta una entrada.';
}

// ---------- Captura en tabla ----------
/** Lee lo escrito en una celda. Acepta sumas (12+8) y, en entradas y merma, +8 para agregar a lo que ya había. */
export function leerCelda(t, previo, acumula) {
  let x = String(t).replace(/[$\s]/g, ''); if (!x) return null;
  x = x.replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2').replace(/,/g, '');
  const mas = x[0] === '+'; if (mas) x = x.slice(1);
  const ps = x.split('+'); if ((mas && !acumula) || ps.some((p) => !/^(\d+\.?\d*|\.\d+)$/.test(p))) return NaN;
  return round(ps.reduce((a, p) => a + Number(p), mas ? previo || 0 : 0));
}
