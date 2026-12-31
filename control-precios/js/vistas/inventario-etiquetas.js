// Etiquetas con código único por botella: genera los códigos (16 dígitos en Code 128; los viejos de 13 en EAN-13) y los imprime en el tamaño del rollo/hoja.
import { html, useState, useMemo, fmt, Tabla, Chips, Cab, Campo, NumInput, Modal, SelProducto, Filtro, intentar, toast, confirmar } from '../ui.js';
import { sb, rpc } from '../datos.js';
import { svgCodigoBotella, anchoModulosBotella, codigoLegible } from '../barras.js';
import { norm } from './inventario.js';
import { hayVariasUbicaciones, ubicacionPrincipal, ubDeBotella } from '../ubicaciones.js';
import { CampoUbicacion, useUbicacion, ubParaGuardar, nombreUbicacion } from './ubicacion-ui.js';

const ESTADOS = { en_almacen: 'En almacén', vendida: 'Vendida', merma: 'Merma', muestra: 'Muestra', en_transito: 'En tránsito', extraviada: 'Extraviada' };
const TAMANOS = [
  { v: '50x30', t: 'Rollo 50 × 30 mm', w: 50, h: 30, rollo: true },
  { v: '40x25', t: 'Rollo 40 × 25 mm', w: 40, h: 25, rollo: true },
  { v: '60x40', t: 'Rollo 60 × 40 mm', w: 60, h: 40, rollo: true },
  { v: 'hoja', t: 'Hoja carta (para papel normal o etiquetas adhesivas)', w: 50, h: 28, rollo: false },
];
const leerLocal = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } };
const guardarLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Documento HTML con las etiquetas listas para imprimir. */
export function documentoEtiquetas(unidades, nombreDe, tam) {
  const { w, h, rollo } = tam;
  const alto = Math.max(7, Math.min(16, h - 11));
  // ancho de barra: 0.33 mm ideal; si no cabe en la etiqueta se adelgaza (mínimo práctico 0.25 mm en impresora de 203 dpi)
  const etiquetas = unidades.map((u) => {
    const modulo = Math.min(0.33, (w - 2) / anchoModulosBotella(u.serie));
    return `<div class="e"><div class="n">${esc(nombreDe(u.sku))}</div>${svgCodigoBotella(u.serie, { modulo, alto })}</div>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Etiquetas</title><style>
    @page { size: ${rollo ? `${w}mm ${h}mm` : 'letter'}; margin: ${rollo ? 0 : '8mm'}; }
    * { box-sizing: border-box; } body { margin: 0; font-family: Arial, Helvetica, sans-serif; }
    .hoja { ${rollo ? '' : 'display: flex; flex-wrap: wrap; gap: 0;'} }
    .e { width: ${w}mm; height: ${h}mm; padding: 1.2mm 1mm 0; display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: hidden;
      ${rollo ? 'page-break-after: always; break-after: page;' : 'border: 0.2mm dashed #bbb; break-inside: avoid;'} }
    .n { font-size: ${h < 28 ? 2.6 : 3.1}mm; line-height: 1.1; font-weight: 700; text-align: center; max-height: ${h < 28 ? 5.8 : 7}mm; overflow: hidden; margin-bottom: 0.8mm; width: 100%; }
    svg { display: block; max-width: 100%; }
    @media print { .e { border-color: transparent; } }
  </style></head><body><div class="hoja">${etiquetas}</div></body></html>`;
}

/** Imprime sin ventana emergente: iframe oculto + print(). */
export function imprimirDocumento(doc) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  f.contentDocument.open(); f.contentDocument.write(doc); f.contentDocument.close();
  setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('No se pudo abrir la impresión: ' + e.message, 'error'); } setTimeout(() => f.remove(), 60000); }, 300);
}

/** Tamaño de etiqueta elegido la última vez en la pantalla Etiquetas. */
export const tamanoGuardado = () => TAMANOS.find((t) => t.v === leerLocal('cp_etiq_tam', '50x30')) || TAMANOS[0];

/**
 * Imprime las etiquetas y, si el usuario confirma que salieron bien, marca como impresas las que no lo estaban
 * (la base anota "Etiqueta impresa" en la bitácora de cada una). Regresa true si se marcaron.
 */
