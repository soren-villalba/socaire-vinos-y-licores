// Ubicaciones (sucursales / almacenes) y traspasos entre ellas. Funciones puras, sin pantalla.
//
// Reglas:
//  * Sin ubicación (ubicacion_id vacío) = la ubicación principal. Con una sola ubicación, nada de esto se nota.
//  * Existencia de una ubicación = compras recibidas − ventas ± ajustes de esa ubicación − lo enviado en traspasos
//    + lo que entró por traspasos recibidos.
//  * Un traspaso EN TRÁNSITO ya salió del origen y aún no entra al destino: no está en ninguna ubicación, pero sí en la empresa.
//  * Un traspaso CANCELADO no mueve nada.
//  * Si llega menos de lo enviado, la base anota un ajuste de faltante en el destino; así el destino queda con lo recibido
//    y el total de la empresa baja por lo que se perdió.

const N = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));

export const ESTATUS_TRASPASO = ['En tránsito', 'Recibido', 'Cancelado'];

export const ubicacionPrincipal = (ubicaciones) => (ubicaciones || []).find((u) => u.principal) || (ubicaciones || [])[0] || null;
/** ¿Hay más de una ubicación? Si no, la app no muestra nada de traspasos ni ubicaciones. */
export const hayVariasUbicaciones = (ubicaciones) => (ubicaciones || []).filter((u) => u.activa !== false).length > 1;

/**
 * Existencia por ubicación y producto.
 * Regresa { principalId, porSku: Map(sku → Map(ubicacionId → botellas)), transito: Map(sku → botellas) }.
 */
export function existenciasPorUbicacion(db) {
  const principal = ubicacionPrincipal(db.ubicaciones);
  const principalId = principal ? principal.id : null;
  const porSku = new Map();
  const transito = new Map();
  const suma = (sku, ub, n) => {
    if (!n) return;
    const id = ub === null || ub === undefined ? principalId : ub;
    if (!porSku.has(sku)) porSku.set(sku, new Map());
    const m = porSku.get(sku);
    m.set(id, (m.get(id) || 0) + n);
  };
  for (const c of db.compras || []) if (c.estatus !== 'Por surtir') suma(c.sku, c.ubicacion_id, N(c.cantidad));
  for (const v of db.ventas || []) suma(v.sku, v.ubicacion_id, -N(v.cantidad));
  for (const a of db.ajustes || []) suma(a.sku, a.ubicacion_id, N(a.cantidad));
  for (const t of db.traspasos || []) {
    if (t.estatus === 'Cancelado') continue;
    for (const i of t.items || []) {
      suma(i.sku, t.origen_id, -N(i.cantidad));
      if (t.estatus === 'Recibido') suma(i.sku, t.destino_id, N(i.cantidad));
      else transito.set(i.sku, (transito.get(i.sku) || 0) + N(i.cantidad));
    }
  }
  return { principalId, porSku, transito };
}

/** Botellas de un producto en una ubicación (0 si no hay). */
export const existenciaEn = (por, sku, ubicacionId) => {
  const m = por.porSku.get(sku);
  return m ? m.get(ubicacionId === null || ubicacionId === undefined ? por.principalId : ubicacionId) || 0 : 0;
};

/** Valor en dinero de un traspaso: a costo y a precio de venta, y lo que se perdió por faltantes. */
export function valorTraspaso(items) {
  let botellas = 0, recibidas = 0, costo = 0, precio = 0, costoFaltante = 0, botellasFaltantes = 0, sinCosto = 0;
  for (const i of items || []) {
    const cant = N(i.cantidad);
    const rec = i.cantidad_recibida === null || i.cantidad_recibida === undefined ? null : N(i.cantidad_recibida);
    botellas += cant;
    if (rec !== null) {
      recibidas += rec;
      const falta = Math.max(cant - rec, 0);
      botellasFaltantes += falta;
      if (i.costo_unit !== null && i.costo_unit !== undefined) costoFaltante += falta * N(i.costo_unit);
    }
    if (i.costo_unit === null || i.costo_unit === undefined) sinCosto += 1;
    else costo += cant * N(i.costo_unit);
    if (i.precio_unit !== null && i.precio_unit !== undefined) precio += cant * N(i.precio_unit);
  }
  const r2 = (x) => Math.round(x * 100) / 100;
  return { botellas, recibidas, costo: r2(costo), precio: r2(precio), costoFaltante: r2(costoFaltante), botellasFaltantes, renglonesSinCosto: sinCosto };
}

