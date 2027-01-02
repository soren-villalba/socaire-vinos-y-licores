// Piezas de interfaz compartidas: formato de números, tablas, insignias, ventanas.
import { html, useState, useMemo, useEffect, useLayoutEffect, useRef } from 'https://cdn.jsdelivr.net/npm/htm@3.1.1/preact/standalone.module.js';
export * from 'https://cdn.jsdelivr.net/npm/htm@3.1.1/preact/standalone.module.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const fMoney = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fNum = (d) => new Intl.NumberFormat('es-MX', { minimumFractionDigits: d, maximumFractionDigits: d });

export const fmt = {
  money: (v) => (isNum(v) ? fMoney.format(v) : ''),
  num: (v, d = 0) => (isNum(v) ? fNum(d).format(v) : ''),
  cant: (v) => (isNum(v) ? fNum(Number.isInteger(v) ? 0 : 2).format(v) : ''),
  pct: (v, d = 1) => (isNum(v) ? fNum(d).format(v * 100) + '%' : ''),
  fecha: (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : ''),
};

const COLORES = {
  COMPRAR: 'verde', 'COMPRAR YA': 'verde', VENDER: 'verde', OK: 'verde', Recibido: 'verde',
  'CARO - ESPERAR': 'rojo', NEGADO: 'rojo', 'BAJO OBJETIVO': 'rojo', 'SIN COMPRAS': 'rojo', 'SKU no existe': 'rojo', 'PRECIO INVÁLIDO': 'rojo', 'FALTA FECHA': 'rojo',
  AJUSTADO: 'ambar', DUDOSO: 'ambar', 'REVISAR PRECIO DE VENTA': 'ambar', 'Por surtir': 'ambar', 'SKU NUEVO': 'azul',
  'REPONER (bajo mínimo)': 'azul', 'REPONER MÍNIMO (precio caro)': 'azul',
  Cuadra: 'verde', Merma: 'rojo', Sobrante: 'ambar', 'En barra': 'azul', Terminada: 'gris',
  NORMAL: 'gris', 'POCOS DATOS': 'gris', 'SIN DATOS': 'gris', 'YA CARGADO': 'gris', DUPLICADO: 'gris', IGNORAR: 'gris',
};
// Lo que se ve en pantalla (el valor interno no cambia): palabras que un usuario sin tecnicismos entiende.
export const ETIQUETA = { NEGADO: 'NO CUBRE COSTO', AJUSTADO: 'AJUSTE LEVE', 'REVISAR PRECIO DE VENTA': 'BARATO, REVISA TU PRECIO' };
export function Badge({ v }) {
  if (!v) return null;
  return html`<span class=${'badge ' + (COLORES[v] || 'gris')}>${ETIQUETA[v] || v}</span>`;
}

/** Glosario plegable con las palabras que más confunden. `claves`: cuáles mostrar. */
const TERMINOS = {
  nocubre: ['No cubre costo', 'Tu precio de venta actual ya no alcanza para pagar el costo de hoy más tu ganancia (margen). Conviene subirlo.'],
  ajuste: ['Ajuste leve', 'Tu precio quedó apenas por debajo de lo que pide el costo de hoy; está dentro de la tolerancia.'],
  vsprom: ['vs. promedio', 'Compara el precio de hoy con el promedio de los últimos días. Negativo (−) = hoy está más barato que de costumbre (bueno para comprar). Positivo (+) = más caro.'],
  camino: ['En camino', 'Botellas que ya pediste al proveedor y aún no marcas como Recibidas. No cuentan en lo que "Tengo" hasta que llegan.'],
  tengo: ['Tengo / Existencia', 'Botellas que hay en bodega ahora. "Tengo" en Decisiones ya suma lo que viene en camino.'],
  peps: ['PEPS', 'Primeras entradas, primeras salidas: al vender se cuenta primero el costo de las botellas más viejas que compraste.'],
  ieps: ['IEPS', 'Impuesto especial a bebidas alcohólicas; depende de los grados de alcohol (°GL). La página lo calcula sola.'],
  margenc: ['Margen sobre costo', 'Cuánto ganas comparado con lo que te costó. Ejemplo: costo $100, vendes en $118 = 18%.'],
  margenv: ['Margen sobre venta', 'Cuánto de lo que cobras es ganancia. Ejemplo: vendes en $118 y ganas $18 = 15.3%.'],
  pedir: ['Pedir', 'La cantidad ya viene sugerida para llegar al stock máximo del producto (máximo − lo que tengo). Puedes cambiarla o quitar la palomita.'],
  importe: ['Importe estimado', 'Botellas × precio de lista del proveedor, sin impuestos. No es lo que pagarás con IVA/IEPS.'],
};
export function Glosario({ claves }) {
  return html`<${Ayuda} t="Qué significan estas palabras"><dl class="glosario">${claves.map((k) => html`<dt>${TERMINOS[k][0]}</dt><dd>${TERMINOS[k][1]}</dd>`)}</dl><//>`;
}
export const signo = (v) => (isNum(v) ? (v < 0 ? 'neg' : v > 0 ? 'pos' : '') : '');

