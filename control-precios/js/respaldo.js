// Importación y respaldo.
// - leerExcelV9: toma el libro Control_Precios_Vinos_Licores (v9, .xlsx o .xlsm) y lo convierte a datos.
// - armarRespaldo / leerRespaldo: un Excel con todas las tablas, que se puede volver a importar.
// Recibe la librería XLSX (SheetJS) como parámetro para poder probarse fuera del navegador.

const TABLAS = ['productos', 'historial', 'compras', 'ventas', 'lista_precios', 'cotizaciones', 'cotizacion_items', 'ieps_tramos', 'categorias', 'palabras_categoria', 'codigos', 'ajustes', 'botellas', 'bitacora_botellas', 'ubicaciones', 'traspasos', 'traspaso_items', 'traspaso_unidades'];
// Hojas que respaldos viejos no traen: si faltan, la restauración no toca esa parte de la base.
const OPCIONALES = ['codigos', 'ajustes', 'botellas', 'bitacora_botellas', 'ubicaciones', 'traspasos', 'traspaso_items', 'traspaso_unidades'];
// Las ubicaciones van por NOMBRE (no por número) para que el respaldo se pueda restaurar en otra base.
const CAMPOS = {
  productos: ['sku', 'producto', 'categoria', 'marca', 'presentacion_ml', 'grado_alc', 'precio_ref_con_iva', 'fecha_ref', 'stock_min', 'stock_max', 'notas', 'codigo_proveedor', 'palabra_distintiva'],
  historial: ['fecha', 'sku', 'precio'],
  compras: ['fecha', 'sku', 'cantidad', 'precio_lista', 'proveedor_factura', 'estatus', 'ubicacion'],
  ventas: ['id', 'fecha', 'sku', 'cantidad', 'precio_unit', 'cliente_folio', 'ubicacion'], // id: las botellas vendidas apuntan a él
  ubicaciones: ['nombre', 'principal', 'activa', 'orden'],
  traspasos: ['folio', 'fecha', 'origen', 'destino', 'estatus', 'nota', 'fecha_recibido', 'nota_recibo'],
  traspaso_items: ['folio', 'sku', 'cantidad', 'cantidad_recibida', 'costo_unit', 'precio_unit'],
  traspaso_unidades: ['folio', 'serie', 'sku', 'recibida'], // botellas con código que viajan en un traspaso
  lista_precios: ['grupo', 'descripcion', 'tipo', 'precio_sin_iva', 'precio_con_iva', 'sku', 'enlace'],
  cotizaciones: ['folio', 'fecha', 'cliente', 'contacto', 'entrega', 'forma_pago', 'vigencia_dias', 'sumar_iva', 'iva_tasa', 'notas'],
  cotizacion_items: ['folio', 'orden', 'sku', 'producto', 'marca', 'cantidad', 'precio_unit', 'descuento', 'precio_manual'],
  ieps_tramos: ['grado_desde', 'tasa', 'rango'],
  categorias: ['nombre', 'orden'],
  palabras_categoria: ['palabra', 'categoria', 'orden'],
  codigos: ['sku', 'codigo', 'tipo', 'unidades'],
  ajustes: ['fecha', 'sku', 'cantidad', 'tipo', 'motivo', 'lote', 'ubicacion'],
  botellas: ['id', 'serie', 'sku', 'estado', 'fecha_alta', 'folio_compra', 'lote', 'impresa', 'fecha_venta', 'cliente_folio', 'precio_venta', 'venta_id', 'nota', 'creado', 'ubicacion'],
  bitacora_botellas: ['id', 'unidad_id', 'serie', 'sku', 'tipo', 'fecha', 'creado', 'usuario', 'desde', 'hacia', 'documento', 'venta_id', 'cliente', 'precio', 'peso_g', 'evidencia_url', 'nota'],
};
const FECHAS = new Set(['fecha', 'fecha_ref', 'fecha_alta', 'fecha_venta', 'fecha_recibido']);
// Códigos y textos que deben quedarse como texto aunque parezcan números (si no, el Excel les quita los ceros de la izquierda).
const TEXTO = new Set(['serie', 'cod_cuenta', 'cod_sitio', 'creado', 'usuario', 'desde', 'hacia']);
const CONFIG_CAMPOS = ['iva_tasa', 'sumar_iva', 'sumar_ieps', 'margen', 'tolerancia', 'alerta_salto', 'dias_promedio', 'umbral_comprar', 'umbral_caro', 'min_registros', 'empresa', 'subtitulo', 'atiende', 'cot_vigencia_dias', 'cot_sumar_iva', 'cot_folio_prefijo', 'cot_folio_siguiente', 'cot_folio_digitos', 'cot_notas', 'cap_usar_importe', 'cap_incluir_dudosos', 'cod_cuenta', 'cod_sitio'];