/**
 * Renglones que se mandan a cp_crear_traspaso. filas: [{ sku, cantidad, costo_unit, precio_unit }]; une renglones repetidos del mismo producto.
 * series: [{ id, serie, sku }] botellas con código escaneadas; cada renglón lleva las de su producto (hasta la cantidad entera, sin repetir).
 */
export function cargaTraspaso({ fecha, origen_id, destino_id, nota, recibir_ya, filas, series = [] }) {
  const m = new Map();
  for (const f of filas) {
    if (!f.sku || !(f.cantidad > 0)) continue;
    const x = m.get(f.sku) || { sku: f.sku, cantidad: 0, costo_unit: f.costo_unit ?? null, precio_unit: f.precio_unit ?? null };
    x.cantidad += Number(f.cantidad);
    m.set(f.sku, x);
  }
  const items = [...m.values()].map((x) => {
    const unidades = [...new Set(series.filter((s) => s.sku === x.sku).map((s) => s.id))].slice(0, Math.floor(x.cantidad));
    return unidades.length ? { ...x, unidades } : x;
  });
  return { fecha, origen_id, destino_id, nota: nota || null, recibir_ya: !!recibir_ya, items };
}

/** Ubicación de una botella con código (sin ubicación = la principal). */
export const ubDeBotella = (u, principalId) => (u.ubicacion_id === null || u.ubicacion_id === undefined ? principalId : u.ubicacion_id);

/** Une cada traspaso con sus vínculos a botellas con código: t.unidades = [{ id, item_id, unidad_id, recibida }]. La botella se busca en db.unidades al mostrarla (así nunca queda vieja). */
export function unirUnidades(traspasos, vinculos) {
  const m = new Map();
  for (const v of vinculos || []) { if (!m.has(v.traspaso_id)) m.set(v.traspaso_id, []); m.get(v.traspaso_id).push(v); }
  for (const t of traspasos || []) t.unidades = (m.get(t.id) || []).sort((a, b) => a.id - b.id);
  return traspasos;
}

/**
 * Cuenta de una recepción con botellas con código. items: renglones del traspaso; vinculos: t.unidades; llegaron: Set de ids de botella escaneadas;
 * sinCodigo: { itemId: botellas sin código que llegaron }. Regresa por renglón { enviadas, conCodigo, escaneadas, sinCodigo, recibidas, faltan }
 * y el total de botellas con código que quedarían extraviadas.
 */
export function cuentaRecepcion(items, vinculos, llegaron, sinCodigo) {
  let extraviadas = 0;
  const renglones = (items || []).map((i) => {
    const mias = (vinculos || []).filter((v) => v.item_id === i.id);
    const escaneadas = mias.filter((v) => llegaron.has(v.unidad_id)).length;
    const sin = sinCodigo[i.id] ?? (i.cantidad - mias.length);
    extraviadas += mias.length - escaneadas;
    const recibidas = sin + escaneadas;
    return { id: i.id, enviadas: i.cantidad, conCodigo: mias.length, escaneadas, sinCodigo: sin, recibidas, faltan: Math.max(i.cantidad - recibidas, 0) };
  });
  return { renglones, extraviadas, faltan: renglones.reduce((s, r) => s + r.faltan, 0) };
}

/** Qué productos del traspaso piden más de lo que hay en el origen: [{ sku, pide, hay }]. */
export function faltaEnOrigen(filas, por, origenId) {
  const pide = new Map();
  for (const f of filas) if (f.sku && f.cantidad > 0) pide.set(f.sku, (pide.get(f.sku) || 0) + Number(f.cantidad));
  return [...pide.entries()].map(([sku, p]) => ({ sku, pide: p, hay: existenciaEn(por, sku, origenId) })).filter((x) => x.pide > x.hay);
}

/** Cuenta traspasos por estatus. */
export function resumenTraspasos(traspasos) {
  const r = { 'En tránsito': 0, Recibido: 0, Cancelado: 0 };
  for (const t of traspasos || []) r[t.estatus] = (r[t.estatus] || 0) + 1;
  return r;
}

/** Lo que anotó el operador y falta revisar: Map(clave → captura). ubicacionId solo hace falta si vienen de varias. */
export const capturasDe = (db, tipo, ubicacionId = null) => new Map((db.capturas || []).filter((c) => c.tipo === tipo && (!ubicacionId || !c.ubicacion_id || c.ubicacion_id === ubicacionId)).map((c) => [c.clave, c]));

