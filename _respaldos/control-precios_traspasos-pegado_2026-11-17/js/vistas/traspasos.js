// Ubicaciones (sucursales) y traspasos entre ellas. Con una sola ubicación, la app no muestra nada de esto.
import { html, useState, useMemo, fmt, Tabla, Chips, Cab, Campo, NumInput, SelProducto, Modal, Filtro, intentar, toast, confirmar } from '../ui.js';
import { rpc, insertar, actualizar } from '../datos.js';
import { hoyISO } from '../calc.js';
import { hayVariasUbicaciones, ubicacionPrincipal, existenciaEn, valorTraspaso, cargaTraspaso, faltaEnOrigen, resumenTraspasos } from '../ubicaciones.js';
import { BotonPegar } from './pegar.js';

const r2 = (x) => (x === null || x === undefined ? null : Math.round(x * 100) / 100);
const COLOR = { 'En tránsito': 'ambar', Recibido: 'verde', Cancelado: 'gris' };

// ---------------------------------------------------------------- Piezas que usan otras pantallas
export const nombreUbicacion = (db, id) => {
  const u = (db.ubicaciones || []).find((x) => x.id === id) || ubicacionPrincipal(db.ubicaciones);
  return u ? u.nombre : '';
};
/** Con una sola ubicación se guarda null (= principal); con varias, la elegida. */
export const ubParaGuardar = (db, id) => (hayVariasUbicaciones(db.ubicaciones) && id ? id : null);

/** Ubicación elegida en una pantalla; se recuerda en este equipo por pantalla (clave). */
export function useUbicacion(db, clave) {
  const inicial = () => {
    try {
      const v = Number(localStorage.getItem('cp_ub_' + clave));
      if (v && (db.ubicaciones || []).some((u) => u.id === v && u.activa !== false)) return v;
    } catch {}
    const p = ubicacionPrincipal(db.ubicaciones);
    return p ? p.id : null;
  };
  const [ub, setUb] = useState(inicial);
  const cambiar = (id) => { setUb(id); try { localStorage.setItem('cp_ub_' + clave, String(id)); } catch {} };
  // si la elegida ya no existe o se desactivó, vuelve a la principal
  const valida = (db.ubicaciones || []).some((u) => u.id === ub && u.activa !== false) ? ub : (ubicacionPrincipal(db.ubicaciones) || {}).id ?? null;
  return [valida, cambiar];
}

/** Selector de ubicación. No se dibuja si solo hay una. */
export function CampoUbicacion({ db, value, onChange, t = 'Ubicación', ayuda }) {
  if (!hayVariasUbicaciones(db.ubicaciones)) return null;
  const lista = (db.ubicaciones || []).filter((u) => u.activa !== false || u.id === value);
  return html`<${Campo} t=${t} ayuda=${ayuda}><select class="sel-ub" value=${value} onChange=${(e) => onChange(Number(e.target.value))}>
    ${lista.map((u) => html`<option value=${u.id} selected=${u.id === value}>${u.nombre}${u.principal ? ' (principal)' : ''}</option>`)}</select><//>`;
}