const vacio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const esFormula = (cell) => cell && typeof cell.f === 'string';

function serialAISO(XLSX, v) {
  if (vacio(v)) return null;
  if (typeof v === 'number') {
    const d = XLSX.SSF.parse_date_code(v);
    if (!d) return null;
    return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
const num = (v) => {
  if (vacio(v)) return null;
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const txt = (v) => (vacio(v) ? null : String(v).trim());
const siNo = (v) => String(v || '').trim().toUpperCase().startsWith('S');

function hoja(wb, ...nombres) {
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  for (const n of nombres) {
    const k = wb.SheetNames.find((s) => norm(s) === norm(n));
    if (k) return wb.Sheets[k];
  }
  return null;
}
// valor de una celda que no sea fórmula (o su valor si lo es y no queremos nada)
function val(ws, ref, { aceptarFormula = false } = {}) {
  const c = ws[ref];
  if (!c) return null;
  if (esFormula(c) && !aceptarFormula) return null;
  return c.v;
}
function ultimaFila(XLSX, ws) {
  return ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).e.r + 1 : 0;
}

export function tipoDeLibro(wb) {
  if (wb.SheetNames.includes('_respaldo')) return 'respaldo';
  if (hoja(wb, 'Catalogo') && hoja(wb, 'Historial') && hoja(wb, 'Registro de compras')) return 'v9';
  return null;
}

export function leerExcelV9(XLSX, wb) {
  const cfgWs = hoja(wb, 'Config');
  const config = {};
  if (cfgWs) {
    const n = (r) => num(val(cfgWs, r));
    Object.assign(config, {
      iva_tasa: n('B3'), sumar_iva: siNo(val(cfgWs, 'B4')), sumar_ieps: siNo(val(cfgWs, 'B5')), margen: n('B6'), tolerancia: n('B7'),
      alerta_salto: n('B8'), dias_promedio: n('B10'), umbral_comprar: n('B11'), umbral_caro: n('B12'), min_registros: n('B13'),
    });
  }
  const ieps_tramos = [];
  const palabras_categoria = [];
  if (cfgWs) {
    for (let r = 21; r <= 23; r++) {
      const g = num(val(cfgWs, 'A' + r)), t = num(val(cfgWs, 'B' + r));
      if (g !== null && t !== null) ieps_tramos.push({ grado_desde: g, tasa: t, rango: txt(val(cfgWs, 'C' + r)) || '' });
    }
    for (let r = 34; r <= 60; r++) {
      const p = val(cfgWs, 'A' + r), c = txt(val(cfgWs, 'B' + r));
      if (!vacio(p) && c) palabras_categoria.push({ palabra: String(p), categoria: c, orden: r - 33 });
    }
  }

  const cat = hoja(wb, 'Catalogo');
  const productos = [];
  const categoriasSet = [];
  if (cat) {
    // La lista de categorías viene en la validación de datos de la columna C; si no, la sacamos de los productos.
    for (let r = 5, fin = ultimaFila(XLSX, cat); r <= fin; r++) {
      const sku = txt(val(cat, 'A' + r));
      if (!sku) continue;
      const p = {
        sku, producto: txt(val(cat, 'B' + r)) || sku, categoria: txt(val(cat, 'C' + r)) || 'Otro', marca: txt(val(cat, 'D' + r)),
        presentacion_ml: num(val(cat, 'E' + r)), grado_alc: num(val(cat, 'F' + r)), precio_ref_con_iva: num(val(cat, 'H' + r)),
        fecha_ref: serialAISO(XLSX, val(cat, 'I' + r)), stock_min: num(val(cat, 'K' + r)), stock_max: num(val(cat, 'L' + r)),
        notas: txt(val(cat, 'M' + r)), codigo_proveedor: txt(val(cat, 'N' + r)), palabra_distintiva: txt(val(cat, 'O' + r)),
      };
      productos.push(p);
      if (!categoriasSet.includes(p.categoria)) categoriasSet.push(p.categoria);
    }
  }
  const base = ['Vino tinto', 'Vino blanco', 'Vino rosado', 'Espumoso', 'Tequila', 'Mezcal', 'Whisky', 'Ron', 'Vodka', 'Ginebra', 'Licor', 'Aperitivo', 'Brandy / Cognac', 'Cerveza', 'Otro'];
  const categorias = [...base, ...categoriasSet.filter((c) => !base.includes(c))].map((nombre, i) => ({ nombre, orden: i + 1 }));
  const skus = new Set(productos.map((p) => p.sku));
  const avisos = [];

  const leerTabla = (nombre, mapa) => {
    const ws = hoja(wb, nombre);
    const out = [];
    if (!ws) return out;
    for (let r = 5, fin = ultimaFila(XLSX, ws); r <= fin; r++) {
      const x = mapa(ws, r);
      if (x) out.push(x);
    }
    return out;
  };

  const historial = leerTabla('Historial', (ws, r) => {
    const fecha = serialAISO(XLSX, val(ws, 'A' + r)), sku = txt(val(ws, 'B' + r)), precio = num(val(ws, 'C' + r));
    if (!fecha || !sku || precio === null) return null;
    if (!skus.has(sku)) { avisos.push(`Historial fila ${r}: SKU ${sku} no está en el Catálogo (se omitió)`); return null; }
    return { fecha, sku, precio };
  });
  const compras = leerTabla('Registro de compras', (ws, r) => {
    const fecha = serialAISO(XLSX, val(ws, 'A' + r)), sku = txt(val(ws, 'B' + r));
    if (!fecha || !sku) return null;
    if (!skus.has(sku)) { avisos.push(`Registro de compras fila ${r}: SKU ${sku} no está en el Catálogo (se omitió)`); return null; }
    const est = txt(val(ws, 'L' + r));
    return { fecha, sku, cantidad: num(val(ws, 'C' + r)), precio_lista: num(val(ws, 'D' + r)) ?? 0, proveedor_factura: txt(val(ws, 'E' + r)), estatus: est === 'Por surtir' ? 'Por surtir' : 'Recibido' };
  });
  const ventas = leerTabla('Registro de ventas', (ws, r) => {
    const fecha = serialAISO(XLSX, val(ws, 'A' + r)), sku = txt(val(ws, 'B' + r));
    if (!fecha || !sku) return null;
    if (!skus.has(sku)) { avisos.push(`Registro de ventas fila ${r}: SKU ${sku} no está en el Catálogo (se omitió)`); return null; }
    return { fecha, sku, cantidad: num(val(ws, 'C' + r)), precio_unit: num(val(ws, 'D' + r)) ?? 0, cliente_folio: txt(val(ws, 'E' + r)) };
  });
  const lista_precios = leerTabla('Lista de precios', (ws, r) => {
    const desc = txt(val(ws, 'B' + r));
    if (!desc) return null;
    let sku = txt(val(ws, 'F' + r));
    if (sku && !skus.has(sku)) { avisos.push(`Lista de precios fila ${r}: SKU ${sku} no está en el Catálogo (se dejó sin ligar)`); sku = null; }
    return { grupo: txt(val(ws, 'A' + r)), descripcion: desc, tipo: txt(val(ws, 'C' + r)), precio_sin_iva: num(val(ws, 'D' + r)), precio_con_iva: num(val(ws, 'E' + r)), sku, enlace: txt(val(ws, 'G' + r)) };
  });

  const cot = hoja(wb, 'Cotización', 'Cotizacion');
  if (cot) {
    const empresa = txt(val(cot, 'A1'));
    const linea2 = txt(val(cot, 'A2')) || '';
    const [subt, atiende] = linea2.split(/·\s*Atiende:/i).map((s) => (s || '').trim());
    const folio = txt(val(cot, 'F2')) || 'COT-001';
    const m = /^(.*?)(\d+)$/.exec(folio);
    Object.assign(config, {
      empresa: empresa || undefined, subtitulo: subt || undefined, atiende: atiende || undefined,
      cot_vigencia_dias: num(val(cot, 'L2')) ?? undefined, cot_sumar_iva: val(cot, 'L3') === null ? undefined : siNo(val(cot, 'L3')),
      cot_folio_prefijo: m ? m[1] : 'COT-', cot_folio_siguiente: m ? Number(m[2]) : 1, cot_folio_digitos: m ? m[2].length : 3,
      cot_notas: txt(val(cot, 'A41')) || undefined,
    });
  }
  for (const k of Object.keys(config)) if (config[k] === null || config[k] === undefined) delete config[k];

  // Validaciones básicas
  for (const c of compras) if (!(c.cantidad > 0)) avisos.push(`Compra de ${c.sku} del ${c.fecha} con cantidad no positiva (se omitió)`);
  for (const v of ventas) if (!(v.cantidad > 0)) avisos.push(`Venta de ${v.sku} del ${v.fecha} con cantidad no positiva (se omitió)`);
  const dupH = new Set();
  const historialUnico = historial.filter((h) => {
    const k = h.sku + '|' + h.fecha;
    if (dupH.has(k)) { avisos.push(`Historial: ${h.sku} tiene dos precios el ${h.fecha} (se dejó el primero)`); return false; }
    dupH.add(k);
    return true;
  });

  return {
    datos: {
      config, ieps_tramos, categorias, palabras_categoria, productos,
      historial: historialUnico,
      compras: compras.filter((c) => c.cantidad > 0),
      ventas: ventas.filter((v) => v.cantidad > 0),
      lista_precios, cotizaciones: [],
    },
    avisos,
  };
}

// ---------- Respaldo completo ----------
export function armarRespaldo(XLSX, db) {
  const wb = XLSX.utils.book_new();
  const info = [['Respaldo del control de precios'], ['Generado', new Date().toISOString()], ['Para restaurar: Respaldo > Restaurar desde respaldo.']];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), '_respaldo');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['campo', 'valor'], ...CONFIG_CAMPOS.map((k) => [k, TEXTO.has(k) && db.config[k] != null ? String(db.config[k]) : db.config[k]])]), 'config');
  const items = [];
  for (const c of db.cotizaciones || []) for (const i of c.items || []) items.push({ ...i, folio: c.folio });
  const nombreUb = (id) => { const u = (db.ubicaciones || []).find((x) => x.id === id); return u ? u.nombre : null; };
  const conUb = (filas) => (filas || []).map((r) => ({ ...r, ubicacion: nombreUb(r.ubicacion_id) })); // sin ubicación = la principal
  const traspasos = (db.traspasos || []).map((t) => ({ ...t, origen: nombreUb(t.origen_id), destino: nombreUb(t.destino_id) }));
  const itemsTr = [];
  for (const t of db.traspasos || []) for (const i of t.items || []) itemsTr.push({ ...i, folio: t.folio });
  const unidadPorId = new Map((db.unidades || []).map((u) => [u.id, u]));
  const vincTr = [];
  for (const t of db.traspasos || []) for (const v of t.unidades || []) {
    const u = unidadPorId.get(v.unidad_id), i = (t.items || []).find((x) => x.id === v.item_id);
    if (u) vincTr.push({ folio: t.folio, serie: u.serie, sku: i ? i.sku : u.sku, recibida: v.recibida });
  }
  const fuentes = { ...db, compras: conUb(db.compras), ventas: conUb(db.ventas), ajustes: conUb(db.ajustes), cotizacion_items: items, botellas: conUb(db.unidades), bitacora_botellas: db.unidad_movs || [], traspasos, traspaso_items: itemsTr, traspaso_unidades: vincTr };
  for (const t of TABLAS) {
    const filas = (fuentes[t] || []).map((r) => CAMPOS[t].map((k) => (r[k] === undefined ? null : TEXTO.has(k) && r[k] !== null ? String(r[k]) : r[k])));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([CAMPOS[t], ...filas]), t);
  }
  return wb;
}

