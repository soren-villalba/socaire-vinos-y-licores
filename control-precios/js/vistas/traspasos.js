// Ubicaciones (sucursales) y traspasos entre ellas. Con una sola ubicación, la app no muestra nada de esto.
import { html, useState, useMemo, useRef, fmt, Tabla, Chips, Cab, Campo, NumInput, SelProducto, Modal, Filtro, intentar, toast, confirmar } from '../ui.js';
import { rpc, insertar, actualizar } from '../datos.js';
import { hoyISO } from '../calc.js';
import { hayVariasUbicaciones, ubicacionPrincipal, existenciaEn, valorTraspaso, cargaTraspaso, faltaEnOrigen, resumenTraspasos, ubDeBotella, cuentaRecepcion } from '../ubicaciones.js';
import { etiquetadasEnAlmacen } from '../salida.js';
import { codigoLegible } from '../barras.js';
import { BotonPegar } from './pegar.js';
import { buscarCodigo, pitido, CampoEscaneo } from './inventario.js';
import { nombreUbicacion } from './ubicacion-ui.js';

const r2 = (x) => (x === null || x === undefined ? null : Math.round(x * 100) / 100);
const COLOR = { 'En tránsito': 'ambar', Recibido: 'verde', Cancelado: 'gris' };
const ESTADO = { en_almacen: 'en almacén', vendida: 'vendida', merma: 'merma', muestra: 'muestra', en_transito: 'en tránsito en otro traspaso', extraviada: 'extraviada' };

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
    <p class="nota">La <b>principal</b> es donde cae todo lo que ya tenías registrado. Agrega una ubicación por cada sucursal o almacén; desde ese momento aparecen los traspasos y puedes ver la existencia de cada una. Con una sola ubicación, nada de esto se muestra.${db.clientes ? html` Lo que agregues aquí es del mismo cliente que la principal; las tiendas de otros clientes se dan de alta en <a href="#/clientes">Clientes</a>.` : ''}</p>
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
  const filas = useMemo(() => [...(db.traspasos || [])].reverse().map((t) => ({ ...t, ruta: `${nombre(t.origen_id)} → ${nombre(t.destino_id)}`, conCodigo: (t.unidades || []).length, ...valorTraspaso(t.items) }))
    .filter((t) => filtro === 'todos' || t.estatus === filtro), [db.traspasos, db.ubicaciones, filtro]);
  const todos = (db.traspasos || []).map((t) => ({ ...t, ...valorTraspaso(t.items) }));
  const cuenta = resumenTraspasos(db.traspasos);
  const enTransito = todos.filter((t) => t.estatus === 'En tránsito');
  const faltantes = todos.filter((t) => t.estatus === 'Recibido' && t.botellasFaltantes > 0);
  const extraviadas = (db.unidades || []).filter((u) => u.estado === 'extraviada').length;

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
    { k: 'conCodigo', t: 'Con código', f: (v) => (v ? fmt.cant(v) : '') },
    { k: 'costo', t: 'Valor a costo', f: 'money' },
    { k: 'estatus', t: 'Estatus', f: (v) => html`<span class=${'badge ' + COLOR[v]}>${v.toUpperCase()}</span>` },
    { k: 'botellasFaltantes', t: 'Faltaron', f: (v) => (v > 0 ? html`<b class="neg">${fmt.cant(v)}</b>` : '') },
  ];
  return html`<${Cab} titulo="Traspasos" sub="Botellas que se mueven entre tus ubicaciones, con su valor en dinero."
      ayuda="Elige de dónde sale y a dónde llega, agrega los productos (a mano, con la pistola o pegando una lista) y registra el traspaso. Queda 'en tránsito' hasta que lo recibes en el destino. Las botellas con etiqueta Socaire que escaneas viajan con su código: al recibir, escaneas las que llegaron y las que no quedan 'extraviadas' con su historial. Si llega menos de lo enviado, la diferencia es un faltante: baja la existencia de la empresa y se ve en Movimientos con el folio. El costo de cada botella se congela al crear el traspaso.">
      <button class="btn" onClick=${() => setNuevo(true)}>+ Nuevo traspaso</button>
    <//>
    <${Chips} items=${[
      { v: fmt.num(cuenta['En tránsito']), t: `En tránsito · ${fmt.money(enTransito.reduce((s, t) => s + t.costo, 0))}`, c: cuenta['En tránsito'] ? 'ambar' : 'gris', onClick: () => setFiltro('En tránsito') },
      { v: fmt.num(cuenta.Recibido), t: 'Recibidos', c: 'verde', onClick: () => setFiltro('Recibido') },
      { v: fmt.num(faltantes.length), t: `Con faltante · ${fmt.money(faltantes.reduce((s, t) => s + t.costoFaltante, 0))}`, c: faltantes.length ? 'rojo' : 'gris' },
      ...(extraviadas ? [{ v: fmt.num(extraviadas), t: 'Botellas extraviadas (con código)', c: 'rojo' }] : []),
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
  const [f, setF] = useState({ fecha: hoyISO(), origen: principal.id, destino: (activas.find((u) => u.id !== principal.id) || {}).id, nota: '', recibirYa: false });
  // Líneas y botellas con código en refs: la pistola puede mandar dos lecturas antes de que se redibuje.
  const [lineas, setLineasS] = useState([{ sku: null, cantidad: 1 }]);
  const lineasRef = useRef(lineas);
  const setLineas = (n) => { lineasRef.current = n; setLineasS(n); };
  const [series, setSeriesS] = useState([]); // botellas con código escaneadas [{ id, serie, sku }]
  const seriesRef = useRef(series);
  const setSeries = (a) => { seriesRef.current = a; setSeriesS(a); };
  const [ultimo, setUltimo] = useState(null);
  const sinEtiquetaOk = useRef(new Set());
  const [guardando, setGuardando] = useState(false);
  const setL = (i, c) => setLineas(lineasRef.current.map((l, j) => (j === i ? { ...l, ...c } : l)));
  const llenas = lineas.filter((l) => l.sku && l.cantidad > 0);
  const totales = llenas.reduce((a, l) => { const c = costoDe(calc, l.sku), p = precioDe(calc, l.sku); return { b: a.b + l.cantidad, costo: a.costo + (c === null ? 0 : c * l.cantidad), precio: a.precio + (p === null ? 0 : p * l.cantidad), sinCosto: a.sinCosto + (c === null ? 1 : 0) }; }, { b: 0, costo: 0, precio: 0, sinCosto: 0 });
  const conCodigoDe = (sku) => series.filter((s) => s.sku === sku).length;

  const cambiaOrigen = (id) => { setF({ ...f, origen: id }); if (seriesRef.current.length) { setSeries([]); toast('Cambiaste el origen: se quitaron las botellas con código escaneadas (siguen las cantidades).'); } };
  const pegar = (rows) => {
    const ls = lineasRef.current.filter((l) => l.sku).map((l) => ({ ...l }));
    const ya = new Map(ls.map((l) => [l.sku, l]));
    for (const r of rows) { const x = ya.get(r.sku); if (x) x.cantidad = (x.cantidad || 0) + r.cantidad; else ls.push({ sku: r.sku, cantidad: r.cantidad }); }
    setLineas(ls);
  };
  // Pistola: una botella con etiqueta Socaire viaja con su código; una de fábrica solo suma cantidad.
  const leer = (c) => {
    const r = buscarCodigo(db, c);
    if (!r) { pitido(false); toast('Ese código no está registrado. Se liga en Inventario → Códigos.', 'error'); return; }
    if (r.unidad) {
      const u = r.unidad;
      if (u.estado !== 'en_almacen') { pitido(false); toast(`Esa botella (${u.serie}) figura como ${ESTADO[u.estado] || u.estado}${u.estado === 'vendida' ? ` a ${u.cliente_folio || '—'}` : ''}. No se puede enviar.`, 'error'); return; }
      if (ubDeBotella(u, principal.id) !== f.origen) { pitido(false); toast(`Esa botella está en ${nombreUbicacion(db, ubDeBotella(u, principal.id))}, no en ${nombreUbicacion(db, f.origen)}.`, 'error'); return; }
      if (seriesRef.current.some((x) => x.serie === u.serie)) { pitido(false); toast('Esa botella ya está en este traspaso. No se cuenta otra vez.', 'error'); return; }
      setSeries([...seriesRef.current, { id: u.id, serie: u.serie, sku: u.sku }]);
    }
    const sku = r.p.sku;
    const ls = lineasRef.current.filter((l) => l.sku).map((l) => ({ ...l }));
    const x = ls.find((l) => l.sku === sku);
    if (x) x.cantidad = (x.cantidad || 0) + r.unidades; else ls.push({ sku, cantidad: r.unidades });
    setLineas(ls);
    const etiquetadas = r.unidad || sinEtiquetaOk.current.has(sku) ? 0 : etiquetadasEnAlmacen(db.unidades, sku, seriesRef.current, f.origen, principal.id);
    pitido(!etiquetadas && existenciaEn(calc.porUbicacion, sku, f.origen) >= (x ? x.cantidad : r.unidades));
    setUltimo({ p: r.p, unidades: r.unidades, etiquetadas, codigo: !!r.unidad });
  };
  const quitarUltima = () => {
    if (!ultimo) return;
    const ls = lineasRef.current.map((l) => (l.sku === ultimo.p.sku ? { ...l, cantidad: Math.max((l.cantidad || 0) - ultimo.unidades, 0) } : l)).filter((l) => !(l.sku && !(l.cantidad > 0)));
    setLineas(ls.length ? ls : [{ sku: null, cantidad: 1 }]);
    setUltimo(null);
    toast('Lectura quitada. Ahora escanea la etiqueta Socaire de esa botella.');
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
    const carga = cargaTraspaso({ fecha: f.fecha, origen_id: f.origen, destino_id: f.destino, nota: f.nota.trim(), recibir_ya: f.recibirYa, filas, series: seriesRef.current });
    const r = await intentar(() => rpc('cp_crear_traspaso', { p: carga }), f.recibirYa ? 'Traspaso registrado y recibido' : 'Traspaso registrado: queda en tránsito');
    setGuardando(false);
    if (r) onListo(r);
  };
  const selUb = (k, t, alCambiar) => html`<${Campo} t=${t}><select value=${f[k]} onChange=${(e) => alCambiar(Number(e.target.value))}>
    ${activas.map((u) => html`<option value=${u.id} selected=${u.id === f[k]}>${u.nombre}</option>`)}</select><//>`;
  const nConCodigo = series.length;
  return html`<${Modal} titulo="Nuevo traspaso" onCerrar=${onCerrar} ancho="760px">
    <div class="form">
      <div class="rejilla2">${selUb('origen', 'Sale de', cambiaOrigen)}${selUb('destino', 'Llega a', (id) => setF({ ...f, destino: id }))}</div>
      <div class="rejilla2">
        <${Campo} t="Fecha"><input type="date" value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
        <${Campo} t="Nota (opcional)"><input value=${f.nota} onInput=${(e) => setF({ ...f, nota: e.target.value })} placeholder="Ej. surtido de fin de semana" /><//>
      </div>
      ${f.origen === f.destino ? html`<div class="aviso rojo">El origen y el destino son la misma ubicación.</div>` : null}
      <${CampoEscaneo} onCodigo=${leer} placeholder="Escanea las botellas que salen (o agrégalas abajo)" />
      ${ultimo ? html`<div class=${'aviso ' + (ultimo.etiquetadas ? 'rojo' : 'verde')}><b>${ultimo.p.producto}</b> · +${ultimo.unidades}${ultimo.codigo ? ' · viaja con su código' : ''}</div>` : null}
      ${ultimo && ultimo.etiquetadas ? html`<div class="aviso rojo" role="alert"><b>¿Esta botella tiene etiqueta Socaire?</b> Leíste el código de fábrica, y de ${ultimo.p.producto} hay ${fmt.num(ultimo.etiquetadas)} ${ultimo.etiquetadas === 1 ? 'botella etiquetada' : 'botellas etiquetadas'} en ${nombreUbicacion(db, f.origen)}. Si la que tienes en la mano trae etiqueta, quita esta lectura y escanea la etiqueta; si no, viajará sin código.
        <div class="barra-accion"><button class="btn" onClick=${quitarUltima}>Sí tiene etiqueta: quitar esta lectura</button>
        <button class="btn sec" onClick=${() => { sinEtiquetaOk.current.add(ultimo.p.sku); setUltimo({ ...ultimo, etiquetadas: 0 }); }}>No tiene etiqueta, seguir</button></div></div>` : null}
      ${lineas.map((l, i) => {
        const hay = l.sku ? existenciaEn(calc.porUbicacion, l.sku, f.origen) : null;
        const c = l.sku ? costoDe(calc, l.sku) : null;
        const cc = l.sku ? conCodigoDe(l.sku) : 0;
        return html`<div class="tr-linea" key=${i}>
          <${SelProducto} productos=${db.productos} value=${l.sku} onChange=${(sku) => { if (l.sku && sku !== l.sku) setSeries(seriesRef.current.filter((s) => s.sku !== l.sku)); setL(i, { sku }); }} placeholder="Buscar producto o SKU…" />
          <${Campo} t="Botellas"><${NumInput} value=${l.cantidad} onInput=${(v) => setL(i, { cantidad: v })} /><//>
          <div class="cl-imp"><small>Valor a costo</small><b>${c === null ? '—' : fmt.money(c * (l.cantidad || 0))}</b></div>
          ${l.sku ? html`<p class="tr-nota">En ${nombreUbicacion(db, f.origen)} hay <b class=${l.cantidad > hay ? 'neg' : ''}>${fmt.cant(hay)}</b>${c === null ? ' · sin costo de hoy (no se valorará)' : ` · costo ${fmt.money(c)} c/u`}${cc ? html` · <b>${fmt.cant(cc)} con código</b>` : ''}
            ${lineas.length > 1 ? html` · <button class="enlace" onClick=${() => { setSeries(seriesRef.current.filter((s) => s.sku !== l.sku)); setLineas(lineasRef.current.filter((_, j) => j !== i)); }}>quitar</button>` : null}</p>` : null}
        </div>`;
      })}
      <div class="barra-accion">
        <button class="btn sec" onClick=${() => setLineas([...lineasRef.current, { sku: null, cantidad: 1 }])}>+ Otro producto</button>
        <${BotonPegar} db=${db} titulo="Pegar la lista del traspaso" boton="Agregar al traspaso" onListo=${pegar} />
      </div>
      <div class="rejilla-res"><div class="kv"><span>Botellas</span><b>${fmt.cant(totales.b)}</b></div>
        <div class="kv"><span>Con código único</span><b>${fmt.num(nConCodigo)} de ${fmt.cant(totales.b)}</b></div>
        <div class="kv"><span>Valor a costo</span><b>${fmt.money(totales.costo)}</b></div>
        <div class="kv"><span>Valor a precio de venta</span><b>${fmt.money(totales.precio)}</b></div></div>
      ${totales.sinCosto ? html`<p class="nota">${totales.sinCosto} producto(s) no tienen costo de hoy: salen del traspaso sin valor.</p>` : null}
      <label class="check-linea"><input type="checkbox" checked=${f.recibirYa} onChange=${(e) => setF({ ...f, recibirYa: e.target.checked })} /> Recibir de inmediato (úsalo cuando la mercancía ya llegó al destino y no hay viaje; todas las botellas con código llegan)</label>
      <div class="barra-accion"><button class="btn" disabled=${guardando} onClick=${guardar}>${f.recibirYa ? 'Registrar y recibir' : 'Registrar traspaso'}</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
    </div>
  <//>`;
}