// ---------------------------------------------------------------- Administrar ubicaciones
export function PanelUbicaciones({ db, calc, recargar }) {
  const [nombre, setNombre] = useState('');
  const [guardando, setGuardando] = useState(false);
  const ubs = db.ubicaciones || [];
  const conStock = (id) => [...calc.porUbicacion.porSku.values()].some((m) => (m.get(id) || 0) > 0);
  const agregar = async () => {
    const n = nombre.trim();
    if (!n) return toast('Escribe el nombre de la ubicación.', 'error');
    if (ubs.some((u) => u.nombre.trim().toLowerCase() === n.toLowerCase())) return toast('Ya hay una ubicación con ese nombre.', 'error');
    setGuardando(true);
    const ok = await intentar(() => insertar('cp_ubicaciones', [{ nombre: n, orden: ubs.length + 1 }]), 'Ubicación agregada');
    setGuardando(false);
    if (ok) { setNombre(''); await recargar(['traspasos']); }
  };
  const renombrar = async (u, valor) => {
    const n = valor.trim();
    if (!n || n === u.nombre) return;
    if (ubs.some((x) => x.id !== u.id && x.nombre.trim().toLowerCase() === n.toLowerCase())) return toast('Ya hay una ubicación con ese nombre.', 'error');
    if (await intentar(() => actualizar('cp_ubicaciones', { id: u.id }, { nombre: n }).then(() => true), 'Nombre guardado')) await recargar(['traspasos']);
  };
  const activar = async (u, activa) => {
    if (!activa && u.principal) return toast('La ubicación principal no se puede desactivar.', 'error');
    if (!activa && conStock(u.id)) return toast(`${u.nombre} todavía tiene botellas. Traspásalas a otra ubicación antes de desactivarla.`, 'error');
    if (await intentar(() => actualizar('cp_ubicaciones', { id: u.id }, { activa }).then(() => true), activa ? 'Ubicación activada' : 'Ubicación desactivada')) await recargar(['traspasos']);
  };
  return html`<div class="tarjeta"><h3>Ubicaciones (sucursales y almacenes)</h3>
    <p class="nota">La <b>principal</b> es donde cae todo lo que ya tenías registrado. Agrega una ubicación por cada sucursal o almacén; desde ese momento aparecen los traspasos y puedes ver la existencia de cada una. Con una sola ubicación, nada de esto se muestra.</p>
    <table class="tabla ub-tabla"><thead><tr><th>Nombre</th><th>Botellas</th><th>Activa</th></tr></thead><tbody>
      ${ubs.map((u) => html`<tr key=${u.id}>
        <td><input value=${u.nombre} aria-label=${'Nombre de ' + u.nombre} onChange=${(e) => renombrar(u, e.target.value)} />${u.principal ? html` <span class="badge verde">PRINCIPAL</span>` : null}</td>
        <td class="ub-num">${fmt.cant([...calc.porUbicacion.porSku.values()].reduce((s, m) => s + Math.max(m.get(u.id) || 0, 0), 0))}</td>
        <td><input type="checkbox" checked=${u.activa !== false} disabled=${u.principal} aria-label=${'Activa: ' + u.nombre} onChange=${(e) => activar(u, e.target.checked)} /></td>
      </tr>`)}
    </tbody></table>
    <div class="filtros-linea"><${Campo} t="Nueva ubicación"><input value=${nombre} onInput=${(e) => setNombre(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') agregar(); }} placeholder="Ej. Sucursal Norte" /><//>
      <button class="btn" disabled=${guardando} onClick=${agregar}>+ Agregar</button></div>
  </div>`;
}