export function leerRespaldo(XLSX, wb) {
  const datos = {};
  const cfgRows = XLSX.utils.sheet_to_json(wb.Sheets.config || {}, { header: 1, raw: true }).slice(1);
  datos.config = {};
  for (const [k, v] of cfgRows) if (CONFIG_CAMPOS.includes(k) && !vacio(v)) datos.config[k] = v;
  for (const t of TABLAS) {
    const ws = wb.Sheets[t];
    const filas = ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true }) : [];
    const enc = filas[0] || [];
    datos[t] = filas.slice(1).filter((r) => r.some((v) => !vacio(v))).map((r) => {
      const o = {};
      enc.forEach((k, i) => { o[k] = vacio(r[i]) ? null : FECHAS.has(k) ? serialAISO(XLSX, r[i]) : TEXTO.has(k) ? String(r[i]) : r[i]; });
      return o;
    });
  }
  // Respaldos anteriores no traen estas hojas: se omiten para no tocar lo que hay en la base.
  for (const t of OPCIONALES) if (!wb.Sheets[t]) delete datos[t];
  const porFolio = new Map();
  for (const i of datos.cotizacion_items) {
    if (!porFolio.has(i.folio)) porFolio.set(i.folio, []);
    porFolio.get(i.folio).push(i);
  }
  datos.cotizaciones = datos.cotizaciones.map((c) => ({ ...c, items: porFolio.get(c.folio) || [] }));
  delete datos.cotizacion_items;
  if (datos.traspasos) {
    const itemsPorFolio = new Map();
    for (const i of datos.traspaso_items || []) { if (!itemsPorFolio.has(i.folio)) itemsPorFolio.set(i.folio, []); itemsPorFolio.get(i.folio).push(i); }
    datos.traspasos = datos.traspasos.map((t) => ({ ...t, items: itemsPorFolio.get(t.folio) || [] }));
  }
  delete datos.traspaso_items;
  return { datos, avisos: [] };
}
