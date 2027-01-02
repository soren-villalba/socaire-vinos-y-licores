// Acceso a la base de datos (Supabase) y carga de librerías bajo demanda.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_KEY, CDN } from './config.js';
import { unirItems, unirUnidades } from './ubicaciones.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

const ORDEN = {
  cp_productos: 'orden',
  cp_historial: 'id',
  cp_compras: 'id',
  cp_ventas: 'id',
  cp_lista_precios: 'id',
  cp_cotizaciones: 'id',
  cp_cotizacion_items: 'id',
  cp_ieps_tramos: 'grado_desde',
  cp_categorias: 'orden',
  cp_palabras_categoria: 'orden',
  cp_cargas: 'id',
  cp_codigos: 'id',
  cp_ajustes: 'id',
  cp_unidades: 'id',
  cp_ubicaciones: 'orden',
  cp_traspasos: 'id',
  cp_traspaso_items: 'id',
  cp_densidades: 'categoria',
  cp_wansoft_items: 'clave',
  cp_wansoft_recetas: 'clave',
  cp_capturas: 'clave',
  cp_clientes: 'nombre',
  cp_guia_productos: 'sku',
};

// Lee una tabla completa, de 1000 en 1000.
export async function leerTabla(tabla) {
  const out = [];
  const paso = 1000;
  for (let desde = 0; ; desde += paso) {
    const { data, error } = await sb.from(tabla).select('*').order(ORDEN[tabla] || 'id').range(desde, desde + paso - 1);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    out.push(...data);
    if (data.length < paso) break;
  }
  return out;
}

const NUMS = {
  cp_productos: ['presentacion_ml', 'grado_alc', 'precio_ref_con_iva', 'stock_min', 'stock_max'],
  cp_historial: ['precio'],
  cp_compras: ['cantidad', 'precio_lista'],
  cp_ventas: ['cantidad', 'precio_unit'],
  cp_lista_precios: ['precio_sin_iva', 'precio_con_iva'],
  cp_ieps_tramos: ['grado_desde', 'tasa'],
  cp_cotizacion_items: ['cantidad', 'precio_unit', 'descuento'],
  cp_cotizaciones: ['iva_tasa'],
  cp_cargas: ['subtotal_pdf'],
  cp_codigos: ['unidades'],
  cp_ajustes: ['cantidad'],
  cp_unidades: ['precio_venta'],
  cp_traspaso_items: ['cantidad', 'cantidad_recibida', 'costo_unit', 'precio_unit'],
  cp_ubicaciones: ['shot_ml', 'peso_tolerancia'],
  cp_densidades: ['densidad'],
  cp_botellas_peso: ['presentacion_ml', 'densidad', 'peso_lleno_g', 'liquido_g', 'tara_g', 'shot_ml', 'gramos_shot', 'shots'],
  cp_wansoft_recetas: ['ml'],
  cp_capturas: ['valor'],
  cp_pesajes: ['peso_bruto_g', 'shots_vendidos', 'base_g', 'teorico_g', 'real_g', 'diferencia_g', 'tolerancia_g'],
};
function normalizar(tabla, filas) {
  const ks = NUMS[tabla];
  if (!ks) return filas;
  for (const f of filas) for (const k of ks) if (f[k] !== null && f[k] !== undefined) f[k] = Number(f[k]);
  return filas;
}

export const GRUPOS = {
  config: ['cp_config'],
  productos: ['cp_productos', 'cp_guia_productos'],
  historial: ['cp_historial', 'cp_cargas'],
  compras: ['cp_compras'],
  ventas: ['cp_ventas'],
  lista: ['cp_lista_precios'],
  cotizaciones: ['cp_cotizaciones', 'cp_cotizacion_items'],
  catalogos: ['cp_ieps_tramos', 'cp_categorias', 'cp_palabras_categoria'],
  inventario: ['cp_codigos', 'cp_ajustes', 'cp_unidades'],
  traspasos: ['cp_ubicaciones', 'cp_traspasos', 'cp_traspaso_items', 'cp_traspaso_unidades'],
  peso: ['cp_densidades', 'cp_botellas_peso', 'cp_pesajes', 'cp_capturas'],
  wansoft: ['cp_wansoft_items', 'cp_wansoft_recetas'],
  clientes: ['cp_clientes'],
};
// Tablas de funciones nuevas: si la base aún no tiene su migración, la app sigue funcionando (quedan en null).
const OPCIONALES = new Set(['cp_capturas', 'cp_densidades', 'cp_botellas_peso', 'cp_pesajes', 'cp_wansoft_items', 'cp_wansoft_recetas', 'cp_clientes', 'cp_guia_productos']);
async function leerOpcional(t) {
  try { return normalizar(t, await leerTabla(t)); } catch (e) {
    if (OPCIONALES.has(t)) { console.warn(`${t}: falta la migración (${e.message})`); return null; }
    throw e;
  }
}