// ---------------------------------------------------------------- Pantalla Traspasos
export function InvTraspasos({ db, calc, recargar }) {
  const [filtro, setFiltro] = useState('todos');
  const [nuevo, setNuevo] = useState(false);
  const [abierto, setAbierto] = useState(null); // id del traspaso en detalle
  const varias = hayVariasUbicaciones(db.ubicaciones);
  const nombre = (id) => nombreUbicacion(db, id);
  const filas = useMemo(() => [...(db.traspasos || [])].reverse().map((t) => ({ ...t, ruta: `${nombre(t.origen_id)} → ${nombre(t.destino_id)}`, ...valorTraspaso(t.items) }))
    .filter((t) => filtro === 'todos' || t.estatus === filtro), [db.traspasos, db.ubicaciones, filtro]);
  const todos = (db.traspasos || []).map((t) => ({ ...t, ...valorTraspaso(t.items) }));
  const cuenta = resumenTraspasos(db.traspasos);
  const enTransito = todos.filter((t) => t.estatus === 'En tránsito');
  const faltantes = todos.filter((t) => t.estatus === 'Recibido' && t.botellasFaltantes > 0);

  if (!varias) return html`<${Cab} titulo="Traspasos" sub="Mueve botellas entre tus sucursales o almacenes, con su valor en dinero."
      ayuda="Un traspaso saca botellas de una ubicación y las mete a otra. Mientras viajan quedan 'en tránsito'; al recibirlas, si llegó menos de lo enviado, la diferencia queda como faltante. La existencia total de la empresa no cambia, salvo por faltantes.">
    <//>
    <div class="aviso ambar">Aún tienes una sola ubicación, por eso no hay traspasos. <b>Agrega tu segunda sucursal o almacén</b> aquí abajo y esta pantalla se activa.</div>
    <${PanelUbicaciones} db=${db} calc=${calc} recargar=${recargar} />`;

  const cols = [
    { k: 'folio', t: 'Folio', cls: 'mono folio' },
    { k: 'fecha', t: 'Fecha', f: 'fecha' },
    { k: 'ruta', t: 'De → a', principal: true },
    { k: 'botellas', t: 'Botellas', f: 'cant' },
    { k: 'costo', t: 'Valor a costo', f: 'money' },
    { k: 'estatus', t: 'Estatus', f: (v) => html`<span class=${'badge ' + COLOR[v]}>${v.toUpperCase()}</span>` },
    { k: 'botellasFaltantes', t: 'Faltaron', f: (v) => (v > 0 ? html`<b class="neg">${fmt.cant(v)}</b>` : '') },
  ];
  return html`<${Cab} titulo="Traspasos" sub="Botellas que se mueven entre tus ubicaciones, con su valor en dinero."
      ayuda="Elige de dónde sale y a dónde llega, agrega los productos y registra el traspaso. Queda 'en tránsito' hasta que lo recibes en el destino (ahí confirmas cuánto llegó). Si llega menos, la diferencia queda como faltante: baja la existencia de la empresa y se ve en Movimientos con el folio. El costo de cada botella se congela al crear el traspaso.">
      <button class="btn" onClick=${() => setNuevo(true)}>+ Nuevo traspaso</button>
    <//>
    <${Chips} items=${[
      { v: fmt.num(cuenta['En tránsito']), t: `En tránsito · ${fmt.money(enTransito.reduce((s, t) => s + t.costo, 0))}`, c: cuenta['En tránsito'] ? 'ambar' : 'gris', onClick: () => setFiltro('En tránsito') },
      { v: fmt.num(cuenta.Recibido), t: 'Recibidos', c: 'verde', onClick: () => setFiltro('Recibido') },
      { v: fmt.num(faltantes.length), t: `Con faltante · ${fmt.money(faltantes.reduce((s, t) => s + t.costoFaltante, 0))}`, c: faltantes.length ? 'rojo' : 'gris' },
      { v: fmt.num(cuenta.Cancelado), t: 'Cancelados', c: 'gris', onClick: () => setFiltro('Cancelado') }]} />
    <div class="filtros-linea"><${Filtro} valor=${filtro} onCambio=${setFiltro} opciones=${[{ v: 'todos', t: 'Todos' }, { v: 'En tránsito', t: 'En tránsito' }, { v: 'Recibido', t: 'Recibidos' }, { v: 'Cancelado', t: 'Cancelados' }]} /></div>
    <${Tabla} cols=${cols} filas=${filas} clave=${(t) => t.id} onFila=${(t) => setAbierto(t.id)} vacio="Aún no hay traspasos. Crea el primero con + Nuevo traspaso." />
    ${nuevo ? html`<${NuevoTraspaso} db=${db} calc=${calc} onCerrar=${() => setNuevo(false)} onListo=${async () => { setNuevo(false); await recargar(['traspasos', 'inventario']); }} />` : null}
    ${abierto ? html`<${DetalleTraspaso} t=${(db.traspasos || []).find((x) => x.id === abierto)} db=${db} calc=${calc} onCerrar=${() => setAbierto(null)} onListo=${async () => { setAbierto(null); await recargar(['traspasos', 'inventario']); }} />` : null}`;
}

// ---------------------------------------------------------------- Nuevo traspaso
const costoDe = (calc, sku) => { const f = calc.preciosVenta.filas.find((x) => x.sku === sku); return f && f.costoTotal !== null && f.costoTotal !== undefined ? f.costoTotal : null; };
const precioDe = (calc, sku) => { const f = calc.preciosVenta.filas.find((x) => x.sku === sku); const p = f ? (f.base ?? f.precioVenta) : null; return p === null || p === undefined ? null : p; };