/**
 * Tabla con orden por columna. En celular se ve como tarjetas.
 * cols: [{k, t (título), f (formato: 'money'|'pct'|'num'|'fecha'|'cant'|función), cls, sort:false, principal:true}]
 */
export function Tabla({ cols, filas, clave = (f, i) => i, onFila, vacio = 'Sin datos', pie, maxFilas = 500 }) {
  const [orden, setOrden] = useState(null);
  const [mostrar, setMostrar] = useState(maxFilas);
  const ordenadas = useMemo(() => {
    if (!orden) return filas;
    const c = cols.find((x) => x.k === orden.k);
    const val = c.v || ((f) => f[c.k]);
    return [...filas].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === y) return 0;
      if (x === null || x === undefined || x === '') return 1;
      if (y === null || y === undefined || y === '') return -1;
      return (x < y ? -1 : 1) * orden.dir;
    });
  }, [filas, orden, cols]);
  const celda = (c, f) => {
    const v = c.v ? c.v(f) : f[c.k];
    if (typeof c.f === 'function') return c.f(v, f);
    if (c.f && fmt[c.f]) return fmt[c.f](v);
    return v ?? '';
  };
  if (!filas.length) return html`<div class="vacio">${vacio}</div>`;
  return html`<div class="tabla-wrap">
    <table class="tabla">
      <thead><tr>${cols.map((c) => { const activo = orden && orden.k === c.k;
        return html`<th class=${(c.cls || '') + (c.f && c.f !== 'fecha' && typeof c.f === 'string' ? ' der' : '')} aria-sort=${activo ? (orden.dir > 0 ? 'ascending' : 'descending') : null}>
        ${c.th ? c.th : c.sort === false || !c.t ? c.t : html`<button type="button" class="th-btn" title=${`Ordenar por ${c.t}`}
          onClick=${() => setOrden(activo ? { k: c.k, dir: -orden.dir } : { k: c.k, dir: 1 })}>${c.t}${activo ? (orden.dir > 0 ? ' ▲' : ' ▼') : ''}</button>`}</th>`; })}</tr></thead>
      <tbody>${ordenadas.slice(0, mostrar).map((f, i) => html`<tr key=${clave(f, i)} class=${onFila ? 'click' : ''} onClick=${onFila ? () => onFila(f) : null}
        tabIndex=${onFila ? 0 : null} onKeyDown=${onFila ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onFila(f); } } : null}>
        ${cols.map((c) => html`<td data-l=${c.t} class=${(c.cls || '') + (c.f && c.f !== 'fecha' && typeof c.f === 'string' ? ' der' : '') + (c.principal ? ' principal' : '') + (c.color ? ' ' + c.color(f) : '')}>${celda(c, f)}</td>`)}
      </tr>`)}</tbody>
      ${pie ? html`<tfoot><tr>${cols.map((c) => html`<td data-l=${c.t} class=${c.f && typeof c.f === 'string' && c.f !== 'fecha' ? 'der' : ''}>${pie[c.k] !== undefined ? (c.f && fmt[c.f] && typeof pie[c.k] !== 'string' ? fmt[c.f](pie[c.k]) : pie[c.k]) : ''}</td>`)}</tr></tfoot>` : null}
    </table>
    ${ordenadas.length > mostrar ? html`<button class="btn sec mas" onClick=${() => setMostrar(mostrar + 500)}>Mostrar más (${ordenadas.length - mostrar} restantes)</button>` : null}
  </div>`;
}

