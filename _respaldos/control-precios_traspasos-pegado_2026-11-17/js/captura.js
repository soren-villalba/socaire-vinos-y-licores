// Revisión de la lista / pedido del proveedor (hoja "Captura del día").
// Decide el estado de cada renglón y arma lo que se carga al Historial, a Compras y al Catálogo.

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const ESTADOS = ['OK', 'DUDOSO', 'SKU NUEVO', 'YA CARGADO', 'DUPLICADO', 'IGNORAR', 'PRECIO INVÁLIDO', 'FALTA FECHA'];

// Precio neto: con Importe ÷ Unidades si hay importe (valor exacto); si no, Precio − Descto ÷ Unidades.
export function precioNeto(f, usarImporte = true) {
  if (!isNum(f.precio)) return null;
  if (isNum(f.unidades) && f.unidades > 0) {
    if (usarImporte && isNum(f.importe)) return f.importe / f.unidades;
    return f.precio - (isNum(f.descto) ? f.descto : 0) / f.unidades;
  }
  return f.precio;
}

// Busca el producto del catálogo: por SKU exacto o, si el proveedor repite el código,
// por "código del proveedor" + "palabra que lo distingue" en el nombre.
export function buscarProducto(articulo, nombre, productos) {
  const sku = String(articulo || '').trim();
  if (!sku) return null;
  const exacto = productos.find((p) => p.sku === sku) || productos.find((p) => String(p.sku).toUpperCase() === sku.toUpperCase());
  if (exacto) return exacto;
  const nom = String(nombre || '').toUpperCase();
  return productos.find((p) => p.codigo_proveedor && p.palabra_distintiva && p.codigo_proveedor.toUpperCase() === sku.toUpperCase() && nom.includes(p.palabra_distintiva.toUpperCase())) || null;
}

// Sugerencias para un SKU nuevo: categoría, marca y presentación (ml).
export function sugerirAlta(nombre, productos, palabras) {
  const nom = String(nombre || '').trim();
  const pal = nom.split(/\s+/);
  const empieza = (pref) => productos.find((p) => String(p.producto).toUpperCase().startsWith(pref.toUpperCase()));
  const dos = pal.length >= 2 ? empieza(pal.slice(0, 2).join(' ')) : empieza(pal[0] || '');
  const uno = pal[0] ? empieza(pal[0] + ' ') : null;
  let categoria = null;
  if (dos) categoria = dos.categoria;
  if (!categoria) {
    const txt = ' ' + nom.toUpperCase() + ' ';
    const coincide = palabras.filter((w) => w.palabra && txt.includes(w.palabra.toUpperCase()));
    if (coincide.length) categoria = coincide[coincide.length - 1].categoria; // igual que el Excel: la última que coincide
  }
  if (!categoria && uno) categoria = uno.categoria;
  if (!categoria) categoria = 'Otro';
  const m = /(\d+(?:\.\d+)?)\s*ML\b/i.exec(nom);
  return { categoria, marca: dos ? dos.marca || '' : '', presentacion_ml: m ? Number(m[1]) : null };
}

/**
 * Revisa los renglones leídos del PDF.
 * filas: [{articulo, nombre, unidades, precio, descto, importe}]
 * ctx: { fecha, productos, historial, tablero, cfg, palabras, usarImporte, incluirDudosos, subtotal }
 */
export function revisarCaptura(filas, ctx) {
  const { fecha, productos, historial, tablero, cfg, palabras } = ctx;
  const usarImporte = ctx.usarImporte !== false;
  const incluirDudosos = ctx.incluirDudosos !== false;
  const precioHoy = new Map(tablero.filas.map((f) => [f.sku, f.precioHoy]));
  const cargados = new Set(historial.filter((h) => h.fecha === fecha).map((h) => h.sku));
  const vistos = new Set();
  const nuevosVistos = new Set();

  const revisadas = filas.map((f) => {
    const neto = precioNeto(f, usarImporte);
    const prod = buscarProducto(f.articulo, f.nombre, productos);
    const anterior = prod && isNum(precioHoy.get(prod.sku)) ? precioHoy.get(prod.sku) : null;
    const variacion = anterior !== null && isNum(neto) ? neto / anterior - 1 : null;
    let estado;
    if (!fecha) estado = 'FALTA FECHA';
    else if (!isNum(neto)) estado = 'IGNORAR';
    else if (neto <= 0) estado = 'PRECIO INVÁLIDO';
    else if (!prod) estado = nuevosVistos.has(f.articulo) ? 'DUPLICADO' : 'SKU NUEVO';
    else if (vistos.has(prod.sku)) estado = 'DUPLICADO';
    else if (cargados.has(prod.sku)) estado = 'YA CARGADO';
    else if (variacion !== null && Math.abs(variacion) > cfg.alerta_salto) estado = 'DUDOSO';
    else estado = 'OK';
    if (prod) vistos.add(prod.sku);
    if (!prod && f.articulo) nuevosVistos.add(f.articulo);
    const incluir = estado === 'OK' || (estado === 'DUDOSO' && incluirDudosos);
    return { ...f, neto, sku: prod ? prod.sku : null, productoCat: prod ? prod.producto : null, anterior, variacion, estado, incluir };
  });

  const nuevos = revisadas
    .filter((r) => r.estado === 'SKU NUEVO')
    .map((r) => ({ sku: String(r.articulo).trim(), producto: r.nombre, ...sugerirAlta(r.nombre, productos, palabras), neto: r.neto, unidades: r.unidades }));

  const importeLista = revisadas.reduce((s, r) => s + (isNum(r.unidades) && isNum(r.neto) ? r.unidades * r.neto : 0), 0);
  const cuenta = (...es) => revisadas.filter((r) => es.includes(r.estado)).length;
  return {
    filas: revisadas,
    nuevos,
    resumen: {
      listas: revisadas.filter((r) => r.incluir).length,
      nuevos: cuenta('SKU NUEVO'),
      dudosos: cuenta('DUDOSO'),
      yaCargados: cuenta('YA CARGADO', 'DUPLICADO'),
      ignoradas: cuenta('IGNORAR', 'PRECIO INVÁLIDO', 'FALTA FECHA'),
      conCantidad: revisadas.filter((r) => r.incluir && isNum(r.unidades) && r.unidades > 0).length,
      importeLista: Math.round(importeLista * 100) / 100,
      diferencia: isNum(ctx.subtotal) ? Math.round((importeLista - ctx.subtotal) * 100) / 100 : null,
    },
  };
}

/**
 * Arma lo que se manda a la base en "Cargar del día".
 * altas: SKU nuevos que el usuario decidió dar de alta (con categoría/marca revisadas).
 * Los renglones SKU NUEVO dados de alta se cargan como OK (igual que el Excel tras el alta).
 * Solo carga precios: la lista del proveedor es para analizar. Las compras nacen al generar el pedido (Decisiones del día).
 */
export function armarCarga(revision, { fecha, folio, archivo, subtotal, altas = [], incluirDudosos = true }) {
  const altasSet = new Set(altas.map((a) => a.sku));
  const precios = [];
  for (const r of revision.filas) {
    let sku = r.sku, incluir = r.incluir;
    if (r.estado === 'SKU NUEVO' && altasSet.has(String(r.articulo).trim())) { sku = String(r.articulo).trim(); incluir = true; }
    if (r.estado === 'DUDOSO') incluir = incluirDudosos;
    if (!incluir || !sku) continue;
    precios.push({ sku, precio: r.neto });
  }
  return { fecha, folio, archivo, subtotal_pdf: subtotal, estatus: null, nuevos: altas, precios, compras: [] };
}