function NuevoTraspaso({ db, calc, onCerrar, onListo }) {
  const activas = (db.ubicaciones || []).filter((u) => u.activa !== false);
  const principal = ubicacionPrincipal(db.ubicaciones);
  const [f, setF] = useState({ fecha: hoyISO(), origen: principal.id, destino: (activas.find((u) => u.id !== principal.id) || {}).id, nota: '', recibirYa: false, lineas: [{ sku: null, cantidad: 1 }] });
  const [guardando, setGuardando] = useState(false);
  const setL = (i, c) => setF({ ...f, lineas: f.lineas.map((l, j) => (j === i ? { ...l, ...c } : l)) });
  const llenas = f.lineas.filter((l) => l.sku && l.cantidad > 0);
  const totales = llenas.reduce((a, l) => { const c = costoDe(calc, l.sku), p = precioDe(calc, l.sku); return { b: a.b + l.cantidad, costo: a.costo + (c === null ? 0 : c * l.cantidad), precio: a.precio + (p === null ? 0 : p * l.cantidad), sinCosto: a.sinCosto + (c === null ? 1 : 0) }; }, { b: 0, costo: 0, precio: 0, sinCosto: 0 });
  const pegar = (rows) => {
    const vacias = f.lineas.filter((l) => l.sku);
    const ya = new Map(vacias.map((l) => [l.sku, l]));
    for (const r of rows) { const x = ya.get(r.sku); if (x) x.cantidad = (x.cantidad || 0) + r.cantidad; else vacias.push({ sku: r.sku, cantidad: r.cantidad }); }
    setF({ ...f, lineas: vacias.map((l) => ({ ...l })) });
  };
  const guardar = async () => {
    if (!f.origen || !f.destino) return toast('Elige de dónde sale y a dónde llega.', 'error');
    if (f.origen === f.destino) return toast('El origen y el destino deben ser distintos.', 'error');
    if (!llenas.length) return toast('Agrega al menos un producto con cantidad.', 'error');
    const filas = llenas.map((l) => ({ sku: l.sku, cantidad: l.cantidad, costo_unit: r2(costoDe(calc, l.sku)), precio_unit: r2(precioDe(calc, l.sku)) }));
    const falta = faltaEnOrigen(filas, calc.porUbicacion, f.origen);
    if (falta.length) {
      const txt = falta.slice(0, 4).map((x) => `${(calc.productosMap.get(x.sku) || {}).producto || x.sku} (pides ${fmt.cant(x.pide)}, hay ${fmt.cant(x.hay)})`).join('; ');
      if (!(await confirmar(`En ${nombreUbicacion(db, f.origen)} hay menos de lo que quieres mandar: ${txt}${falta.length > 4 ? '…' : ''}. Si sigues, esa ubicación quedará con existencia negativa. ¿Registrar el traspaso de todos modos?`, { titulo: 'Más de lo que hay', ok: 'Registrar de todos modos' }))) return;
    }
    setGuardando(true);
    const r = await intentar(() => rpc('cp_crear_traspaso', { p: cargaTraspaso({ fecha: f.fecha, origen_id: f.origen, destino_id: f.destino, nota: f.nota.trim(), recibir_ya: f.recibirYa, filas }) }),
      f.recibirYa ? 'Traspaso registrado y recibido' : 'Traspaso registrado: queda en tránsito');
    setGuardando(false);
    if (r) onListo(r);
  };
  const selUb = (k, t) => html`<${Campo} t=${t}><select value=${f[k]} onChange=${(e) => setF({ ...f, [k]: Number(e.target.value) })}>
    ${activas.map((u) => html`<option value=${u.id} selected=${u.id === f[k]}>${u.nombre}</option>`)}</select><//>`;
  return html`<${Modal} titulo="Nuevo traspaso" onCerrar=${onCerrar} ancho="760px">
    <div class="form">
      <div class="rejilla2">${selUb('origen', 'Sale de')}${selUb('destino', 'Llega a')}</div>
      <div class="rejilla2">
        <${Campo} t="Fecha"><input type="date" value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
        <${Campo} t="Nota (opcional)"><input value=${f.nota} onInput=${(e) => setF({ ...f, nota: e.target.value })} placeholder="Ej. surtido de fin de semana" /><//>
      </div>
      ${f.origen === f.destino ? html`<div class="aviso rojo">El origen y el destino son la misma ubicación.</div>` : null}
      ${f.lineas.map((l, i) => {
        const hay = l.sku ? existenciaEn(calc.porUbicacion, l.sku, f.origen) : null;
        const c = l.sku ? costoDe(calc, l.sku) : null;
        return html`<div class="tr-linea" key=${i}>
          <${SelProducto} productos=${db.productos} value=${l.sku} onChange=${(sku) => setL(i, { sku })} placeholder="Buscar producto o SKU…" />
          <${Campo} t="Botellas"><${NumInput} value=${l.cantidad} onInput=${(v) => setL(i, { cantidad: v })} /><//>
          <div class="cl-imp"><small>Valor a costo</small><b>${c === null ? '—' : fmt.money(c * (l.cantidad || 0))}</b></div>
          ${l.sku ? html`<p class="tr-nota">En ${nombreUbicacion(db, f.origen)} hay <b class=${l.cantidad > hay ? 'neg' : ''}>${fmt.cant(hay)}</b>${c === null ? ' · sin costo de hoy (no se valorará)' : ` · costo ${fmt.money(c)} c/u`}
            ${f.lineas.length > 1 ? html` · <button class="enlace" onClick=${() => setF({ ...f, lineas: f.lineas.filter((_, j) => j !== i) })}>quitar</button>` : null}</p>` : null}
        </div>`;
      })}
      <div class="barra-accion">
        <button class="btn sec" onClick=${() => setF({ ...f, lineas: [...f.lineas, { sku: null, cantidad: 1 }] })}>+ Otro producto</button>
        <${BotonPegar} db=${db} titulo="Pegar la lista del traspaso" boton="Agregar al traspaso" onListo=${pegar} />
      </div>
      <div class="rejilla-res"><div class="kv"><span>Botellas</span><b>${fmt.cant(totales.b)}</b></div>
        <div class="kv"><span>Valor a costo</span><b>${fmt.money(totales.costo)}</b></div>
        <div class="kv"><span>Valor a precio de venta</span><b>${fmt.money(totales.precio)}</b></div></div>
      ${totales.sinCosto ? html`<p class="nota">${totales.sinCosto} producto(s) no tienen costo de hoy: salen del traspaso sin valor.</p>` : null}
      <label class="check-linea"><input type="checkbox" checked=${f.recibirYa} onChange=${(e) => setF({ ...f, recibirYa: e.target.checked })} /> Recibir de inmediato (úsalo cuando la mercancía ya llegó al destino y no hay viaje)</label>
      <div class="barra-accion"><button class="btn" disabled=${guardando} onClick=${guardar}>${f.recibirYa ? 'Registrar y recibir' : 'Registrar traspaso'}</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
    </div>
  <//>`;
}