const ENFOCABLES = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
export function Modal({ titulo, ayuda, onCerrar, children, ancho }) {
  const caja = useRef(null);
  const idTitulo = useMemo(() => 'm' + Math.random().toString(36).slice(2), []);
  useEffect(() => {
    const antes = document.activeElement;
    const el = caja.current;
    // Foco al primer campo (o al primer botón del cuerpo); la X queda al final del recorrido
    const primero = el && (el.querySelector('[data-foco]') || el.querySelector('.modal-cuerpo input:not([type=checkbox]), .modal-cuerpo select, .modal-cuerpo textarea') || el.querySelector('.modal-cuerpo ' + ENFOCABLES.split(', ').join(', .modal-cuerpo ')));
    (primero || el).focus();
    const k = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onCerrar(); return; }
      if (e.key !== 'Tab' || !el) return;
      const xs = [...el.querySelectorAll(ENFOCABLES)];
      if (!xs.length) return;
      const a = xs[0], z = xs[xs.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', k); if (antes && antes.focus && document.contains(antes)) antes.focus(); };
  }, []);
  return html`<div class="modal-fondo" onClick=${(e) => e.target === e.currentTarget && onCerrar()}>
    <div class="modal" ref=${caja} tabIndex="-1" role="dialog" aria-modal="true" aria-labelledby=${idTitulo} style=${ancho ? `max-width:${ancho}` : ''}>
      <div class="modal-cab"><div class="modal-t"><h3 id=${idTitulo}>${titulo}</h3>${ayuda ? html`<${Info}>${ayuda}<//>` : null}</div><button class="x" onClick=${onCerrar} aria-label="Cerrar">×</button></div>
      <div class="modal-cuerpo">${children}</div>
    </div>
  </div>`;
}

/** Campo con su etiqueta. `ayuda`: explicación, detrás del ícono (i). `nota`: dato o advertencia que debe verse siempre.
 *  El ícono va al final del <label> (el CSS lo sube junto al título) para que tocar el título siga enfocando el campo. */
export function Campo({ t, children, ayuda, nota, cls }) {
  return html`<label class=${'campo ' + (ayuda ? 'con-info ' : '') + (cls || '')}><span>${t}</span>${children}${nota ? html`<small>${nota}</small>` : null}${ayuda ? html`<${Info}>${ayuda}<//>` : null}</label>`;
}

// Entrada numérica que acepta "1,234.50", "$300", "10%"
export function NumInput({ value, onInput, pct = false, placeholder, min, paso = 'any', autoFocus }) {
  const [txt, setTxt] = useState(value === null || value === undefined ? '' : String(pct ? round6(value * 100) : value));
  const ultimo = useRef(value);
  useEffect(() => {
    if (value !== ultimo.current) {
      setTxt(value === null || value === undefined ? '' : String(pct ? round6(value * 100) : value));
      ultimo.current = value;
    }
  }, [value]);
  return html`<input type="text" inputmode="decimal" value=${txt} placeholder=${placeholder} autoFocus=${autoFocus}
    onInput=${(e) => {
      setTxt(e.target.value);
      const t = e.target.value.replace(/[$,%\s]/g, '');
      const n = t === '' ? null : Number(t);
      const v = n === null || !Number.isFinite(n) ? null : pct ? n / 100 : n;
      ultimo.current = v;
      onInput(v);
    }} />`;
}
const round6 = (v) => Math.round(v * 1e6) / 1e6;

// Selector de producto con búsqueda (SKU o nombre)
// alEscribir (opcional): la lista solo orienta; no se abre hasta que se escribe algo y junta las presentaciones de un mismo producto.
// onCodigo (opcional): recibe lo escrito al presionar Enter (la pistola teclea el código y Enter). Si regresa true, ya lo atendió.
export function SelProducto({ productos, value, onChange, placeholder = 'Buscar producto o SKU…', onCodigo, onNuevo, alEscribir }) {
  const prod = productos.find((p) => p.sku === value);
  const nombre = (p) => `${p.producto} · ${p.sku}`;
  const [txt, setTxt] = useState(prod ? nombre(prod) : value || '');
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState(0);
  const caja = useRef(null);
  // Sincroniza con el valor de fuera, pero sin borrar lo que la persona está escribiendo.
  useEffect(() => {
    const p = productos.find((x) => x.sku === value);
    if (p) setTxt(nombre(p));
    else if (document.activeElement !== caja.current) setTxt(value || '');
  }, [value, productos]);
  // Lista propia (no <datalist>): cada palabra escrita debe estar en el nombre o en el SKU, sin importar mayúsculas ni acentos.
  const sinAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const opciones = useMemo(() => {
    const palabras = sinAcento(txt).split(/\s+/).filter(Boolean);
    const lista = palabras.length ? productos.filter((p) => { const h = sinAcento(nombre(p)); return palabras.every((w) => h.includes(w)); }) : productos;
    if (!alEscribir) return lista.slice(0, 12);
    return [...lista].sort((a, b) => a.producto.localeCompare(b.producto, 'es', { numeric: true }) || (a.presentacion_ml || 0) - (b.presentacion_ml || 0)).slice(0, 30);
  }, [txt, productos, alEscribir]);
  const visible = abierto && (!alEscribir || !!txt.trim());
  // Los ml van aparte solo si el nombre no los trae
  const ml = (p) => (alEscribir && p.presentacion_ml && !/\d\s*(ml|l|lt)\b/i.test(p.producto) ? ` ${fmt.num(p.presentacion_ml)} ml` : '');
  const elegir = (p) => { setTxt(nombre(p)); setAbierto(false); onChange(p.sku); };
  const tecla = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAbierto(true); setPos((pos + 1) % Math.max(1, opciones.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setPos((pos - 1 + opciones.length) % Math.max(1, opciones.length)); }
    else if (e.key === 'Enter' && onCodigo && txt.trim() && onCodigo(txt.trim())) { e.preventDefault(); setAbierto(false); const p0 = productos.find((p) => p.sku === value); setTxt(p0 ? nombre(p0) : ''); }
    else if (e.key === 'Enter' && visible && opciones[pos]) { e.preventDefault(); elegir(opciones[pos]); }
    else if (e.key === 'Escape') setAbierto(false);
  };
  return html`<span class="selprod">
    <input ref=${caja} role="combobox" aria-expanded=${visible} autocomplete="off" value=${txt} placeholder=${placeholder}
      onFocus=${() => setAbierto(true)}
      onBlur=${() => setTimeout(() => setAbierto(false), 150)}
      onKeyDown=${tecla}
      onInput=${(e) => {
        const t = e.target.value;
        setTxt(t); setAbierto(true); setPos(0);
        const m = productos.find((p) => nombre(p) === t || p.sku === t.trim());
        onChange(m ? m.sku : null);
      }} />
    ${visible ? html`<ul class="selprod-lista" role="listbox">
      ${opciones.length ? opciones.map((p, i) => html`<li role="option" key=${p.sku} class=${i === pos ? 'on' : ''}
        onMouseDown=${(e) => { e.preventDefault(); elegir(p); }} onClick=${(e) => { e.preventDefault(); e.stopPropagation(); }}>${p.producto}${ml(p)}<small>${p.sku}</small></li>`)
        : html`<li class="vacio">No encontré ese producto. Prueba con otra palabra del nombre.</li>`}
      ${onNuevo && txt.trim() && !productos.some((p) => nombre(p) === txt) ? html`<li role="option" class="selprod-nuevo"
        onMouseDown=${(e) => { e.preventDefault(); setAbierto(false); onNuevo(txt.trim()); }} onClick=${(e) => { e.preventDefault(); e.stopPropagation(); }}>Dar de alta como producto nuevo: <b>${txt.trim()}</b></li>` : null}
    </ul>` : null}
  </span>`;
}

// Avisos flotantes
let _toast = () => {};
export function Toasts() {
  const [lista, setLista] = useState([]);
  _toast = (msg, tipo = 'ok') => {
    const id = Math.random();
    setLista((l) => [...l, { id, msg, tipo }]);
    setTimeout(() => setLista((l) => l.filter((x) => x.id !== id)), tipo === 'error' ? 7000 : 3500);
  };
  return html`<div class="toasts" role="status" aria-live="polite">${lista.map((t) => html`<div class=${'toast ' + t.tipo} key=${t.id}>${t.msg}</div>`)}</div>`;
}
export const toast = (m, t) => _toast(m, t);

// Ejecuta una acción mostrando error si falla
export async function intentar(fn, ok) {
  try {
    const r = await fn();
    if (ok) toast(ok);
    return r;
  } catch (e) {
    console.error(e);
    toast(e.message || String(e), 'error');
    return undefined;
  }
}

export function Chips({ items }) {
  return html`<div class="chips">${items.map((i) => (i.onClick
    ? html`<button type="button" class=${'chip ' + (i.c || '')} onClick=${i.onClick} title=${`Ver solo: ${i.t}`}><b>${i.v}</b><span>${i.t}</span></button>`
    : html`<div class=${'chip ' + (i.c || '')}><b>${i.v}</b><span>${i.t}</span></div>`))}</div>`;
}

/** Ícono (i): el texto solo se ve al tocarlo, en una ventanita que se cierra al tocar fuera o con Escape. */
export function Info({ children, t = 16 }) {
  const [ver, setVer] = useState(false), caja = useRef(null), txt = useRef(null);
  useLayoutEffect(() => {
    if (!ver) return;
    const e = txt.current, cerrar = () => setVer(false);
    const poner = () => {
      const b = caja.current.querySelector('button').getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
      if (b.bottom < 0 || b.top > H) return cerrar(); // el ícono ya no está a la vista
      e.style.maxHeight = e.style.top = e.style.bottom = '';
      e.style.left = Math.max(12, Math.min(b.left - 10, W - e.offsetWidth - 12)) + 'px';
      const abajo = H - b.bottom - 18, arriba = b.top - 18, sube = e.offsetHeight > abajo && arriba > abajo;
      e.style.maxHeight = (sube ? arriba : abajo) + 'px';
      if (sube) e.style.bottom = H - b.top + 6 + 'px'; else e.style.top = b.bottom + 6 + 'px';
    };
    poner();
    const fuera = (x) => { if (!caja.current || !(caja.current.contains(x.target) || (x.type === 'focusin' && x.target.contains(caja.current)))) cerrar(); };
    const mover = (x) => { if (x.target !== e) poner(); };
    // En captura y sin dejarla pasar: Escape cierra solo el texto, no la ventana donde está.
    const tecla = (x) => { if (x.key === 'Escape') { x.stopPropagation(); cerrar(); } };
    document.addEventListener('pointerdown', fuera); document.addEventListener('focusin', fuera); document.addEventListener('keydown', tecla, true);
    window.addEventListener('scroll', mover, true); window.addEventListener('resize', poner);
    return () => {
      document.removeEventListener('pointerdown', fuera); document.removeEventListener('focusin', fuera); document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('scroll', mover, true); window.removeEventListener('resize', poner);
    };
  }, [ver]);
  // Dentro de un <label> o de un renglón que abre algo, tocar el texto no debe activar nada más (los enlaces sí).
  return html`<span class="info" ref=${caja} onClick=${(e) => { e.stopPropagation(); if (!e.target.closest('a')) e.preventDefault(); }}>
    <button type="button" class=${'ayuda-btn' + (ver ? ' on' : '')} title="Más información" aria-label="Más información" aria-expanded=${ver} onClick=${() => setVer(!ver)}><${Icono} n="info" t=${t} /></button>
    ${ver ? html`<span class="info-txt" role="note" ref=${txt}>${children}</span>` : null}</span>`;
}

/** Encabezado de pantalla. `ayuda`: para qué sirve y cómo funciona, detrás del ícono (i). `sub`: solo datos del momento (fecha, conteo, estado). */
export function Cab({ titulo, sub, ayuda, children }) {
  return html`<div class="cab"><div>
      <div class="cab-t"><h1>${titulo}</h1>${ayuda ? html`<${Info} t=${18}>${ayuda}<//>` : null}</div>
      ${sub ? html`<p class="sub">${sub}</p>` : null}
    </div><div class="acciones">${children}</div></div>`;
}

/** Ayuda en línea: un enlace pequeño "(i) texto" que despliega la explicación. */
export function Ayuda({ t = 'Cómo se calcula', children }) {
  const [ver, setVer] = useState(false);
  return html`<div class="ayuda-linea">
    <button class="ayuda-link" aria-expanded=${ver} onClick=${() => setVer(!ver)}><${Icono} n="info" t=${14} />${t}</button>
    ${ver ? html`<div class="ayuda-txt">${children}</div>` : null}
  </div>`;
}

// Confirmación con la ventana de la app (en lugar de la del navegador). Uso: if (!(await confirmar('¿Borrar…?'))) return;
let _confirmar = () => Promise.resolve(false);
export const confirmar = (mensaje, op = {}) => _confirmar(mensaje, op);
export function Confirmaciones() {
  const [p, setP] = useState(null);
  _confirmar = (mensaje, { titulo = 'Confirmar', ok = 'Sí, continuar', peligro = false } = {}) =>
    new Promise((resolve) => setP({ mensaje, titulo, ok, peligro, resolve }));
  if (!p) return null;
  const cerrar = (v) => { p.resolve(v); setP(null); };
  return html`<${Modal} titulo=${p.titulo} onCerrar=${() => cerrar(false)}>
    <p class="confirma-txt">${p.mensaje}</p>
    ${p.peligro
      // Borrar: el foco empieza en Cancelar y el botón rojo queda aparte, a la derecha
      ? html`<div class="barra-accion">
          <button class="btn sec" data-foco onClick=${() => cerrar(false)}>Cancelar</button>
          <button class="btn peligro" onClick=${() => cerrar(true)}>${p.ok}</button>
        </div>`
      : html`<div class="barra-accion">
          <button class="btn" data-foco onClick=${() => cerrar(true)}>${p.ok}</button>
          <button class="btn sec" onClick=${() => cerrar(false)}>Cancelar</button>
        </div>`}
  <//>`;
}

