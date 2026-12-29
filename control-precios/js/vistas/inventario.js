// Inventario con pistola de códigos de barras: escanear, conteo físico, códigos por producto y movimientos.
// La existencia sigue siendo: compras recibidas − ventas ± ajustes (en botellas). Aquí solo se registran códigos y ajustes.
import { html, useState, useMemo, useEffect, useRef, fmt, Tabla, Chips, Cab, Campo, NumInput, Modal, SelProducto, Filtro, intentar, toast, confirmar, Icono, Badge } from '../ui.js';
import { insertar, borrar, sb, rpc } from '../datos.js';
import { hoyISO } from '../calc.js';
import { codigoLegible } from '../barras.js';
import { movimientosConteo, historialDe, detalleMov, TIPOS_MOV } from '../bitacora.js';
import { hayVariasUbicaciones, existenciaEn, ubicacionPrincipal, ubDeBotella, capturasDe } from '../ubicaciones.js';
import { etiquetadasEnAlmacen } from '../salida.js';
import { CampoUbicacion, useUbicacion, ubParaGuardar, nombreUbicacion } from './ubicacion-ui.js';
import { BotonPegar } from './pegar.js';

export const norm = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const limpio = (t) => String(t || '').replace(/[\r\n\t]/g, '').trim();

/** Busca un código escaneado: primero en cp_codigos; si no, un SKU escrito igual. Regresa { p, unidades, tipo } o null. */
export function buscarCodigo(db, texto) {
  const c = limpio(texto);
  if (!c) return null;
  // Código único de una botella (etiqueta propia): equivale a una botella de ese producto.
  const sinEsp = c.replace(/[\s-]/g, ''); // por si se teclea con espacios, como se imprime abajo de las barras
  const uni = (db.unidades || []).find((x) => x.serie === c || x.serie === sinEsp);
  if (uni) { const p = db.productos.find((x) => x.sku === uni.sku); return p ? { p, unidades: 1, tipo: 'botella', serie: uni.serie, unidad: uni } : null; }
  const cod = (db.codigos || []).find((x) => x.codigo === c);
  if (cod) { const p = db.productos.find((x) => x.sku === cod.sku); return p ? { p, unidades: cod.unidades, tipo: cod.tipo } : null; }
  const p = db.productos.find((x) => x.sku.toLowerCase() === c.toLowerCase());
  return p ? { p, unidades: 1, tipo: 'botella' } : null;
}

// Pitido corto al leer un código (confirmación sin mirar la pantalla)
let _audio;
export function pitido(ok = true) {
  try {
    _audio = _audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = _audio.createOscillator(), g = _audio.createGain();
    o.frequency.value = ok ? 880 : 220; g.gain.value = 0.08;
    o.connect(g); g.connect(_audio.destination); o.start(); o.stop(_audio.currentTime + (ok ? 0.08 : 0.25));
  } catch {}
}

/** Campo para la pistola: Enter = código leído. Mantiene el foco para el siguiente escaneo. */
export function CampoEscaneo({ onCodigo, placeholder = 'Escanea un código o escríbelo y presiona Enter' }) {
  const ref = useRef(null);
  useEffect(() => { ref.current && ref.current.focus(); }, []);
  // Campo sin estado: la pistola escribe en milisegundos y manda Enter; se lee el valor directo del campo para no perder códigos.
  const enviar = () => {
    const el = ref.current;
    if (!el) return;
    const c = limpio(el.value);
    el.value = '';
    el.focus();
    if (c) onCodigo(c);
  };
  return html`<div class="escaner">
    <span class="escaner-ico"><${Icono} n="buscar" t=${20} /></span>
    <input ref=${ref} autoComplete="off" inputmode="text" placeholder=${placeholder} aria-label="Código de barras"
      onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); enviar(); } }} />
    <button class="btn" onClick=${enviar}>Buscar</button>
  </div>`;
}

/** Ventana para ligar un código nuevo a un producto. */
export function LigarCodigo({ db, codigo, onCerrar, onListo }) {
  const [sku, setSku] = useState(null);
  const [cod, setCod] = useState(codigo || '');
  const [tipo, setTipo] = useState('botella');
  const [uni, setUni] = useState(1);
  const [guardando, setGuardando] = useState(false);
  // Con el código ya escaneado, lo siguiente es elegir el producto: el foco va directo ahí.
  useEffect(() => { if (codigo) setTimeout(() => { const i = document.querySelector('.modal .selprod input'); if (i) i.focus(); }, 30); }, []);
  const cambiaTipo =(t) => { setTipo(t); setUni(t === 'caja' ? (uni > 1 ? uni : 6) : 1); };
  const guardar = async () => {
    const c = limpio(cod);
    if (!sku) return toast('Elige el producto', 'error');
    if (!c) return toast('Falta el código', 'error');
    if (!(uni > 0)) return toast('Las botellas por pieza deben ser mayores a 0', 'error');
    setGuardando(true);
    const r = await intentar(() => insertar('cp_codigos', [{ sku, codigo: c, tipo, unidades: tipo === 'botella' ? 1 : uni }]), 'Código guardado');
    setGuardando(false);
    if (r) onListo(c);
  };
  return html`<${Modal} titulo="Ligar código a un producto" onCerrar=${onCerrar}>
    <div class="rejilla2">
      <${Campo} t="Código de barras"><input value=${cod} onInput=${(e) => setCod(e.target.value)} placeholder="Escanéalo aquí" /><//>
      <${Campo} t="Producto"><${SelProducto} productos=${db.productos} value=${sku} onChange=${setSku} /><//>
      <${Campo} t="Es de…"><select value=${tipo} onChange=${(e) => cambiaTipo(e.target.value)}>
        <option value="botella" selected=${tipo === 'botella'}>Una botella</option><option value="caja" selected=${tipo === 'caja'}>Una caja</option></select><//>
      <${Campo} t="Botellas que trae" ayuda=${tipo === 'caja' ? 'Al escanear la caja se suman estas botellas.' : 'Una botella = 1.'}>
        ${tipo === 'caja' ? html`<${NumInput} value=${uni} onInput=${setUni} />` : html`<input value="1" disabled />`}<//>
    </div>
    <div class="barra-accion"><button class="btn" disabled=${guardando} onClick=${guardar}>Guardar código</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
  <//>`;
}