// Carga todo (o solo algunas tablas) y regresa el objeto db que usa calc.js
export async function cargar(tablas = Object.values(GRUPOS).flat(), anterior = {}) {
  const res = await Promise.all(tablas.map(async (t) => [t, await leerOpcional(t)]));
  const db = { ...anterior };
  for (const [t, filas] of res) {
    if (t === 'cp_config') {
      const c = filas[0] || {};
      for (const k of ['iva_tasa', 'margen', 'tolerancia', 'alerta_salto', 'umbral_comprar', 'umbral_caro']) c[k] = Number(c[k]);
      for (const k of ['shot_ml', 'peso_tolerancia']) if (k in c) c[k] = Number(c[k]);
      db.config = c;
    } else db[t.replace('cp_', '')] = filas;
  }
  if (db.cotizaciones && db.cotizacion_items) {
    const items = new Map();
    for (const i of db.cotizacion_items) {
      if (!items.has(i.cotizacion_id)) items.set(i.cotizacion_id, []);
      items.get(i.cotizacion_id).push(i);
    }
    for (const c of db.cotizaciones) c.items = (items.get(c.id) || []).sort((a, b) => a.orden - b.orden);
  }
  if (db.traspasos && db.traspaso_items) unirItems(db.traspasos, db.traspaso_items);
  if (db.traspasos && db.traspaso_unidades) unirUnidades(db.traspasos, db.traspaso_unidades);
  return db;
}

/** { dueno, ubicaciones: [{ id, nombre }] }. Sin la migración de usuarios, solo distingue al dueño. */
export async function miAcceso() {
  const r = await sb.rpc('cp_mi_acceso');
  if (!r.error) return r.data;
  if (r.error.code !== 'PGRST202') throw r.error;
  const { data, error } = await sb.rpc('cp_es_dueno');
  if (error) throw error;
  return { dueno: data === true, ubicaciones: [] };
}

/** ¿Es SUDO? Sin la migración de la guía, no hay nada que revisar. Solo decide qué se muestra: el permiso lo cuida la base. */
export const soySudo = async () => { const { data, error } = await sb.rpc('cp_soy_sudo'); return !error && data === true; };

// Un encargado de sucursal no tiene permiso sobre las tablas: lo que guardan las pantallas de peso pasa por funciones de la base.
let sucursalId = null;
export const enSucursal = (id) => { sucursalId = id; };
const deSucursal = (nombre, args) => rpc(nombre, { p_ubicacion: sucursalId, ...args });
const NO_ENCARGADO = 'Esto solo lo puede hacer un administrador.';

export async function rpc(nombre, args) {
  const { data, error } = await sb.rpc(nombre, args);
  if (error) throw new Error(traducir(error));
  return data;
}

// Guardar / borrar con mensajes de error en español
const ES_DEMO = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('demo');
export const traducir = (e) => {
  const m = e.message || String(e);
  if (ES_DEMO) return 'Copia de práctica: aquí no se guardan cambios. En la página real sí se guardaría.';
  if (/foreign key/i.test(m) && /delete|update/i.test(m)) return 'No se puede borrar: el producto tiene historial, compras o ventas registradas.';
  if (/row-level security|permission denied|not authorized/i.test(m)) return 'No se pudo guardar: tu sesión no tiene permiso. Sal y vuelve a entrar; si sigue igual, avisa a quien instaló la página.';
  if (/duplicate key/i.test(m)) return 'Ya existe un registro con esa clave (SKU, folio o fecha).';
  if (/schema cache/i.test(m)) return 'A la base le falta una actualización para esta función. Avisa a quien instaló la página.';
  if (/check constraint/i.test(m)) return 'Algún valor no es válido (cantidades deben ser mayores a 0).';
  return m;
};
export async function insertar(tabla, filas) {
  if (sucursalId) {
    if (tabla === 'cp_pesajes') return deSucursal('cp_suc_pesar', { p: filas });
    if (tabla === 'cp_botellas_peso') return deSucursal('cp_suc_alta', { p: filas[0] });
    throw new Error(NO_ENCARGADO);
  }
  const { data, error } = await sb.from(tabla).insert(filas).select();
  if (error) throw new Error(traducir(error));
  return data;
}
export async function actualizar(tabla, match, cambios) {
  if (!Object.keys(match).length) throw new Error('Actualización sin filtro bloqueada');
  if (sucursalId) {
    if (tabla === 'cp_botellas_peso' && cambios.estado === 'Terminada') return deSucursal('cp_suc_terminar', { p_id: match.id });
    throw new Error(NO_ENCARGADO);
  }
  let q = sb.from(tabla).update(cambios);
  for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
  const { data, error } = await q.select();
  if (error) throw new Error(traducir(error));
  return data;
}
export async function borrar(tabla, match) {
  if (!Object.keys(match).length) throw new Error('Borrado sin filtro bloqueado');
  if (sucursalId) {
    if (tabla === 'cp_botellas_peso') return deSucursal('cp_suc_borrar_alta', { p_id: match.id });
    throw new Error(NO_ENCARGADO);
  }
  let q = sb.from(tabla).delete();
  for (const [k, v] of Object.entries(match)) q = Array.isArray(v) ? q.in(k, v) : q.eq(k, v);
  const { error } = await q;
  if (error) throw new Error(traducir(error));
}

// ---------- Librerías que solo se cargan cuando se usan ----------
let _pdfjs, _xlsx;
export async function pdfjs() {
  if (!_pdfjs) {
    _pdfjs = await import(CDN.pdfjs);
    _pdfjs.GlobalWorkerOptions.workerSrc = CDN.pdfjsWorker;
  }
  return _pdfjs;
}
export async function xlsx() {
  if (!_xlsx) _xlsx = await import(CDN.xlsx);
  return _xlsx;
}
const scripts = new Map();
export function script(src) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => mal(new Error('No se pudo cargar ' + src));
      document.head.appendChild(s);
    }));
  }
  return scripts.get(src);
}
export async function jspdf() {
  await script(CDN.jspdf);
  await script(CDN.autotable);
  return window.jspdf.jsPDF;
}
export async function chartjs() {
  await script(CDN.chart);
  return window.Chart;
}