export function Filtro({ opciones, valor, onCambio }) {
  return html`<div class="filtro" role="group">${opciones.map((o) => html`<button type="button" class=${'fbtn' + (valor === o.v ? ' on' : '')} aria-pressed=${valor === o.v} onClick=${() => onCambio(o.v)}>${o.t}</button>`)}</div>`;
}

/** Pestañas de navegación (mismo aspecto en Decisiones, Análisis y Productos). items: [{ href, t, on }] */
export function Pestanas({ items, etiqueta }) {
  // En el celular no caben todas: la elegida siempre queda a la vista.
  const ref = useRef(), on = items.findIndex((x) => x.on);
  useEffect(() => { const n = ref.current, a = n && n.children[on]; if (a) n.scrollLeft = a.offsetLeft - n.offsetLeft - (n.clientWidth - a.offsetWidth) / 2; }, [on]);
  return html`<nav class="pestanas" ref=${ref} aria-label=${etiqueta}>${items.map((x) => html`<a href=${x.href} class=${x.on ? 'on' : ''} aria-current=${x.on ? 'page' : null}>${x.t}</a>`)}</nav>`;
}

/** Acciones poco usadas, guardadas detrás de un botón "Más". */
export function MenuMas({ children, t = 'Más' }) {
  return html`<details class="menu-mas" onClick=${(e) => { if (e.target.closest('.menu-lista button')) e.currentTarget.removeAttribute('open'); }}>
    <summary class="btn sec">${t}</summary><div class="menu-lista">${children}</div>
  </details>`;
}

