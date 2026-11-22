// Buscador de producto siempre visible: precio, existencia y costo al momento, con atajos a Vender y Cotizar.
import { html, useState, useMemo, useEffect, useRef, fmt, Badge, intentar, Icono } from '../ui.js';
import { Ficha, aplicarPrecios } from './decisiones.js';

const norm = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function Buscador({ db, calc, recargar, hacer }) {
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [ficha, setFicha] = useState(null);
  const [aplicando, setAplicando] = useState(false);
  const [sel, setSel] = useState(0);
  const caja = useRef(null);
  const pv = useMemo(() => new Map(calc.preciosVenta.filas.map((x) => [x.sku, x])), [calc]);

  // "/" enfoca el buscador desde cualquier pantalla
  useEffect(() => {
    const k = (e) => {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); caja.current && caja.current.focus(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const res = useMemo(() => {
    const palabras = norm(q).split(/\s+/).filter(Boolean);
    if (!palabras.length) return [];
    return db.productos.filter((p) => { const t = norm(`${p.sku} ${p.producto} ${p.marca || ''}`); return palabras.every((w) => t.includes(w)); }).slice(0, 8);
  }, [q, db.productos]);

  const abrir = (sku) => { setFicha(sku); setAbierto(false); };
  const usar = async (x) => {
    setAplicando(true);
    const ok = await intentar(() => aplicarPrecios([x], db.config).then(() => true), `Precio actualizado: ${x.producto}`);
    setAplicando(false);
    if (ok) await recargar(['productos', 'lista']);
  };
  const ir = (tipo, sku) => { setFicha(null); setQ(''); hacer(tipo, { sku }); };

  return html`<div class="buscador">
    <div class="buscador-caja">
      <span class="buscador-ico"><${Icono} n="buscar" t=${16} /></span>
      <input ref=${caja} value=${q} role="combobox" aria-expanded=${abierto && !!q.trim()} aria-controls="buscador-res" aria-autocomplete="list"
        aria-activedescendant=${abierto && res[sel] ? 'br-' + sel : null} placeholder="Buscar producto…" title="Precio, existencia y costo de un producto. Atajo: tecla /" aria-label="Buscar producto"
        onInput=${(e) => { setQ(e.target.value); setAbierto(true); setSel(0); }} onFocus=${() => setAbierto(true)}
        onBlur=${() => setTimeout(() => setAbierto(false), 150)}
        onKeyDown=${(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel(Math.min(sel + 1, res.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(Math.max(sel - 1, 0)); }
          else if (e.key === 'Enter' && res[sel]) abrir(res[sel].sku);
          else if (e.key === 'Escape') { setQ(''); e.target.blur(); }
        }} />
      <kbd class="atajo" aria-hidden="true">/</kbd>
    </div>
    ${abierto && q.trim() ? html`<div class="buscador-res" id="buscador-res" role="listbox" aria-label="Productos">
      ${res.length ? res.map((p, i) => {
        const v = pv.get(p.sku) || {}, e = calc.existencias.get(p.sku) || {};
        return html`<button id=${'br-' + i} role="option" aria-selected=${i === sel} tabIndex="-1" class=${'br-item' + (i === sel ? ' on' : '')} onMouseDown=${(ev) => ev.preventDefault()} onClick=${() => abrir(p.sku)}>
          <span class="br-nom"><b>${p.producto}</b><small class="mono">${p.sku}</small></span>
          <span class="br-dato"><small>Precio</small><b>${fmt.money(v.base ?? v.precioVenta)}</b></span>
          <span class="br-dato"><small>Existencia</small><b>${fmt.cant(e.existencia ?? 0)}</b></span>
          <span class="br-dato ocultar-movil"><small>Costo hoy</small><b>${fmt.money(v.costoTotal)}</b></span>
          ${v.estatus === 'NEGADO' ? html`<${Badge} v="NEGADO" />` : null}
        </button>`;
      }) : html`<div class="br-vacio">Sin coincidencias</div>`}
    </div>` : null}
    ${ficha ? html`<${Ficha} sku=${ficha} calc=${calc} cfg=${db.config} aplicando=${aplicando} onUsar=${usar} onCerrar=${() => setFicha(null)}>
      <button class="btn" onClick=${() => ir('vender', ficha)}><${Icono} n="ventas" t=${16} />Vender</button>
      <button class="btn sec" onClick=${() => ir('cotizar', ficha)}><${Icono} n="documento" t=${16} />Cotizar</button>
    <//>` : null}
  </div>`;
}