export async function imprimirEtiquetas(lista, nombreDe, tam = tamanoGuardado()) {
  if (!lista.length) { toast('Elige al menos una etiqueta.', 'error'); return false; }
  imprimirDocumento(documentoEtiquetas(lista, nombreDe, tam));
  const porMarcar = lista.filter((u) => !u.impresa);
  if (!porMarcar.length) return false;
  if (!(await confirmar(`¿Se imprimieron bien las ${lista.length} etiquetas? Si sí, se marcan como impresas y dejan de aparecer en "Por imprimir". Si no, puedes volver a imprimirlas desde Inventario → Etiquetas.`, { titulo: 'Etiquetas', ok: 'Sí, marcar impresas' }))) return false;
  const ids = porMarcar.map((u) => u.id);
  return !!(await intentar(async () => {
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await sb.from('cp_unidades').update({ impresa: true }).in('id', ids.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }
    return true;
  }, 'Marcadas como impresas'));
}

export function InvEtiquetas({ db, recargar }) {
  const [filtro, setFiltro] = useState('pend');
  const [buscar, setBuscar] = useState('');
  const [sel, setSel] = useState(new Set());
  const [tam, setTam] = useState(() => leerLocal('cp_etiq_tam', '50x30'));
  const [nuevo, setNuevo] = useState(false);
  const unidades = db.unidades || [];
  const principalId = (ubicacionPrincipal(db.ubicaciones) || {}).id ?? null;
  const nombreDe = (sku) => { const p = db.productos.find((x) => x.sku === sku); return p ? p.producto : sku; };
  const q = norm(buscar);
  const filas = useMemo(() => unidades.filter((u) => (filtro === 'todas' || (filtro === 'pend' ? !u.impresa : u.estado === filtro))
    && (!q || norm(u.serie + ' ' + u.sku + ' ' + nombreDe(u.sku) + ' ' + (u.folio_compra || '')).includes(q))).sort((a, b) => b.id - a.id), [unidades, filtro, q, db.productos]);
  const pendientes = unidades.filter((u) => !u.impresa);
  const tamano = TAMANOS.find((t) => t.v === tam) || TAMANOS[0];
  const cambiaTam = (v) => { setTam(v); guardarLocal('cp_etiq_tam', v); };
  const elegidas = filas.filter((u) => sel.has(u.id));
  const alternar = (id) => { const n = new Set(sel); n.has(id) ? n.delete(id) : n.add(id); setSel(n); };
  const todasVisibles = filas.length > 0 && filas.every((u) => sel.has(u.id));

  const imprimir = async (lista) => {
    if (await imprimirEtiquetas(lista, nombreDe, tamano)) { setSel(new Set()); await recargar(['inventario']); }
  };

  const cols = [
    { k: 'sel', t: '', sort: false, f: (v, u) => html`<input type="checkbox" aria-label=${'Elegir ' + u.serie} checked=${sel.has(u.id)} onClick=${(e) => e.stopPropagation()} onChange=${() => alternar(u.id)} />` },
    { k: 'serie', t: 'Código único', cls: 'mono', f: (v) => codigoLegible(v) },
    { k: 'sku', t: 'Producto', principal: true, f: (v) => nombreDe(v) },
    { k: 'fecha_alta', t: 'Alta', f: 'fecha' },
    { k: 'folio_compra', t: 'Pedido', f: (v) => v || '—' },
    { k: 'estado', t: 'Estado', f: (v) => ESTADOS[v] || v },
    ...(hayVariasUbicaciones(db.ubicaciones) ? [{ k: 'ubicacion', t: 'Ubicación', v: (u) => (u.estado === 'vendida' ? '' : nombreUbicacion(db, ubDeBotella(u, principalId))) }] : []),
    { k: 'impresa', t: 'Etiqueta', f: (v) => html`<span class=${'badge ' + (v ? 'verde' : 'ambar')}>${v ? 'Impresa' : 'Por imprimir'}</span>` },
  ];
  return html`<${Cab} titulo="Etiquetas" sub="Un código único por botella, para saber a quién se vendió cada una."
    ayuda="Cada botella recibe un código propio de 16 números: tu cuenta, el sitio (almacén), un consecutivo y un dígito de control. No se confunde con los códigos de fábrica (esos tienen 13). La cuenta y el sitio se cambian en Configuración de precios. Se generan al recibir mercancía o aquí mismo con '+ Generar códigos'. Imprime la etiqueta y pégala en la botella; al escanearla, la app sabe cuál botella es. Elige el tamaño de tu rollo antes de imprimir.">
    <button class="btn" onClick=${() => setNuevo(true)}>+ Generar códigos</button>
  <//>
  <${Chips} items=${[{ v: fmt.num(unidades.length), t: 'Botellas con código' }, { v: fmt.num(pendientes.length), t: 'Por imprimir', c: pendientes.length ? 'ambar' : 'gris' }, { v: fmt.num(unidades.filter((u) => u.estado === 'en_almacen').length), t: 'En almacén', c: 'verde' }]} />
  <div class="filtros-linea">
    <${Campo} t="Buscar"><input value=${buscar} onInput=${(e) => setBuscar(e.target.value)} placeholder="Producto, SKU, pedido o código" /><//>
    <${Campo} t="Tamaño de etiqueta"><select value=${tam} onChange=${(e) => cambiaTam(e.target.value)}>${TAMANOS.map((t) => html`<option value=${t.v} selected=${t.v === tam}>${t.t}</option>`)}</select><//>
    <${Filtro} valor=${filtro} onCambio=${setFiltro} opciones=${[{ v: 'pend', t: 'Por imprimir' }, { v: 'todas', t: 'Todas' }, { v: 'en_almacen', t: 'En almacén' }, { v: 'vendida', t: 'Vendidas' }]} />
  </div>
  <div class="barra-accion">
    <button class="btn" disabled=${!elegidas.length} onClick=${() => imprimir(elegidas)}>Imprimir ${elegidas.length ? elegidas.length + ' elegidas' : 'elegidas'}</button>
    <button class="btn sec" disabled=${!pendientes.length} onClick=${() => imprimir(pendientes)}>Imprimir todas las pendientes (${pendientes.length})</button>
    <button class="btn sec" disabled=${!filas.length} onClick=${() => setSel(todasVisibles ? new Set() : new Set(filas.map((u) => u.id)))}>${todasVisibles ? 'Quitar selección' : 'Elegir las de la lista'}</button>
  </div>
  <${Tabla} cols=${cols} filas=${filas} clave=${(u) => u.id} vacio=${unidades.length ? 'No hay etiquetas con ese filtro' : 'Aún no hay botellas con código único. Genera algunas con "+ Generar códigos" o recibe mercancía.'} />
  ${nuevo ? html`<${NuevasUnidades} db=${db} onCerrar=${() => setNuevo(false)} onListo=${async () => { setNuevo(false); setFiltro('pend'); await recargar(['inventario']); }} />` : null}`;
}