function Pestana({ children }) { return html`<div class="inv">${children}</div>`; }

// ---------------------------------------------------------------- Escanear (consulta)
export function InvEscaneo({ db, calc, recargar }) {
  const [hist, setHist] = useState([]);
  const [ligar, setLigar] = useState(null);
  const pv = useMemo(() => new Map(calc.preciosVenta.filas.map((x) => [x.sku, x])), [calc]);
  const leer = (c) => {
    const r = buscarCodigo(db, c);
    if (!r) { pitido(false); setHist((h) => [{ c, ok: false, t: Date.now() }, ...h].slice(0, 12)); setLigar(c); return; }
    pitido(true);
    setHist((h) => [{ c, ok: true, p: r.p, tipo: r.tipo, unidades: r.unidades, unidad: r.unidad || null, t: Date.now() }, ...h].slice(0, 12));
  };
  const u = hist.find((h) => h.ok);
  const e = u ? calc.existencias.get(u.p.sku) || {} : null;
  const v = u ? pv.get(u.p.sku) || {} : null;
  const bajo = u && u.p.stock_min !== null && u.p.stock_min !== undefined && e.existencia < u.p.stock_min;
  return html`<${Pestana}>
    <${Cab} titulo="Escanear" sub="Pasa la pistola por una botella o caja para ver su precio y existencia."
      ayuda="Cada botella o caja trae un código de barras. La primera vez que escanees uno que la app no conoce, te pedirá ligarlo a un producto; después se reconoce solo.">
    <//>
    <${CampoEscaneo} onCodigo=${leer} />
    ${u ? html`<div class="tarjeta esc-card">
      <div class="esc-tit"><div><h2>${u.p.producto}</h2><small class="mono">${u.p.sku}</small></div>
        <${Badge} v=${u.tipo === 'caja' ? `CAJA ×${u.unidades}` : 'BOTELLA'} /></div>
      <div class="rejilla4 esc-datos">
        <div><small>Existencia</small><b class=${bajo ? 'neg' : ''}>${fmt.cant(e.existencia ?? 0)}</b></div>
        <div><small>En camino</small><b>${fmt.cant(e.porSurtir ?? 0)}</b></div>
        <div><small>Precio de venta</small><b>${fmt.money(v.base ?? v.precioVenta)}</b></div>
        <div><small>Costo hoy</small><b>${fmt.money(v.costoTotal)}</b></div>
      </div>
      ${bajo ? html`<div class="aviso ambar">Existencia por debajo del mínimo (${fmt.cant(u.p.stock_min)}).</div>` : null}
      ${hayVariasUbicaciones(db.ubicaciones) ? html`<p class="nota">Por ubicación: ${(db.ubicaciones || []).filter((x) => x.activa !== false).map((x) => html`<b key=${x.id}>${x.nombre}</b> ${fmt.cant(existenciaEn(calc.porUbicacion, u.p.sku, x.id))} · `)}en tránsito ${fmt.cant(calc.porUbicacion.transito.get(u.p.sku) || 0)}</p>` : null}
    </div>
    ${u.unidad ? html`<${FichaBotella} key=${u.unidad.id + '-' + u.t} u=${(db.unidades || []).find((x) => x.id === u.unidad.id) || u.unidad} db=${db} recargar=${recargar} />` : null}` : html`<p class="nota">Aún no has escaneado nada.</p>`}
    ${hist.length ? html`<h3 class="esc-h">Últimos escaneos</h3><ul class="esc-hist">${hist.map((h) => html`<li key=${h.t} class=${h.ok ? '' : 'mal'}>
      <span class="mono">${h.c}</span>${h.ok ? html`<span>${h.p.producto}</span>` : html`<span>Código no registrado <button class="enlace" onClick=${() => setLigar(h.c)}>Ligarlo</button></span>`}</li>`)}</ul>` : null}
    ${ligar ? html`<${LigarCodigo} db=${db} codigo=${ligar} onCerrar=${() => setLigar(null)} onListo=${async () => { setLigar(null); await recargar(['inventario']); }} />` : null}
  <//>`;
}

export const ESTADO_BOTELLA = { en_almacen: 'En almacén', vendida: 'Vendida', merma: 'Merma', muestra: 'Muestra', en_transito: 'En tránsito', extraviada: 'Extraviada' };
/** Movimientos de la bitácora de una botella: en demo vienen en db.unidad_movs; en la página real se leen al abrir la ficha. */
function useMovimientos(u, db) {
  const [movs, setMovs] = useState(null); // null = cargando; [] = sin movimientos; { error }
  useEffect(() => {
    if (db && db.unidad_movs) { setMovs(historialDe(db.unidad_movs, u.id)); return; }
    let vivo = true;
    sb.from('cp_unidad_movs').select('*').eq('unidad_id', u.id).order('creado').order('id')
      .then(({ data, error }) => { if (vivo) setMovs(error ? { error: error.message } : historialDe(data, u.id)); });
    return () => { vivo = false; };
  }, [u.id, u.estado, u.impresa, db && db.unidad_movs]);
  return movs;
}

