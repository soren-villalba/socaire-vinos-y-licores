// Guía de productos (solo SUDO): lo que dio de alta un cliente, o Control de precios, no lo ven los demás hasta agregarlo aquí.
// Lo decide la base (migraciones/2027-01-02_guia_de_productos.sql); cp_guia_revisar rechaza a quien no es SUDO.
import { html, useState, fmt, Tabla, Cab, Campo, Modal, Filtro, intentar, toast } from '../ui.js';
import { rpc } from '../datos.js';
import { parecidos } from '../peso.js';

const ml = (p) => (p.presentacion_ml ? `${fmt.num(p.presentacion_ml)} ml` : 'sin ml');
export const porRevisar = (db) => (db.guia_productos || []).filter((g) => g.estado === 'pendiente').length;

export function Guia({ db, sudo, recargar }) {
  const [ver, setVer] = useState('pendiente'), [abierto, setAbierto] = useState(null);
  const cab = html`<${Cab} titulo="Guía de productos" ayuda="La guía son los productos que se sugieren a todos los clientes al dar de alta una botella. Un producto nuevo lo usa de inmediato quien lo dio de alta; los demás clientes no lo ven hasta que un SUDO lo agrega aquí. Precios, botellas y recetas nunca se comparten." />`;
  if (!db.guia_productos) return html`<div>${cab}<div class="aviso ambar">Falta aplicar en Supabase la actualización <span class="mono">migraciones/2027-01-02_guia_de_productos.sql</span>.</div></div>`;
  if (!sudo) return html`<div>${cab}<div class="vacio">Solo los SUDO revisan los productos nuevos.</div></div>`;
  const clientes = new Map((db.clientes || []).map((c) => [c.id, c.nombre])), prod = new Map(db.productos.map((p) => [p.sku, p]));
  const filas = db.guia_productos.filter((g) => g.estado !== 'general' && prod.has(g.sku))
    .map((g) => ({ ...prod.get(g.sku), estado: g.estado, codigo: g.codigo, correo: g.correo, alta: String(g.creado).slice(0, 10), cliente: clientes.get(g.cliente_id) || 'Control de precios' }));
  const de = (e) => filas.filter((x) => x.estado === e);
  return html`<div>${cab}
    <${Filtro} valor=${ver} onCambio=${setVer} opciones=${[{ v: 'pendiente', t: `Por revisar (${de('pendiente').length})` }, { v: 'privado', t: `Fuera de la guía (${de('privado').length})` }]} />
    <${Tabla} filas=${de(ver)} clave=${(x) => x.sku} onFila=${setAbierto} vacio=${ver === 'pendiente' ? 'No hay productos por revisar.' : 'No has dejado productos fuera de la guía.'} cols=${[
      { k: 'producto', t: 'Producto', principal: true }, { k: 'categoria', t: 'Categoría' }, { k: 'presentacion_ml', t: 'ml', f: 'num' },
      { k: 'cliente', t: 'Lo usa' }, { k: 'correo', t: 'Lo dio de alta' }, { k: 'alta', t: 'Fecha', f: 'fecha' }]} />
    ${abierto ? html`<${Revisar} x=${abierto} db=${db} recargar=${recargar} onCerrar=${() => setAbierto(null)} />` : null}</div>`;
}

function Revisar({ x, db, recargar, onCerrar }) {
  const [nombre, setNombre] = useState(x.producto), [guardando, setGuardando] = useState(false);
  const fuera = new Set(db.guia_productos.filter((g) => g.estado !== 'general').map((g) => g.sku));
  const iguales = parecidos({ sku: x.sku, producto: nombre, ml: x.presentacion_ml }, db.productos.filter((p) => !fuera.has(p.sku)));
  const decidir = async (agregar) => {
    if (agregar && nombre.trim().length < 3) return toast('Escribe el nombre del producto.', 'error');
    setGuardando(true);
    const r = await intentar(() => rpc('cp_guia_revisar', { p_sku: x.sku, p_agregar: agregar, p_nombre: agregar ? nombre.trim() : null }).then(() => true), agregar ? 'Agregado a la guía' : 'Se quedó fuera de la guía');
    if (r) await recargar(['productos', 'inventario']);
    setGuardando(false);
    if (r) onCerrar();
  };
  return html`<${Modal} titulo="Revisar producto" ayuda="Si la categoría o los ml están mal, corrígelos en Catálogo antes de agregarlo. Dejarlo fuera no se lo quita a quien ya lo usa." onCerrar=${onCerrar} ancho="560px">
    <div class="form">
      <${Campo} t="Nombre"><input value=${nombre} onInput=${(e) => setNombre(e.target.value)} /><//>
      <dl class="resumen"><dt>Categoría</dt><dd>${x.categoria}</dd><dt>Presentación</dt><dd>${ml(x)}</dd>${x.codigo ? html`<dt>Código de barras</dt><dd class="mono">${x.codigo}</dd>` : null}<dt>Lo usa</dt><dd>${x.cliente}</dd></dl>
      ${iguales.length ? html`<div class="aviso ambar">Parecidos que ya están en la guía:${iguales.map((p) => html`<div key=${p.sku}><b>${p.producto}</b> · ${ml(p)}</div>`)}</div>` : null}
      <div class="barra-accion"><button class="btn" disabled=${guardando} onClick=${() => decidir(true)}>Agregar a la guía</button>
        ${x.estado === 'pendiente' ? html`<button class="btn sec" disabled=${guardando} onClick=${() => decidir(false)}>Dejar fuera</button>` : null}</div>
    </div><//>`;
}