export function descargar(nombre, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------- Tema claro / oscuro ----------
const oscuroSistema = () => window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
export const temaActual = () => document.documentElement.dataset.theme || (oscuroSistema() ? 'dark' : 'light');
function aplicarTema(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('cp_tema', t); } catch {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = t === 'dark' ? '#141217' : '#662d91';
  window.dispatchEvent(new Event('cp-tema'));
}
/** Avisa cuando cambia el tema (por el interruptor o por el sistema). */
export function useTema() {
  const [t, setT] = useState(temaActual);
  useEffect(() => {
    const h = () => setT(temaActual());
    window.addEventListener('cp-tema', h);
    const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (mq && mq.addEventListener) mq.addEventListener('change', h);
    return () => { window.removeEventListener('cp-tema', h); if (mq && mq.removeEventListener) mq.removeEventListener('change', h); };
  }, []);
  return t;
}
export function TemaSwitch() {
  const t = useTema();
  const oscuro = t === 'dark';
  return html`<button class="tema-switch" role="switch" aria-checked=${oscuro} title=${oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
    onClick=${() => aplicarTema(oscuro ? 'light' : 'dark')}>
    <${Icono} n=${oscuro ? 'luna' : 'sol'} /><span>Modo oscuro</span><span class="pista" aria-hidden="true"><span class="perilla"></span></span>
  </button>`;
}

/** Cambio entre Barra y Cocina, igual en las dos. Solo se pone a quien tiene acceso a ambas; en: 'barra' | 'cocina' (dónde está). */
export function CambioApp({ en }) {
  return html`<nav class="cambio-app" aria-label="Sistema">${[['barra', 'Barra', 'botella', '../'], ['cocina', 'Cocina', 'cubiertos', 'cocina/']].map(([k, t, i, href]) =>
    k === en ? html`<span class="on" aria-current="true"><${Icono} n=${i} t=${16} />${t}</span>` : html`<a href=${href}><${Icono} n=${i} t=${16} />${t}</a>`)}</nav>`;
}

/** Cuenta de la persona: contraseña y salir; en el celular también el modo oscuro, porque ahí no hay panel izquierdo. Se cierra al elegir, al tocar fuera o con Escape. */
export function MenuCuenta({ correo, onClave, onSalir }) {
  const ref = useRef();
  useEffect(() => {
    const cerrar = () => ref.current && ref.current.removeAttribute('open');
    const fuera = (e) => { if (ref.current && !ref.current.contains(e.target)) cerrar(); };
    const tecla = (e) => { if (e.key === 'Escape' && ref.current && ref.current.open) { cerrar(); ref.current.querySelector('summary').focus(); } };
    document.addEventListener('click', fuera); document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('click', fuera); document.removeEventListener('keydown', tecla); };
  }, []);
  return html`<details class="menu-mas cuenta" ref=${ref} onClick=${(e) => { if (e.target.closest('.menu-lista button')) e.currentTarget.removeAttribute('open'); }}>
    <summary title=${correo}><${Icono} n="persona" /><span class="cuenta-correo">${correo}</span><${Icono} n="abrir" t=${15} /></summary>
    <div class="menu-lista"><small>${correo}</small><${TemaSwitch} />${onClave ? html`<button type="button" onClick=${onClave}><${Icono} n="llave" t=${16} />Mi contraseña</button>` : null}${onSalir ? html`<button type="button" onClick=${onSalir}><${Icono} n="salir" t=${16} />Salir</button>` : null}</div>
  </details>`;
}