/** Historial de una botella con código único: cuándo llegó, de qué pedido y, si se vendió, a quién, cuándo y en cuánto. */
export function FichaBotella({ u, db, recargar }) {
  const movs = useMovimientos(u, db);
  const [accion, setAccion] = useState(null); // 'deshacer' | 'merma' | 'muestra'
  const color = { en_almacen: 'verde', vendida: 'azul', merma: 'rojo', muestra: 'ambar', en_transito: 'ambar', extraviada: 'rojo' }[u.estado] || 'gris';
  const fila = (t, v) => html`<div><small>${t}</small><b>${v}</b></div>`;
  const varias = hayVariasUbicaciones(db.ubicaciones);
  const principalId = (ubicacionPrincipal(db.ubicaciones) || {}).id ?? null;
  // Si va en un traspaso abierto: cuál, de dónde a dónde
  const vinculo = u.estado === 'en_transito' ? (db.traspasos || []).find((t) => t.estatus === 'En tránsito' && (t.unidades || []).some((v) => v.unidad_id === u.id)) : null;
  const sePuedeRegresar = ['merma', 'muestra', 'extraviada'].includes(u.estado);
  return html`<div class="tarjeta esc-card">
    <div class="esc-tit"><div><h3>Esta botella en concreto</h3><small class="mono">${codigoLegible(u.serie)}</small></div><span class=${'badge ' + color}>${(ESTADO_BOTELLA[u.estado] || u.estado).toUpperCase()}</span></div>
    <div class="rejilla4 esc-datos">
      ${fila('Llegó el', fmt.fecha(u.fecha_alta) || '—')}
      ${fila('Pedido', u.folio_compra || '—')}
      ${varias && u.estado !== 'vendida' ? fila(u.estado === 'en_transito' ? 'Salió de' : 'Ubicación', nombreUbicacion(db, ubDeBotella(u, principalId))) : null}
      ${u.estado === 'vendida' ? fila('Vendida a', u.cliente_folio || '—') : null}
      ${u.estado === 'vendida' ? fila('Fecha de venta', fmt.fecha(u.fecha_venta) || '—') : null}
      ${u.estado === 'vendida' ? fila('Precio', u.precio_venta !== null && u.precio_venta !== undefined ? fmt.money(u.precio_venta) : '—') : null}
      ${u.nota ? fila('Nota', u.nota) : null}
    </div>
    ${u.estado === 'vendida' ? html`<div class="aviso ambar">Esta botella ya salió. Si la estás viendo en el almacén, hay una diferencia que revisar.</div>` : null}
    ${u.estado === 'en_transito' ? html`<div class="aviso ambar">Esta botella va en un traspaso${vinculo ? html`: <b>${vinculo.folio}</b>, de ${nombreUbicacion(db, vinculo.origen_id)} a ${nombreUbicacion(db, vinculo.destino_id)}` : ''}. Se recibe desde Inventario → Traspasos.</div>` : null}
    ${u.estado === 'extraviada' ? html`<div class="aviso rojo">Esta botella no llegó con su traspaso y figura como <b>extraviada</b>. Si aparece, regrésala al almacén.</div>` : null}
    ${recargar && (u.estado === 'vendida' || u.estado === 'en_almacen' || sePuedeRegresar) ? html`<div class="barra-accion">
      ${u.estado === 'vendida' ? html`<button class="btn sec" onClick=${() => setAccion('deshacer')}>Deshacer la venta de esta botella</button>` : sePuedeRegresar ? html`
        <button class="btn sec" onClick=${() => setAccion('regresar')}>Regresar al almacén (deshacer ${u.estado === 'extraviada' ? 'el extravío' : u.estado === 'muestra' ? 'la muestra' : 'la merma'})</button>` : html`
        <button class="btn sec" onClick=${() => setAccion('merma')}>Registrar merma</button>
        <button class="btn sec" onClick=${() => setAccion('muestra')}>Registrar como muestra</button>`}
    </div>` : null}
    ${accion ? html`<${AccionBotella} u=${u} accion=${accion} onCerrar=${() => setAccion(null)} onListo=${async () => { setAccion(null); await recargar(['inventario', 'ventas']); }} />` : null}
    <h4 class="esc-h">Historial de esta botella</h4>
    ${movs === null ? html`<p class="nota">Cargando historial…</p>`
      : movs.error ? html`<p class="nota">No se pudo leer el historial (${movs.error}).</p>`
      : !movs.length ? html`<p class="nota">Aún no hay movimientos anotados.</p>`
      : html`<ol class="bitacora">${movs.map((m) => html`<li key=${m.id}>
          <span class="bit-fecha">${fmt.fecha(m.fecha)}${m.creado ? ' ' + new Date(m.creado).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
          <b>${TIPOS_MOV[m.tipo] || m.tipo}</b>
          ${detalleMov(m, fmt.money) ? html`<small>${detalleMov(m, fmt.money)}</small>` : null}
        </li>`)}</ol>`}
  </div>`;
}

const ACCIONES = {
  deshacer: { titulo: 'Deshacer la venta de esta botella', boton: 'Deshacer venta', ok: 'Venta de la botella deshecha: regresó al almacén',
    texto: (u) => `La botella regresa al almacén y la venta a ${u.cliente_folio || '—'} baja en 1 botella (si era la única, la venta se borra). Queda anotado en su historial.`,
    ejemplo: 'Ej. el cliente la devolvió / se escaneó por error' },
  merma: { titulo: 'Registrar merma de esta botella', boton: 'Registrar merma', ok: 'Merma registrada',
    texto: () => 'La botella sale de la existencia como merma (se rompió, se echó a perder…). Queda anotado en su historial y en Movimientos.',
    ejemplo: 'Ej. se rompió al descargar' },
  muestra: { titulo: 'Registrar esta botella como muestra', boton: 'Registrar muestra', ok: 'Muestra registrada',
    texto: () => 'La botella sale de la existencia como muestra (degustación, regalo a cliente…). Queda anotado en su historial y en Movimientos.',
    ejemplo: 'Ej. degustación en Bar La Terraza' },
  regresar: { titulo: 'Regresar esta botella al almacén', boton: 'Regresar al almacén', ok: 'Botella regresada al almacén',
    texto: (u) => `La botella vuelve al almacén (${(ESTADO_BOTELLA[u.estado] || u.estado).toLowerCase()} deshecho) y la existencia sube en 1 con un ajuste de corrección. El ajuste original no se borra: queda todo anotado en su historial y en Movimientos.`,
    ejemplo: 'Ej. se encontró en la bodega / no estaba rota' },
};
function AccionBotella({ u, accion, onCerrar, onListo }) {
  const a = ACCIONES[accion];
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setGuardando(true);
    const r = await intentar(() => (accion === 'deshacer'
      ? rpc('cp_deshacer_venta_botella', { p_unidad: u.id, p_motivo: motivo.trim() || null })
      : accion === 'regresar'
        ? rpc('cp_regresar_botella', { p_unidad: u.id, p_motivo: motivo.trim() || null })
        : rpc('cp_baja_botella', { p_unidad: u.id, p_tipo: accion, p_motivo: motivo.trim() || null })), a.ok);
    setGuardando(false);
    if (r) onListo();
  };
  return html`<${Modal} titulo=${a.titulo} onCerrar=${onCerrar}>
    <p><span class="mono">${codigoLegible(u.serie)}</span></p>
    <p>${a.texto(u)}</p>
    <${Campo} t="Motivo (opcional, queda en el historial)"><input data-foco value=${motivo} onInput=${(e) => setMotivo(e.target.value)} placeholder=${a.ejemplo} /><//>
    <div class="barra-accion"><button class="btn" disabled=${guardando} onClick=${guardar}>${a.boton}</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
  <//>`;
}