// ---------------------------------------------------------------- Detalle: recibir o cancelar
function DetalleTraspaso({ t, db, calc, onCerrar, onListo }) {
  const [rec, setRec] = useState(() => Object.fromEntries(((t && t.items) || []).map((i) => [i.id, i.cantidad])));
  const [nota, setNota] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  if (!t) return null;
  const enTransito = t.estatus === 'En tránsito';
  const v = valorTraspaso(t.items);
  const nom = (sku) => (calc.productosMap.get(sku) || {}).producto || sku;
  const faltaN = (t.items || []).reduce((s, i) => s + Math.max(i.cantidad - (rec[i.id] ?? i.cantidad), 0), 0);
  const recibir = async () => {
    for (const i of t.items) { const r = rec[i.id]; if (r === null || r === undefined || r < 0 || r > i.cantidad) return toast(`Revisa lo recibido de ${nom(i.sku)}: debe ir de 0 a ${fmt.cant(i.cantidad)}.`, 'error'); }
    if (faltaN > 0 && !(await confirmar(`Llegaron ${fmt.cant(faltaN)} botellas menos de las enviadas. Se anotarán como faltante: bajan la existencia de la empresa y queda en Movimientos con el folio ${t.folio}. ¿Confirmar la recepción?`, { titulo: 'Recibir con faltante', ok: 'Recibir con faltante' }))) return;
    setTrabajando(true);
    const r = await intentar(() => rpc('cp_recibir_traspaso', { p_id: t.id, p_recibidas: t.items.map((i) => ({ item_id: i.id, cantidad: rec[i.id] })), p_nota: nota.trim() || null }), faltaN ? 'Traspaso recibido con faltante' : 'Traspaso recibido');
    setTrabajando(false);
    if (r) onListo();
  };
  const cancelar = async () => {
    if (!(await confirmar(`El traspaso ${t.folio} se cancela y las botellas siguen en ${nombreUbicacion(db, t.origen_id)}. Esto no se puede deshacer (haz otro traspaso si lo necesitas).`, { titulo: 'Cancelar traspaso', ok: 'Cancelar traspaso', peligro: true }))) return;
    setTrabajando(true);
    const r = await intentar(() => rpc('cp_cancelar_traspaso', { p_id: t.id, p_motivo: nota.trim() || null }), 'Traspaso cancelado');
    setTrabajando(false);
    if (r) onListo();
  };
  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true, v: (i) => nom(i.sku) },
    { k: 'cantidad', t: 'Enviadas', f: 'cant' },
    { k: 'cantidad_recibida', t: 'Recibidas', sort: false, f: (x, i) => (enTransito
      ? html`<span class="inv-celda"><${NumInput} value=${rec[i.id]} onInput=${(n) => setRec({ ...rec, [i.id]: n })} /></span>`
      : t.estatus === 'Cancelado' ? '—' : html`<b class=${x < i.cantidad ? 'neg' : ''}>${fmt.cant(x)}</b>`) },
    { k: 'costo_unit', t: 'Costo unit.', f: 'money' },
    { k: 'importe', t: 'Valor a costo', f: 'money', v: (i) => (i.costo_unit === null || i.costo_unit === undefined ? null : i.costo_unit * i.cantidad) },
  ];
  return html`<${Modal} titulo=${`Traspaso ${t.folio}`} onCerrar=${onCerrar} ancho="820px">
    <div class="rejilla4 esc-datos">
      <div><small>Sale de</small><b>${nombreUbicacion(db, t.origen_id)}</b></div>
      <div><small>Llega a</small><b>${nombreUbicacion(db, t.destino_id)}</b></div>
      <div><small>Fecha</small><b>${fmt.fecha(t.fecha)}</b></div>
      <div><small>Estatus</small><b><span class=${'badge ' + COLOR[t.estatus]}>${t.estatus.toUpperCase()}</span>${t.fecha_recibido ? ` ${fmt.fecha(t.fecha_recibido)}` : ''}</b></div>
    </div>
    ${t.nota ? html`<p class="nota">Nota: ${t.nota}</p>` : null}
    ${t.nota_recibo ? html`<p class="nota">${t.estatus === 'Cancelado' ? 'Motivo' : 'Al recibir'}: ${t.nota_recibo}</p>` : null}
    <${Tabla} cols=${cols} filas=${t.items || []} clave=${(i) => i.id} />
    <div class="rejilla-res"><div class="kv"><span>Botellas enviadas</span><b>${fmt.cant(v.botellas)}</b></div>
      <div class="kv"><span>Valor a costo</span><b>${fmt.money(v.costo)}</b></div>
      <div class="kv"><span>Valor a precio de venta</span><b>${fmt.money(v.precio)}</b></div>
      ${t.estatus === 'Recibido' && v.botellasFaltantes > 0 ? html`<div class="kv"><span>Faltaron</span><b class="neg">${fmt.cant(v.botellasFaltantes)} · ${fmt.money(v.costoFaltante)}</b></div>` : null}</div>
    ${enTransito ? html`
      ${faltaN > 0 ? html`<div class="aviso ambar">Con lo que capturaste, <b>faltan ${fmt.cant(faltaN)} botellas</b>: quedarán como faltante.</div>` : null}
      <${Campo} t="Nota (opcional)"><input value=${nota} onInput=${(e) => setNota(e.target.value)} placeholder="Ej. llegó una caja maltratada" /><//>
      <div class="barra-accion"><button class="btn" disabled=${trabajando} onClick=${recibir}>Recibir en ${nombreUbicacion(db, t.destino_id)}</button>
        <button class="btn sec" onClick=${onCerrar}>Cerrar</button><button class="btn peligro" disabled=${trabajando} onClick=${cancelar}>Cancelar traspaso</button></div>`
      : html`<div class="barra-accion"><button class="btn sec" onClick=${onCerrar}>Cerrar</button></div>`}
  <//>`;
}