/** Oculta o muestra el panel izquierdo (solo en pantallas anchas; en celular manda la barra de abajo). Se recuerda en este equipo. */
export function BotonPanel() {
  const [oculto, setOculto] = useState(document.documentElement.dataset.panel === 'oculto');
  const cambiar = () => {
    const n = !oculto;
    if (n) document.documentElement.dataset.panel = 'oculto'; else delete document.documentElement.dataset.panel;
    try { localStorage.setItem('cp_panel', n ? 'oculto' : 'visible'); } catch {}
    setOculto(n);
  };
  const t = oculto ? 'Mostrar panel' : 'Ocultar panel';
  return html`<button type="button" class="boton-panel" aria-expanded=${!oculto} aria-label=${t} title=${t} onClick=${cambiar}><${Icono} n="panel" t=${18} /></button>`;
}

// ---------- Identidad: logo e íconos ----------
const BOTELLA = 'M-8-80H8v8H6v22c0 8 14 12 14 27v95q0 8-8 8h-24q-8 0-8-8v-95c0-15 14-19 14-27v-22h-2z';

/** Logo Grupo 10 Roduc. Usa los colores del tema (se adapta a modo oscuro). */
export function Logo({ ancho = 180 }) {
  return html`<svg class="logo-svg" viewBox="0 -4 360 156" width=${ancho} role="img" aria-label="Grupo 10 Roduc">
    <path class="l-linea" d="M8 52h344M8 88h344" />
    <g transform="translate(180 70)" class="l-botella">
      <path d=${BOTELLA} transform="rotate(-38)" /><path d=${BOTELLA} transform="rotate(38)" />
    </g>
    <g class="l-texto"><text x="64" y="79" font-size="25" letter-spacing="1">GRUPO</text>
      <text x="296" y="79" font-size="25" letter-spacing="1">RODUC</text>
      <text x="180" y="93" font-size="64" class="l-diez">10</text></g>
  </svg>`;
}