// ---------------------------------------------------------------- Conteo físico
const BORRADOR = 'cp_conteo_borrador';
const BORRADOR_SERIES = 'cp_conteo_series';
const leerSeries = () => { try { const v = JSON.parse(localStorage.getItem(BORRADOR_SERIES) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const leerBorrador = () => { try { const v = JSON.parse(localStorage.getItem(BORRADOR) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

export function InvConteo({ db, calc, recargar }) {
  const [cont, setCont] = useState(leerBorrador); // sku -> botellas contadas
  const [ligar, setLigar] = useState(null);
  const [ultimo, setUltimo] = useState(null);
  const [ceroResto, setCeroResto] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [buscar, setBuscar] = useState('');
  const contRef = useRef(cont); // siempre el conteo más reciente, aunque lleguen dos escaneos antes de redibujar
  const guardar = (n) => { contRef.current = n; setCont(n); try { localStorage.setItem(BORRADOR, JSON.stringify(n)); } catch {} };
  const [ub, setUb] = useUbicacion(db, 'conteo'); // qué ubicación se está contando (solo si hay varias)
  const varias = hayVariasUbicaciones(db.ubicaciones);
  const sistema = (sku) => (varias ? existenciaEn(calc.porUbicacion, sku, ub) : (calc.existencias.get(sku) || { existencia: 0 }).existencia);
  // Botellas con código único ya escaneadas en este conteo (una misma botella no cuenta dos veces) y las que no deberían estar en el almacén.
  const [series, setSeries] = useState(leerSeries);
  const seriesRef = useRef(series);
  const guardarSeries = (a) => { seriesRef.current = a; setSeries(a); try { localStorage.setItem(BORRADOR_SERIES, JSON.stringify(a)); } catch {} };
  const [raras, setRaras] = useState([]);
  const principalId = (ubicacionPrincipal(db.ubicaciones) || {}).id ?? null;
  const sinEtiquetaOk = useRef(new Set()); // productos para los que ya dijeron "esa botella no tiene etiqueta" en este conteo
  const reiniciar = () => { guardar({}); guardarSeries([]); setRaras([]); setUltimo(null); sinEtiquetaOk.current = new Set(); };
  // Una botella con código figura "aquí" solo si está en almacén y, con varias ubicaciones, en la que se está contando.
  const estaAqui = (u) => u.estado === 'en_almacen' && (!varias || ubDeBotella(u, principalId) === ub);
  const dondeFigura = (u) => (u.estado === 'en_almacen' ? `en almacén en ${nombreUbicacion(db, ubDeBotella(u, principalId))}` : (ESTADO_BOTELLA[u.estado] || u.estado).toLowerCase());

  const leer = (c) => {
    const r = buscarCodigo(db, c);
    if (!r) { pitido(false); setLigar(c); return; }
    if (r.unidad) {
      if (seriesRef.current.includes(r.unidad.serie)) { pitido(false); setUltimo({ p: r.p, repetida: true, serie: r.unidad.serie }); return; }
      if (!estaAqui(r.unidad)) {
        pitido(false);
        setRaras((a) => (a.some((x) => x.u.serie === r.unidad.serie) ? a : [{ u: r.unidad, p: r.p }, ...a]));
        setUltimo({ p: r.p, rara: r.unidad });
        return;
      }
      guardarSeries([...seriesRef.current, r.unidad.serie]);
    }
    // Código de fábrica (o de caja) de un producto que tiene botellas con etiqueta Socaire aquí: quizá esta botella la trae y se contaría dos veces.
    const etiquetadas = r.unidad || sinEtiquetaOk.current.has(r.p.sku) ? 0 : etiquetadasEnAlmacen(db.unidades, r.p.sku, seriesRef.current.map((s) => ({ serie: s })), varias ? ub : null, principalId);
    pitido(!etiquetadas);
    const act = contRef.current;
    guardar({ ...act, [r.p.sku]: (act[r.p.sku] || 0) + r.unidades });
    setUltimo({ p: r.p, tipo: r.tipo, unidades: r.unidades, total: (act[r.p.sku] || 0) + r.unidades, etiquetadas });
  };
  // Quita la última lectura (se leyó el código de fábrica de una botella que sí traía etiqueta).
  const quitarUltima = () => {
    if (!ultimo || !ultimo.p) return;
    const act = { ...contRef.current }, sku = ultimo.p.sku, n = Math.max((act[sku] || 0) - ultimo.unidades, 0);
    if (n > 0) act[sku] = n; else delete act[sku];
    guardar(act);
    setUltimo(null);
    toast('Lectura quitada. Ahora escanea la etiqueta Socaire de esa botella.');
  };
  // Botellas con código que el sistema tiene en almacén, de productos ya contados, y que no escaneaste.
  const faltantes = useMemo(() => {
    const vistas = new Set(series);
    return (db.unidades || []).filter((u) => estaAqui(u) && cont[u.sku] !== undefined && !vistas.has(u.serie));
  }, [db.unidades, cont, series, ub]);

  const filas = useMemo(() => Object.keys(cont).map((sku) => {
    const p = calc.productosMap.get(sku);
    return p ? { sku, producto: p.producto, sistema: sistema(sku), contado: cont[sku], dif: cont[sku] - sistema(sku) } : null;
  }).filter(Boolean).reverse(), [cont, calc, ub]);
  const sinContar = useMemo(() => db.productos.filter((p) => cont[p.sku] === undefined && sistema(p.sku) !== 0), [cont, calc, ub]);
  const cambiarUb = async (id) => {
    if (id === ub) return;
    if (Object.keys(cont).length && !(await confirmar(`Cambiar de ubicación borra el conteo en curso (aún no se aplicó). ¿Empezar el conteo de ${nombreUbicacion(db, id)}?`, { ok: 'Cambiar y empezar', peligro: true }))) return;
    reiniciar();
    setUb(id);
  };
  const pegarConteo = (rows) => {
    const act = { ...contRef.current };
    for (const r of rows) act[r.sku] = (act[r.sku] || 0) + r.cantidad;
    guardar(act);
    toast(`Se sumaron ${rows.length} productos al conteo. Revisa las diferencias antes de aplicar.`);
  };
  // Lo que ya contó el operador de esa sucursal, para revisarlo y aplicarlo aquí.
  const capturas = capturasDe(db, 'conteo', ub);
  const traer = () => { guardar({ ...contRef.current, ...Object.fromEntries([...capturas].map(([sku, c]) => [sku, Number(c.valor)])) }); toast('Revisa las diferencias antes de aplicar.'); };
  const q = norm(buscar);
  const filasV = q ? filas.filter((f) => norm(f.sku + ' ' + f.producto).includes(q)) : filas;

  // Anota en la bitácora de cada botella con código si se vio o no en este conteo. Si falla, el conteo ya quedó aplicado.
  const anotarBotellas = async (lote) => {
    const movs = movimientosConteo({ unidades: db.unidades, series, raras: raras.map((r) => r.u), faltantes, documento: lote, fecha: hoyISO(),
      sitio: varias ? nombreUbicacion(db, ub) : db.config.cod_sitio || null, nombreUb: varias ? (u) => nombreUbicacion(db, ubDeBotella(u, principalId)) : null });
    if (!movs.length) return;
    try { await insertar('cp_unidad_movs', movs); } catch (e) { toast(`No se pudo anotar el conteo en la bitácora de las botellas: ${e.message}`, 'error'); }
  };
  const quitarCapturas = async () => { const claves = [...capturas.keys()].filter((s) => cont[s] !== undefined); if (claves.length) await intentar(() => borrar('cp_capturas', { ubicacion_id: ub, tipo: 'conteo', clave: claves })); };
  const aplicar = async () => {
    const ajustes = filas.filter((f) => f.dif !== 0).map((f) => ({ sku: f.sku, cantidad: f.dif }));
    if (ceroResto) for (const p of sinContar) ajustes.push({ sku: p.sku, cantidad: -sistema(p.sku) });
    const lote = 'CONTEO ' + new Date().toISOString().slice(0, 16).replace('T', ' ');
    if (!ajustes.length) { await anotarBotellas(lote); await quitarCapturas(); toast('El conteo coincide con el sistema: no hay nada que ajustar.'); reiniciar(); return; }
    const sobra = ajustes.filter((a) => a.cantidad > 0).length, falta = ajustes.length - sobra;
    if (!(await confirmar(`Se ajustarán ${ajustes.length} productos (${sobra} con más botellas de las que decía el sistema, ${falta} con menos). Cambia la existencia de la app; se puede deshacer en Movimientos.`, { titulo: 'Aplicar conteo', ok: 'Aplicar ajustes' }))) return;
    const hoy = hoyISO();
    setAplicando(true);
    const ok = await intentar(() => insertar('cp_ajustes', ajustes.map((a) => ({ fecha: hoy, sku: a.sku, cantidad: a.cantidad, tipo: 'conteo', motivo: varias ? `Conteo físico · ${nombreUbicacion(db, ub)}` : 'Conteo físico', lote, ubicacion_id: ubParaGuardar(db, ub) }))), `Conteo aplicado: ${ajustes.length} ajustes`);
    if (ok) await anotarBotellas(lote);
    setAplicando(false);
    if (ok) await quitarCapturas();
    if (ok) { reiniciar(); await recargar(['inventario', 'peso']); }
  };
  const vaciar = async () => { if (await confirmar('¿Borrar el conteo en curso? Aún no se ha aplicado a la existencia.', { ok: 'Borrar conteo', peligro: true })) reiniciar(); };

  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'sistema', t: 'Sistema', f: 'cant' },
    { k: 'contado', t: 'Contado', sort: false, f: (v, f) => html`<span class="inv-celda"><${NumInput} value=${v} onInput=${(n) => guardar({ ...contRef.current, [f.sku]: n === null ? 0 : n })} />
      <button class="x-mini" title="Quitar del conteo" aria-label=${'Quitar ' + f.producto} onClick=${() => { const n = { ...contRef.current }; delete n[f.sku]; guardar(n); }}>×</button></span>` },
    { k: 'dif', t: 'Diferencia', f: (v) => html`<b class=${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}>${v > 0 ? '+' : ''}${fmt.cant(v)}</b>` },
  ];
  return html`<${Pestana}>
    <${Cab} titulo="Conteo físico" sub="Escanea lo que hay en el almacén. Al terminar, la app ajusta la existencia a lo que contaste."
      ayuda="Cada escaneo de botella suma 1; cada caja suma las botellas que trae. Puedes corregir la cifra a mano. Nada cambia en la existencia hasta que presionas Aplicar conteo. Para el inventario inicial, activa la casilla de dejar en 0 lo no contado.">
      <${BotonPegar} db=${db} titulo="Pegar un conteo" boton="Sumar al conteo" ayuda="Pega lo que contaste a mano (producto y cantidad por renglón). Se suma a lo escaneado; después revisas las diferencias contra el sistema antes de aplicar." onListo=${pegarConteo} />
      <button class="btn sec" disabled=${!filas.length} onClick=${vaciar}>Borrar conteo</button>
    <//>
    ${varias ? html`<div class="filtros-linea"><${CampoUbicacion} db=${db} value=${ub} onChange=${cambiarUb} t="Ubicación que estás contando" ayuda="El sistema se compara contra lo que hay en esta ubicación." /></div>` : null}
    ${capturas.size && [...capturas].some(([s, c]) => cont[s] !== Number(c.valor)) ? html`<div class="aviso">El operador contó ${capturas.size} ${capturas.size === 1 ? 'producto' : 'productos'} aquí. <button class="enlace" onClick=${traer}>Traer ese conteo</button></div>` : null}
    <${CampoEscaneo} onCodigo=${leer} />
    ${ultimo && ultimo.repetida ? html`<div class="aviso ambar">Esa botella (<span class="mono">${ultimo.serie}</span>) ya la habías escaneado: <b>no se cuenta otra vez</b>.</div>` : null}
    ${ultimo && ultimo.rara ? html`<div class="aviso rojo"><b>${ultimo.p.producto}</b> · esta botella figura como <b>${dondeFigura(ultimo.rara)}</b>${ultimo.rara.estado === 'vendida' ? ` (a ${ultimo.rara.cliente_folio || '—'}, ${fmt.fecha(ultimo.rara.fecha_venta)})` : ''} y no se cuenta${ultimo.rara.estado === 'en_almacen' ? ' aquí. Si en realidad está en esta ubicación, falta registrar el traspaso que la trajo' : ''}. Revísala.</div>` : null}
    ${ultimo && ultimo.etiquetadas ? html`<div class="aviso rojo" role="alert"><b>¿Esta botella tiene etiqueta Socaire?</b> Leíste el código de fábrica, y de ${ultimo.p.producto} hay ${fmt.num(ultimo.etiquetadas)} ${ultimo.etiquetadas === 1 ? 'botella etiquetada' : 'botellas etiquetadas'} ${varias ? `en ${nombreUbicacion(db, ub)}` : 'en almacén'}. Si la que tienes en la mano trae etiqueta, quita esta lectura y escanea la etiqueta (si no, se contaría dos veces); si no la trae, sigue.
      <div class="barra-accion"><button class="btn" onClick=${quitarUltima}>Sí tiene etiqueta: quitar esta lectura</button>
      <button class="btn sec" onClick=${() => { sinEtiquetaOk.current.add(ultimo.p.sku); setUltimo({ ...ultimo, etiquetadas: 0 }); }}>No tiene etiqueta, seguir</button></div></div>` : null}
    ${ultimo && ultimo.total !== undefined ? html`<div class="aviso verde">Último: <b>${ultimo.p.producto}</b> · +${ultimo.unidades} ${ultimo.tipo === 'caja' ? 'botellas (caja)' : 'botella'} → ${fmt.cant(ultimo.total)} contadas</div>` : null}
    <${Chips} items=${[{ v: fmt.num(filas.length), t: 'Productos contados' }, { v: fmt.cant(filas.reduce((s, f) => s + f.contado, 0)), t: 'Botellas contadas' },
      { v: fmt.num(filas.filter((f) => f.dif !== 0).length), t: 'Con diferencia', c: 'ambar' }, { v: fmt.num(sinContar.length), t: 'Con existencia, sin contar', c: 'gris' }]} />
    ${filas.length ? html`<div class="filtros-linea"><${Campo} t="Buscar en el conteo"><input value=${buscar} onInput=${(e) => setBuscar(e.target.value)} placeholder="Nombre o SKU" /><//></div>` : null}
    <${Tabla} cols=${cols} filas=${filasV} clave=${(f) => f.sku} vacio="Todavía no hay productos contados. Escanea el primero." />
    ${faltantes.length ? html`<div class="tarjeta"><h3>Botellas con código que no has escaneado (${faltantes.length})</h3>
      <p class="nota">El sistema las tiene en almacén, de productos que ya contaste. Si no las encuentras, son las que faltan. Este listado no cambia nada por sí solo.</p>
      <${Tabla} cols=${[{ k: 'serie', t: 'Código único', cls: 'mono' }, { k: 'sku', t: 'Producto', principal: true, f: (v) => (db.productos.find((p) => p.sku === v) || { producto: v }).producto },
        { k: 'fecha_alta', t: 'Llegó', f: 'fecha' }, { k: 'folio_compra', t: 'Pedido', f: (v) => v || '—' }]} filas=${faltantes} clave=${(u) => u.id} /></div>` : null}
    ${raras.length ? html`<div class="tarjeta"><h3>Escaneadas que no deberían estar en el almacén (${raras.length})</h3>
      <${Tabla} cols=${[{ k: 'serie', t: 'Código único', cls: 'mono', f: (v, r) => r.u.serie }, { k: 'producto', t: 'Producto', principal: true, f: (v, r) => r.p.producto },
        { k: 'estado', t: 'Figura como', f: (v, r) => (r.u.estado === 'en_almacen' ? dondeFigura(r.u) : (ESTADO_BOTELLA[r.u.estado] || r.u.estado)) + (r.u.estado === 'vendida' ? ` · ${r.u.cliente_folio || '—'} · ${fmt.fecha(r.u.fecha_venta)}` : '') }]} filas=${raras} clave=${(r) => r.u.id} /></div>` : null}
    ${filas.length ? html`<div class="tarjeta">
      <label class="check"><input type="checkbox" checked=${ceroResto} onChange=${(e) => setCeroResto(e.target.checked)} />
        Dejar en 0 los ${fmt.num(sinContar.length)} productos que tienen existencia y no conté (úsalo solo si contaste todo el almacén)</label>
      <div class="barra-accion"><button class="btn" disabled=${aplicando} onClick=${aplicar}>Aplicar conteo</button></div>
    </div>` : null}
    ${ligar ? html`<${LigarCodigo} db=${db} codigo=${ligar} onCerrar=${() => setLigar(null)} onListo=${async (c) => { setLigar(null); await recargar(['inventario']); }} />` : null}
  <//>`;
}

// ---------------------------------------------------------------- Códigos por producto
export function InvCodigos({ db, recargar }) {
  const [buscar, setBuscar] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const [ligar, setLigar] = useState(null); // '' = nuevo en blanco
  const porSku = useMemo(() => { const m = new Map(); for (const c of db.codigos || []) { if (!m.has(c.sku)) m.set(c.sku, []); m.get(c.sku).push(c); } return m; }, [db.codigos]);
  const sin = db.productos.filter((p) => !porSku.has(p.sku)).length;
  const q = norm(buscar);
  const filas = db.productos.filter((p) => (filtro === 'todos' || (filtro === 'sin' ? !porSku.has(p.sku) : porSku.has(p.sku))) && (!q || norm(p.sku + ' ' + p.producto + ' ' + (p.marca || '') + ' ' + (porSku.get(p.sku) || []).map((c) => c.codigo).join(' ')).includes(q)));
  // La pistola termina con Enter: si lo escaneado es un código (solo dígitos) que ningún producto tiene, abre "Nuevo código" con él ya puesto.
  const nuevoDesdeEscaneo = (e) => {
    if (e.key !== 'Enter') return;
    const c = limpio(buscar);
    if (!/^\d{6,}$/.test(c)) return;
    e.preventDefault();
    if ((db.codigos || []).some((x) => x.codigo === c)) return; // ya existe: el filtro lo muestra
    setLigar({ codigo: c });
  };
  const quitar = async (c) => {
    if (!(await confirmar(`¿Quitar el código ${c.codigo}? El producto sigue; solo deja de reconocerse al escanearlo.`, { ok: 'Quitar código', peligro: true }))) return;
    if (await intentar(() => borrar('cp_codigos', { id: c.id }).then(() => true), 'Código quitado')) await recargar(['inventario']);
  };
  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'codigos', t: 'Códigos', sort: false, f: (v, p) => (porSku.get(p.sku) || []).length ? html`<span class="cods">${(porSku.get(p.sku) || []).map((c) => html`<span class="cod" key=${c.id}>
        <span class="mono">${c.codigo}</span><small>${c.tipo === 'caja' ? `caja ×${fmt.cant(c.unidades)}` : 'botella'}</small>
        <button class="x-mini" title="Quitar código" aria-label=${'Quitar código ' + c.codigo} onClick=${(e) => { e.stopPropagation(); quitar(c); }}>×</button></span>`)}</span>` : html`<span class="tenue">Sin código</span>` },
  ];
  return html`<${Cab} titulo="Códigos de barras" sub="Liga el código de cada botella y de cada caja a su producto."
    ayuda="Una botella puede tener su código de fábrica (EAN) y la caja otro. Basta escanear el código con la pistola en la ventana de nuevo código; si un producto no trae código, imprime una etiqueta propia (Code 128) con el SKU.">
    <button class="btn" onClick=${() => setLigar('')}>+ Nuevo código</button>
  <//>
  <${Chips} items=${[{ v: fmt.num(db.productos.length - sin), t: 'Productos con código', c: 'verde' }, { v: fmt.num(sin), t: 'Sin código', c: sin ? 'ambar' : 'gris' }, { v: fmt.num((db.codigos || []).length), t: 'Códigos en total' }]} />
  <div class="filtros-linea"><${Campo} t="Buscar"><input value=${buscar} onInput=${(e) => setBuscar(e.target.value)} onKeyDown=${nuevoDesdeEscaneo} placeholder="Nombre, marca, SKU o código" /><//>
    <${Filtro} valor=${filtro} onCambio=${setFiltro} opciones=${[{ v: 'todos', t: 'Todos' }, { v: 'sin', t: 'Sin código' }, { v: 'con', t: 'Con código' }]} /></div>
  <${Tabla} cols=${cols} filas=${filas} clave=${(p) => p.sku} onFila=${(p) => setLigar({ sku: p.sku })} vacio="Sin productos con ese filtro" />
  ${ligar !== null ? html`<${LigarCodigoSku} db=${db} inicial=${ligar} onCerrar=${() => setLigar(null)} onListo=${async () => { setLigar(null); setBuscar(''); await recargar(['inventario']); }} />` : null}`;
}
// Igual que LigarCodigo, pero puede abrirse con el producto ya elegido (al tocar una fila).
function LigarCodigoSku({ db, inicial, onCerrar, onListo }) {
  const sku = inicial && inicial.sku;
  if (!sku) return html`<${LigarCodigo} db=${db} codigo=${(inicial && inicial.codigo) || ''} onCerrar=${onCerrar} onListo=${onListo} />`;
  return html`<${LigarCodigoFijo} db=${db} sku=${sku} onCerrar=${onCerrar} onListo=${onListo} />`;
}
function LigarCodigoFijo({ db, sku, onCerrar, onListo }) {
  const [cod, setCod] = useState('');
  const [tipo, setTipo] = useState('botella');
  const [uni, setUni] = useState(1);
  const [guardando, setGuardando] = useState(false);
  const p = db.productos.find((x) => x.sku === sku);
  const guardar = async () => {
    const c = limpio(cod);
    if (!c) return toast('Escanea o escribe el código', 'error');
    setGuardando(true);
    const r = await intentar(() => insertar('cp_codigos', [{ sku, codigo: c, tipo, unidades: tipo === 'botella' ? 1 : uni }]), 'Código guardado');
    setGuardando(false);
    if (r) onListo(c);
  };
  return html`<${Modal} titulo=${'Código para ' + (p ? p.producto : sku)} onCerrar=${onCerrar}>
    <div class="rejilla3">
      <${Campo} t="Código de barras"><input data-foco value=${cod} onInput=${(e) => setCod(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); guardar(); } }} placeholder="Escanéalo aquí" /><//>
      <${Campo} t="Es de…"><select value=${tipo} onChange=${(e) => { setTipo(e.target.value); setUni(e.target.value === 'caja' ? 6 : 1); }}>
        <option value="botella" selected=${tipo === 'botella'}>Una botella</option><option value="caja" selected=${tipo === 'caja'}>Una caja</option></select><//>
      <${Campo} t="Botellas que trae">${tipo === 'caja' ? html`<${NumInput} value=${uni} onInput=${setUni} />` : html`<input value="1" disabled />`}<//>
    </div>
    <div class="barra-accion"><button class="btn" disabled=${guardando} onClick=${guardar}>Guardar código</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
  <//>`;
}

// ---------------------------------------------------------------- Movimientos (ajustes)
const TIPOS = { conteo: 'Conteo', merma: 'Merma', muestra: 'Muestra', correccion: 'Corrección' };
export function InvMovimientos({ db, calc, recargar }) {
  const [nuevo, setNuevo] = useState(null);
  const [filtro, setFiltro] = useState('todos');
  const filas = useMemo(() => [...(db.ajustes || [])].reverse().map((a) => ({ ...a, producto: (calc.productosMap.get(a.sku) || {}).producto || a.sku }))
    .filter((a) => filtro === 'todos' || a.tipo === filtro), [db.ajustes, calc, filtro]);
  const deshacer = async (a) => {
    if (!(await confirmar(`¿Deshacer este ajuste (${a.cantidad > 0 ? '+' : ''}${fmt.cant(a.cantidad)} de ${a.producto})? La existencia vuelve a como estaba antes.`, { ok: 'Deshacer ajuste', peligro: true }))) return;
    if (await intentar(() => borrar('cp_ajustes', { id: a.id }).then(() => true), 'Ajuste deshecho')) await recargar(['inventario']);
  };
  const cols = [
    { k: 'fecha', t: 'Fecha', f: 'fecha' },
    { k: 'tipo', t: 'Tipo', f: (v) => TIPOS[v] || v },
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'cantidad', t: 'Botellas', f: (v) => html`<b class=${v < 0 ? 'neg' : 'pos'}>${v > 0 ? '+' : ''}${fmt.cant(v)}</b>` },
    ...(hayVariasUbicaciones(db.ubicaciones) ? [{ k: 'ubicacion', t: 'Ubicación', v: (a) => nombreUbicacion(db, a.ubicacion_id) }] : []),
    { k: 'motivo', t: 'Motivo', f: (v, a) => v || a.lote || '' },
    { k: 'x', t: '', sort: false, f: (v, a) => html`<button class="btn mini sec" onClick=${(e) => { e.stopPropagation(); deshacer(a); }}>Deshacer</button>` },
  ];
  return html`<${Cab} titulo="Movimientos de inventario" sub="Ajustes a la existencia: conteos, mermas, muestras y correcciones."
    ayuda="Las compras recibidas y las ventas ya mueven la existencia en sus propias pantallas. Aquí se anota todo lo demás: botellas rotas, muestras o degustaciones, y las diferencias de un conteo físico.">
    <button class="btn" onClick=${() => setNuevo({ tipo: 'merma', sku: null, cantidad: 1, motivo: '' })}>+ Registrar movimiento</button>
  <//>
  <div class="filtros-linea"><${Filtro} valor=${filtro} onCambio=${setFiltro} opciones=${[{ v: 'todos', t: 'Todos' }, ...Object.entries(TIPOS).map(([v, t]) => ({ v, t }))]} /></div>
  <${Tabla} cols=${cols} filas=${filas} clave=${(a) => a.id} vacio="Aún no hay movimientos. Se crean al aplicar un conteo o al registrar una merma." />
  ${nuevo ? html`<${NuevoMovimiento} db=${db} calc=${calc} inicial=${nuevo} onCerrar=${() => setNuevo(null)} onListo=${async () => { setNuevo(null); await recargar(['inventario']); }} />` : null}`;
}
function NuevoMovimiento({ db, calc, inicial, onCerrar, onListo }) {
  const [f, setF] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const [ub, setUb] = useUbicacion(db, 'movimiento');
  const varias = hayVariasUbicaciones(db.ubicaciones);
  const e = f.sku ? (varias ? existenciaEn(calc.porUbicacion, f.sku, ub) : (calc.existencias.get(f.sku) || {}).existencia) : null;
  const guardar = async () => {
    if (!f.sku) return toast('Elige el producto', 'error');
    if (!(f.cantidad > 0)) return toast('La cantidad debe ser mayor a 0', 'error');
    const signo = f.tipo === 'correccion' && f.dir === 'mas' ? 1 : -1;
    setGuardando(true);
    const r = await intentar(() => insertar('cp_ajustes', [{ fecha: hoyISO(), sku: f.sku, cantidad: signo * f.cantidad, tipo: f.tipo, motivo: f.motivo.trim() || null, ubicacion_id: ubParaGuardar(db, ub) }]), 'Movimiento registrado');
    setGuardando(false);
    if (r) onListo();
  };
  return html`<${Modal} titulo="Registrar movimiento" onCerrar=${onCerrar}>
    <div class="rejilla2">
      <${Campo} t="Tipo"><select value=${f.tipo} onChange=${(ev) => set('tipo')(ev.target.value)}>
        <option value="merma" selected=${f.tipo === 'merma'}>Merma (se rompió o se perdió)</option>
        <option value="muestra" selected=${f.tipo === 'muestra'}>Muestra o degustación</option>
        <option value="correccion" selected=${f.tipo === 'correccion'}>Corrección manual</option></select><//>
      <${Campo} t="Producto"><${SelProducto} productos=${db.productos} value=${f.sku} onChange=${set('sku')} /><//>
      <${CampoUbicacion} db=${db} value=${ub} onChange=${setUb} t="En qué ubicación" />
      ${f.tipo === 'correccion' ? html`<${Campo} t="Dirección"><select value=${f.dir || 'menos'} onChange=${(ev) => set('dir')(ev.target.value)}>
        <option value="menos" selected=${(f.dir || 'menos') === 'menos'}>Restar botellas</option><option value="mas" selected=${f.dir === 'mas'}>Sumar botellas</option></select><//>` : null}
      <${Campo} t="Botellas" ayuda=${e !== null && e !== undefined ? `Existencia actual: ${fmt.cant(e)}` : ''}><${NumInput} value=${f.cantidad} onInput=${set('cantidad')} /><//>
      <${Campo} t="Motivo (opcional)" cls="span2"><input value=${f.motivo} onInput=${(ev) => set('motivo')(ev.target.value)} placeholder="Ej. se cayó en el montacargas" /><//>
    </div>
    <div class="barra-accion"><button class="btn" disabled=${guardando} onClick=${guardar}>Guardar</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
  <//>`;
}