// ---------------------------------------------------------------- Detalle: recibir o cancelar
function DetalleTraspaso({ t, db, calc, onCerrar, onListo }) {
  const vinc = (t && t.unidades) || [];
  const conCodigo = vinc.length > 0;
  const [rec, setRec] = useState({}); // renglón → botellas SIN código que llegaron (si no se toca, todas las que no tienen código)
  const [llegaron, setLlegaron] = useState(() => new Set()); // ids de botellas con código escaneadas
  const [ultimo, setUltimo] = useState(null);
  const [nota, setNota] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  if (!t) return null;
  const enTransito = t.estatus === 'En tránsito';
  const v = valorTraspaso(t.items);
  const nom = (sku) => (calc.productosMap.get(sku) || {}).producto || sku;
  const botella = (id) => (db.unidades || []).find((u) => u.id === id);
  const cuenta = cuentaRecepcion(t.items || [], vinc, llegaron, rec);
  const porId = new Map(cuenta.renglones.map((r) => [r.id, r]));

  const leer = (c) => {
    const r = buscarCodigo(db, c);
    if (!r || !r.unidad) { pitido(false); toast('Escanea la etiqueta Socaire de cada botella con código. Las botellas sin código se capturan en la columna "Sin código".', 'error'); return; }
    const x = vinc.find((q) => q.unidad_id === r.unidad.id);
    if (!x) { pitido(false); toast(`Esa botella (${r.unidad.serie}) no viaja en este traspaso.`, 'error'); return; }
    if (llegaron.has(x.unidad_id)) { pitido(false); toast('Esa botella ya la habías escaneado.', 'error'); return; }
    pitido(true);
    setLlegaron((s) => new Set(s).add(x.unidad_id));
    setUltimo({ p: r.p, serie: r.unidad.serie });
  };
  const alternar = (id) => setLlegaron((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const recibir = async () => {
    for (const r of cuenta.renglones) {
      const i = t.items.find((x) => x.id === r.id);
      if (!(r.sinCodigo >= 0) || r.sinCodigo > i.cantidad - r.conCodigo) return toast(`Revisa lo recibido sin código de ${nom(i.sku)}: debe ir de 0 a ${fmt.cant(i.cantidad - r.conCodigo)}.`, 'error');
    }
    const partes = [];
    if (cuenta.faltan > 0) partes.push(`Llegaron ${fmt.cant(cuenta.faltan)} botellas menos de las enviadas: se anotarán como faltante (bajan la existencia de la empresa y queda en Movimientos con el folio ${t.folio}).`);
    if (cuenta.extraviadas > 0) partes.push(`${cuenta.extraviadas === 1 ? 'Una botella con código no se escaneó' : `${cuenta.extraviadas} botellas con código no se escanearon`}: ${cuenta.extraviadas === 1 ? 'quedará' : 'quedarán'} como EXTRAVIADA${cuenta.extraviadas === 1 ? '' : 's'} en ${nombreUbicacion(db, t.destino_id)}, con su historial. Si aparecen, se regresan al almacén desde su ficha.`);
    if (partes.length && !(await confirmar(partes.join(' ') + ' ¿Confirmar la recepción?', { titulo: 'Recibir con faltante', ok: 'Recibir con faltante' }))) return;
    setTrabajando(true);
    const r = await intentar(() => rpc('cp_recibir_traspaso', {
      p_id: t.id, p_recibidas: cuenta.renglones.map((x) => ({ item_id: x.id, cantidad: x.recibidas })), p_nota: nota.trim() || null,
      p_unidades_recibidas: conCodigo ? [...llegaron] : null,
    }), partes.length ? 'Traspaso recibido con faltante' : 'Traspaso recibido');
    setTrabajando(false);
    if (r) onListo();
  };
  const cancelar = async () => {
    if (!(await confirmar(`El traspaso ${t.folio} se cancela y las botellas siguen en ${nombreUbicacion(db, t.origen_id)}${conCodigo ? ' (las con código regresan a su lugar)' : ''}. Esto no se puede deshacer (haz otro traspaso si lo necesitas).`, { titulo: 'Cancelar traspaso', ok: 'Cancelar traspaso', peligro: true }))) return;
    setTrabajando(true);
    const r = await intentar(() => rpc('cp_cancelar_traspaso', { p_id: t.id, p_motivo: nota.trim() || null }), 'Traspaso cancelado');
    setTrabajando(false);
    if (r) onListo();
  };
  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true, v: (i) => nom(i.sku) },
    { k: 'cantidad', t: 'Enviadas', f: 'cant' },
    ...(conCodigo ? [{ k: 'conCodigo', t: 'Con código', v: (i) => (porId.get(i.id) || {}).conCodigo, f: (x) => (x ? fmt.cant(x) : '') }] : []),
    ...(conCodigo && enTransito ? [{ k: 'escaneadas', t: 'Escaneadas', v: (i) => (porId.get(i.id) || {}).escaneadas, f: (x, i) => (porId.get(i.id).conCodigo ? html`<b class=${x < porId.get(i.id).conCodigo ? 'ambar-t' : 'pos'}>${fmt.cant(x)}</b>` : '') }] : []),
    { k: 'cantidad_recibida', t: conCodigo && enTransito ? 'Sin código que llegaron' : 'Recibidas', sort: false, f: (x, i) => (enTransito
      ? html`<span class="inv-celda"><${NumInput} value=${(porId.get(i.id) || {}).sinCodigo} onInput=${(n) => setRec({ ...rec, [i.id]: n === null ? 0 : n })} /></span>`
      : t.estatus === 'Cancelado' ? '—' : html`<b class=${x < i.cantidad ? 'neg' : ''}>${fmt.cant(x)}</b>`) },
    { k: 'costo_unit', t: 'Costo unit.', f: 'money' },
    { k: 'importe', t: 'Valor a costo', f: 'money', v: (i) => (i.costo_unit === null || i.costo_unit === undefined ? null : i.costo_unit * i.cantidad) },
  ];
  const filasBot = vinc.map((x) => ({ ...x, b: botella(x.unidad_id) }));
  const colsBot = [
    ...(enTransito ? [{ k: 'ok', t: 'Llegó', sort: false, f: (_, x) => html`<input type="checkbox" aria-label=${'Llegó ' + (x.b ? x.b.serie : '')} checked=${llegaron.has(x.unidad_id)} onChange=${() => alternar(x.unidad_id)} />` }] : []),
    { k: 'serie', t: 'Código único', cls: 'mono', v: (x) => (x.b ? x.b.serie : ''), f: (s) => codigoLegible(s) },
    { k: 'producto', t: 'Producto', principal: true, v: (x) => nom(x.b ? x.b.sku : ''), f: (s, x) => nom(x.b ? x.b.sku : '') },
    { k: 'res', t: 'Resultado', sort: false, f: (_, x) => (enTransito ? (llegaron.has(x.unidad_id) ? html`<span class="badge verde">LLEGÓ</span>` : html`<span class="badge ambar">POR ESCANEAR</span>`)
      : t.estatus === 'Cancelado' ? html`<span class="badge gris">REGRESÓ AL ORIGEN</span>`
      : x.recibida ? html`<span class="badge verde">LLEGÓ</span>` : html`<span class="badge rojo">NO LLEGÓ${x.b && x.b.estado === 'extraviada' ? ' · EXTRAVIADA' : ''}</span>`) },
  ];
  return html`<${Modal} titulo=${`Traspaso ${t.folio}`} onCerrar=${onCerrar} ancho="860px">
    <div class="rejilla4 esc-datos">
      <div><small>Sale de</small><b>${nombreUbicacion(db, t.origen_id)}</b></div>
      <div><small>Llega a</small><b>${nombreUbicacion(db, t.destino_id)}</b></div>
      <div><small>Fecha</small><b>${fmt.fecha(t.fecha)}</b></div>
      <div><small>Estatus</small><b><span class=${'badge ' + COLOR[t.estatus]}>${t.estatus.toUpperCase()}</span>${t.fecha_recibido ? ` ${fmt.fecha(t.fecha_recibido)}` : ''}</b></div>
    </div>
    ${t.nota ? html`<p class="nota">Nota: ${t.nota}</p>` : null}
    ${t.nota_recibo ? html`<p class="nota">${t.estatus === 'Cancelado' ? 'Motivo' : 'Al recibir'}: ${t.nota_recibo}</p>` : null}
    ${enTransito && conCodigo ? html`<${CampoEscaneo} onCodigo=${leer} placeholder="Escanea las botellas con código que llegaron" />
      ${ultimo ? html`<div class="aviso verde"><b>${ultimo.p.producto}</b> · <span class="mono">${codigoLegible(ultimo.serie)}</span> llegó (${fmt.num(llegaron.size)} de ${fmt.num(vinc.length)})</div>` : null}
      <div class="barra-accion"><button class="btn sec" onClick=${() => setLlegaron(new Set(vinc.map((x) => x.unidad_id)))}>Marcar todas como llegadas</button>
        <button class="btn sec" disabled=${!llegaron.size} onClick=${() => setLlegaron(new Set())}>Quitar marcas</button></div>` : null}
    <${Tabla} cols=${cols} filas=${t.items || []} clave=${(i) => i.id} />
    ${conCodigo ? html`<h4 class="esc-h">Botellas con código (${fmt.num(vinc.length)})</h4><${Tabla} cols=${colsBot} filas=${filasBot} clave=${(x) => x.id} />` : null}
    <div class="rejilla-res"><div class="kv"><span>Botellas enviadas</span><b>${fmt.cant(v.botellas)}</b></div>
      <div class="kv"><span>Valor a costo</span><b>${fmt.money(v.costo)}</b></div>
      <div class="kv"><span>Valor a precio de venta</span><b>${fmt.money(v.precio)}</b></div>
      ${t.estatus === 'Recibido' && v.botellasFaltantes > 0 ? html`<div class="kv"><span>Faltaron</span><b class="neg">${fmt.cant(v.botellasFaltantes)} · ${fmt.money(v.costoFaltante)}</b></div>` : null}</div>
    ${enTransito ? html`
      ${cuenta.faltan > 0 || cuenta.extraviadas > 0 ? html`<div class="aviso ambar">Con lo que capturaste${cuenta.faltan > 0 ? html`, <b>faltan ${fmt.cant(cuenta.faltan)} botellas</b>` : ''}${cuenta.extraviadas > 0 ? html`${cuenta.faltan > 0 ? ' y ' : ', '}<b>${fmt.num(cuenta.extraviadas)} con código quedarían extraviadas</b>` : ''}.</div>` : null}
      <${Campo} t="Nota (opcional)"><input value=${nota} onInput=${(e) => setNota(e.target.value)} placeholder="Ej. llegó una caja maltratada" /><//>
      <div class="barra-accion"><button class="btn" disabled=${trabajando} onClick=${recibir}>Recibir en ${nombreUbicacion(db, t.destino_id)}</button>
        <button class="btn sec" onClick=${onCerrar}>Cerrar</button><button class="btn peligro" disabled=${trabajando} onClick=${cancelar}>Cancelar traspaso</button></div>`
      : html`<div class="barra-accion"><button class="btn sec" onClick=${onCerrar}>Cerrar</button></div>`}
  <//>`;
}