// Íconos de línea (24×24, trazo). Solo los necesarios.
const ICONOS = {
  inicio: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  subir: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  tablero: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  lista_check: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
  etiqueta: '<path d="M12 2H2v10l9.3 9.3a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7" cy="7" r="1.2"/>',
  documento: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8M16 17H8M10 9H8"/>',
  ventas: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
  carrito: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2 2h2l2.7 12.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L22 7H5.1"/>',
  barras: '<path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/>',
  botella: '<path d="M10 2h4v4c0 1 3 2 3 6v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-8c0-4 3-5 3-6z"/><path d="M7 14h10"/>',
  grafica: '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>',
  lista: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  caja: '<path d="M21 8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.7z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
  ajustes: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  datos: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  edificio: '<path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M15 9h3a2 2 0 0 1 2 2v10M2 21h20M8 7h3M8 11h3M8 15h3"/>',
  usuarios: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 4.3a4 4 0 0 1 0 7.4M22 21v-1a6 6 0 0 0-4-5.7"/>',
  persona: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  llave: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M16 7l3 3"/>',
  abrir: '<path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>',
  cubiertos: '<path d="M3 2v7a3 3 0 0 0 3 3h2a3 3 0 0 0 3-3V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6a2 2 0 0 0 2 2zM21 15v7"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  luna: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  buscar: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  salir: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  derecha: '<path d="m9 18 6-6-6-6"/>',
  codigo: '<path d="M3 5v14M7 5v14M11 5v14M15 5v14M19 5v14M21 5v14" stroke-width="1.6"/>',
};
export function Icono({ n, t = 18 }) {
  return html`<svg class="ico" width=${t} height=${t} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ICONOS[n] || '' }}></svg>`;
}