/** Une los renglones con su traspaso (como se hace con las cotizaciones). Modifica y regresa `traspasos`. */
export function unirItems(traspasos, items) {
  const m = new Map();
  for (const i of items || []) { if (!m.has(i.traspaso_id)) m.set(i.traspaso_id, []); m.get(i.traspaso_id).push(i); }
  for (const t of traspasos || []) t.items = (m.get(t.id) || []).sort((a, b) => a.id - b.id);
  return traspasos;
}

// ---------- Clientes ----------
// Cada ubicación es de un cliente, y los items y recetas de Wansoft son del cliente. Sin la migración de clientes nada trae cliente_id
// (null = todo junto, como antes). A la gente de sucursal la base ya le manda solo lo de su cliente (db.cliente_id).
/** Clientes con sucursal en Barra: los que pueden tener items y recetas. */
export const clientesEnBarra = (db) => (db.clientes || []).filter((c) => (db.ubicaciones || []).some((u) => u.cliente_id === c.id));
export const clienteDeUbicacion = (db, ubicacionId) => db.cliente_id ?? (((db.ubicaciones || []).find((u) => u.id === ubicacionId) || ubicacionPrincipal(db.ubicaciones) || {}).cliente_id ?? null);
export const deCliente = (filas, clienteId) => (clienteId === null || clienteId === undefined ? filas || [] : (filas || []).filter((x) => x.cliente_id === undefined || x.cliente_id === clienteId));
/** Configuración con el shot y la tolerancia de una barra (sin id, la principal). Sin su migración, los generales. */
export const cfgDeBarra = (db, ubicacionId) => { const u = (db.ubicaciones || []).find((x) => x.id === ubicacionId) || ubicacionPrincipal(db.ubicaciones);
  return u && u.shot_ml ? { ...db.config, shot_ml: Number(u.shot_ml), peso_tolerancia: Number(u.peso_tolerancia) } : db.config; };
/** Para los items y recetas, que son del cliente: los de su primera barra. */
export const cfgDeCliente = (db, clienteId) => cfgDeBarra(db, ((db.ubicaciones || []).find((u) => u.cliente_id === clienteId && u.activa !== false) || {}).id);
/** Lo que un cliente puede usar del Catálogo: la guía, lo que dio de alta y lo que ya pesa (igual que cp_productos_de). Trae también sus
 *  códigos sin revisar. A la gente de sucursal la base ya se lo manda así, y sin la migración de la guía nada cambia. */
export function dbDeCliente(db, clienteId) {
  if (db.sucursal || !db.guia_productos) return db;
  const fuera = new Map(db.guia_productos.filter((g) => g.estado !== 'general').map((g) => [g.sku, g]));
  const barras = new Set((db.ubicaciones || []).filter((u) => u.cliente_id === clienteId).map((u) => u.id)), principal = (ubicacionPrincipal(db.ubicaciones) || {}).id;
  const pesa = new Set((db.botellas_peso || []).filter((b) => barras.has(ubDeBotella(b, principal))).map((b) => b.sku));
  const productos = db.productos.filter((p) => { const g = fuera.get(p.sku); return !g || g.cliente_id === clienteId || pesa.has(p.sku); });
  const ve = new Set(productos.map((p) => p.sku));
  const suyos = [...fuera.values()].filter((g) => g.codigo && g.cliente_id === clienteId).map((g) => ({ sku: g.sku, codigo: g.codigo, tipo: 'botella', unidades: 1 }));
  return { ...db, productos, codigos: [...suyos, ...(db.codigos || []).filter((c) => ve.has(c.sku))] };
}
/** Agrupa tiendas ({ cliente_id }) por cliente, en el orden de `clientes`. Sin clientes regresa un solo grupo sin nombre. */
export function porCliente(clientes, tiendas) {
  const g = (clientes || []).map((c) => ({ id: c.id, nombre: c.nombre, tiendas: tiendas.filter((t) => t.cliente_id === c.id) })).filter((x) => x.tiendas.length);
  const sueltas = tiendas.filter((t) => !(clientes || []).some((c) => c.id === t.cliente_id));
  return sueltas.length ? [...g, { id: null, nombre: '', tiendas: sueltas }] : g;
}