function NuevasUnidades({ db, onCerrar, onListo }) {
  const [ub, setUb] = useUbicacion(db, 'etiquetas'); // en qué ubicación están las botellas (solo si hay varias)
  const [sku, setSku] = useState(null);
  const [cant, setCant] = useState(1);
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    if (!sku) return toast('Elige el producto', 'error');
    if (!(cant >= 1 && cant <= 500)) return toast('La cantidad debe estar entre 1 y 500', 'error');
    setGuardando(true);
    const r = await intentar(() => rpc('cp_crear_unidades', { p_sku: sku, p_cantidad: Math.round(cant), p_folio: null, p_lote: null, p_nota: nota.trim() || null, p_ubicacion: ubParaGuardar(db, ub) }), `Se crearon ${Math.round(cant)} códigos únicos`);
    setGuardando(false);
    if (r) onListo();
  };
  return html`<${Modal} titulo="Generar códigos únicos" onCerrar=${onCerrar}>
    <div class="rejilla2">
      <${Campo} t="Producto"><${SelProducto} productos=${db.productos} value=${sku} onChange=${setSku} /><//>
      <${Campo} t="Cuántas botellas" ayuda="Se crea un código distinto por cada botella (máximo 500 a la vez)."><${NumInput} value=${cant} onInput=${setCant} /><//>
      <${CampoUbicacion} db=${db} value=${ub} onChange=${setUb} t="Están en" ayuda="La ubicación donde están estas botellas." />
      <${Campo} t="Nota (opcional)" cls="span2"><input value=${nota} onInput=${(e) => setNota(e.target.value)} placeholder="Ej. muestras para pruebas" /><//>
    </div>
    <p class="nota">Si esas botellas ya están contadas en tus existencias (compras recibidas), esto <b>no</b> las suma otra vez: solo les asigna un código.</p>
    <div class="barra-accion"><button class="btn" disabled=${guardando} onClick=${guardar}>Generar</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
  <//>`;
}
