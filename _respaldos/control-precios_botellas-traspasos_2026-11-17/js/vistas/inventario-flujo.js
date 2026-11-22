// Inventario, fase 2: existencias, recibir mercancía contra pedidos y surtir pedidos a distribuidores con la pistola.
import { html, useState, useMemo, useRef, fmt, Tabla, Chips, Cab, Campo, NumInput, Filtro, intentar, toast, confirmar } from '../ui.js';
import { sb, insertar, actualizar, rpc } from '../datos.js';
import { hoyISO } from '../calc.js';
import { buscarCodigo, pitido, CampoEscaneo, LigarCodigo, norm, limpio } from './inventario.js';
import { imprimirEtiquetas } from './inventario-etiquetas.js';
import { planSalida, cargaSalida, etiquetadasEnAlmacen } from '../salida.js';
import { hayVariasUbicaciones, existenciaEn, ubicacionPrincipal, ubDeBotella } from '../ubicaciones.js';
import { CampoUbicacion, useUbicacion, ubParaGuardar, nombreUbicacion } from './ubicacion-ui.js';
import { BotonPegar } from './pegar.js';

// ---------------------------------------------------------------- Existencias
export function InvExistencias({ db, calc }) {
  const [buscar, setBuscar] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const todas = useMemo(() => db.productos.map((p) => {
    const e = calc.existencias.get(p.sku) || { existencia: 0, porSurtir: 0 };
    const min = p.stock_min, max = p.stock_max;
    const hay = (v) => v !== null && v !== undefined;
    const estado = e.existencia <= 0 ? 'SIN EXISTENCIA' : hay(min) && e.existencia < min ? 'BAJO MÍNIMO' : hay(max) && e.existencia > max ? 'SOBRE MÁXIMO' : 'OK';
    return { sku: p.sku, producto: p.producto, existencia: e.existencia, porSurtir: e.porSurtir, transito: calc.porUbicacion.transito.get(p.sku) || 0, min, max, estado };
  }), [db.productos, calc]);
  const varias = hayVariasUbicaciones(db.ubicaciones);
  const ubs = (db.ubicaciones || []).filter((u) => u.activa !== false);
  const cuenta = (s) => todas.filter((x) => x.estado === s).length;
  const q = norm(buscar);
  const filas = todas.filter((x) => (filtro === 'todos' || (filtro === 'con' ? x.existencia > 0 : x.estado === filtro)) && (!q || norm(x.sku + ' ' + x.producto).includes(q)));
  const color = { 'SIN EXISTENCIA': 'rojo', 'BAJO MÍNIMO': 'ambar', 'SOBRE MÁXIMO': 'azul', OK: 'verde' };
  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'existencia', t: varias ? 'Total empresa' : 'Existencia', f: 'cant' },
    ...(varias ? [...ubs.map((u) => ({ k: 'ub' + u.id, t: u.nombre, f: (v) => (v < 0 ? html`<b class="neg">${fmt.cant(v)}</b>` : fmt.cant(v)), v: (x) => existenciaEn(calc.porUbicacion, x.sku, u.id) })),
      { k: 'transito', t: 'En tránsito', f: 'cant' }] : []),
    { k: 'porSurtir', t: 'En camino', f: 'cant' },
    { k: 'min', t: 'Mínimo', f: 'cant' },
    { k: 'max', t: 'Máximo', f: 'cant' },
    { k: 'estado', t: 'Estado', f: (v) => html`<span class=${'badge ' + color[v]}>${v}</span>` },
  ];
  return html`<${Cab} titulo="Existencias" sub=${varias ? 'Botellas de la empresa y en cada ubicación.' : 'Botellas en almacén según compras recibidas, salidas y ajustes.'}
    ayuda="Existencia = compras recibidas − ventas ± ajustes de inventario. 'En camino' son pedidos al proveedor que aún no recibes. El mínimo y el máximo se capturan en el Catálogo. Con varias ubicaciones, 'Total empresa' suma todas más lo que viaja en un traspaso (En tránsito); el mínimo y máximo se comparan contra el total.">
  <//>
  <${Chips} items=${[{ v: fmt.cant(todas.reduce((s, x) => s + Math.max(x.existencia, 0), 0)), t: 'Botellas en total' },
    { v: fmt.num(cuenta('BAJO MÍNIMO')), t: 'Bajo mínimo', c: cuenta('BAJO MÍNIMO') ? 'ambar' : 'gris', onClick: () => setFiltro('BAJO MÍNIMO') },
    { v: fmt.num(cuenta('SIN EXISTENCIA')), t: 'Sin existencia', c: cuenta('SIN EXISTENCIA') ? 'rojo' : 'gris', onClick: () => setFiltro('SIN EXISTENCIA') },
    { v: fmt.num(cuenta('SOBRE MÁXIMO')), t: 'Sobre máximo', c: 'azul', onClick: () => setFiltro('SOBRE MÁXIMO') }]} />
  <div class="filtros-linea"><${Campo} t="Buscar"><input value=${buscar} onInput=${(e) => setBuscar(e.target.value)} placeholder="Nombre o SKU" /><//>
    <${Filtro} valor=${filtro} onCambio=${setFiltro} opciones=${[{ v: 'todos', t: 'Todos' }, { v: 'con', t: 'Con existencia' }, { v: 'BAJO MÍNIMO', t: 'Bajo mínimo' }, { v: 'SIN EXISTENCIA', t: 'Sin existencia' }]} /></div>
  <${Tabla} cols=${cols} filas=${filas} clave=${(x) => x.sku} vacio="Sin productos con ese filtro" />`;
}

// ---------------------------------------------------------------- Recibir mercancía (contra pedidos "Por surtir")
const SIN_FOLIO = '(sin folio)';
export function InvRecibir({ db, calc, recargar }) {
  const porSurtir = useMemo(() => db.compras.filter((c) => c.estatus === 'Por surtir'), [db.compras]);
  const folios = useMemo(() => [...new Set(porSurtir.map((c) => c.proveedor_factura || SIN_FOLIO))], [porSurtir]);
  const [folio, setFolio] = useState(folios[0] || '');
  const [esc, setEsc] = useState({});
  const escRef = useRef(esc); // siempre lo escaneado más reciente, aunque lleguen dos lecturas antes de redibujar
  const [ligar, setLigar] = useState(null);
  const [ultimo, setUltimo] = useState(null);
  const [aplicando, setAplicando] = useState(false);
  const [serializar, setSerializar] = useState(false);
  const [ub, setUb] = useUbicacion(db, 'recibir'); // dónde queda lo que se recibe (solo si hay varias ubicaciones)
  const ubDato = { ubicacion_id: ubParaGuardar(db, ub) };
  const set = (n) => { escRef.current = n; setEsc(n); };
  const actual = folios.includes(folio) ? folio : folios[0] || '';
  const filasFolio = useMemo(() => porSurtir.filter((c) => (c.proveedor_factura || SIN_FOLIO) === actual), [porSurtir, actual]);
  const pedido = useMemo(() => { const m = new Map(); for (const c of filasFolio) m.set(c.sku, (m.get(c.sku) || 0) + Number(c.cantidad)); return m; }, [filasFolio]);

  const leer = (c) => {
    const r = buscarCodigo(db, c);
    if (!r) { pitido(false); setLigar(c); return; }
    // Una botella con código único ya existe en el sistema: ya fue recibida antes. Y una misma no se cuenta dos veces.
    if (r.unidad) { pitido(false); toast(`Esa botella ya tiene código único (${r.unidad.serie}): ya se recibió antes. No se cuenta.`, 'error'); return; }
    const sku = r.p.sku, act = escRef.current, total = (act[sku] || 0) + r.unidades;
    pitido(pedido.has(sku) && total <= pedido.get(sku));
    set({ ...act, [sku]: total });
    setUltimo({ p: r.p, total, enPedido: pedido.has(sku), pedido: pedido.get(sku) });
  };
  const cambiaFolio = (f) => { setFolio(f); set({}); setUltimo(null); };

  const filas = useMemo(() => [...new Set([...pedido.keys(), ...Object.keys(esc)])].map((sku) => {
    const p = calc.productosMap.get(sku), ped = pedido.get(sku) || 0, e = esc[sku] || 0;
    return { sku, producto: p ? p.producto : sku, pedido: ped, escaneado: e, dif: e - ped, fuera: !pedido.has(sku) };
  }), [pedido, esc, calc]);
  const aRecibir = filas.reduce((s, f) => s + Math.min(f.escaneado, f.pedido), 0);
  const sobran = filas.filter((f) => f.escaneado > f.pedido);
  const fuera = filas.filter((f) => f.fuera && f.escaneado > 0);

  const aplicar = async () => {
    if (!aRecibir) return toast('Escanea al menos una botella del pedido.', 'error');
    const faltan = filas.filter((f) => f.pedido > f.escaneado).length;
    const msg = `Se recibirán ${fmt.cant(aRecibir)} botellas del folio ${actual}${hayVariasUbicaciones(db.ubicaciones) ? ` en ${nombreUbicacion(db, ub)}` : ''}.`
      + (faltan ? ` Lo que falta por escanear (${faltan} ${faltan === 1 ? 'producto' : 'productos'}) se queda como "Por surtir".` : ' El pedido queda completo.')
      + (sobran.length || fuera.length ? ` OJO: ${sobran.length + fuera.length} ${sobran.length + fuera.length === 1 ? 'producto trae' : 'productos traen'} botellas de más o fuera del pedido; ese excedente NO se suma (regístralo como compra aparte).` : '');
    if (!(await confirmar(msg, { titulo: 'Recibir mercancía', ok: 'Recibir' }))) return;
    setAplicando(true);
    const ok = await intentar(async () => {
      const completos = [];
      const restante = new Map(filas.map((f) => [f.sku, Math.min(f.escaneado, f.pedido)]));
      for (const c of [...filasFolio].sort((a, b) => a.id - b.id)) {
        const falta = restante.get(c.sku) || 0, cant = Number(c.cantidad), toma = Math.min(falta, cant);
        if (toma <= 0) continue;
        restante.set(c.sku, falta - toma);
        if (toma === cant) completos.push(c.id);
        else {
          // Recepción parcial de un renglón: lo recibido se queda y el resto sigue "Por surtir".
          await actualizar('cp_compras', { id: c.id }, { cantidad: toma, estatus: 'Recibido', ...ubDato });
          await insertar('cp_compras', [{ fecha: c.fecha, sku: c.sku, cantidad: cant - toma, precio_lista: c.precio_lista, proveedor_factura: c.proveedor_factura, estatus: 'Por surtir', carga_id: c.carga_id }]);
        }
      }
      for (let i = 0; i < completos.length; i += 200) {
        const { error } = await sb.from('cp_compras').update({ estatus: 'Recibido', ...ubDato }).in('id', completos.slice(i, i + 200));
        if (error) throw new Error(error.message);
      }
      return true;
    }, `Recibido: ${fmt.cant(aRecibir)} botellas`);
    if (ok && serializar) {
      // Un código único por botella recibida (se imprime después en Etiquetas). Si falla, la recepción ya quedó y se pueden generar allá.
      const lotes = filas.filter((f) => Math.min(f.escaneado, f.pedido) > 0).map((f) => ({ sku: f.sku, n: Math.round(Math.min(f.escaneado, f.pedido)) }));
      let creadas = 0;
      try {
        for (const l of lotes) { await rpc('cp_crear_unidades', { p_sku: l.sku, p_cantidad: l.n, p_folio: actual === SIN_FOLIO ? null : actual, p_lote: null, p_nota: null, p_ubicacion: ubDato.ubicacion_id }); creadas += l.n; }
        toast(`Se crearon ${fmt.cant(creadas)} códigos únicos. Imprime las etiquetas en Inventario → Etiquetas.`);
      } catch (e) { toast(`La recepción quedó, pero no se pudieron crear los códigos únicos (${creadas} creados): ${e.message}. Genéralos en Etiquetas.`, 'error'); }
    }
    setAplicando(false);
    if (ok) { set({}); setUltimo(null); await recargar(['compras', 'inventario']); if (serializar) location.hash = '#/inv-etiquetas'; }
  };

  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'pedido', t: 'Pedido', f: 'cant' },
    { k: 'escaneado', t: 'Escaneado', sort: false, f: (v, f) => html`<span class="inv-celda"><${NumInput} value=${v} onInput=${(n) => set({ ...escRef.current, [f.sku]: n === null ? 0 : n })} />
      ${v ? html`<button class="x-mini" title="Quitar" aria-label=${'Quitar ' + f.producto} onClick=${() => { const n = { ...escRef.current }; delete n[f.sku]; set(n); }}>×</button>` : null}</span>` },
    { k: 'dif', t: 'Diferencia', f: (v, f) => f.fuera ? html`<span class="neg">No está en este pedido</span>` : html`<b class=${v < 0 ? 'ambar-t' : v > 0 ? 'neg' : 'pos'}>${v > 0 ? '+' : ''}${fmt.cant(v)}${v === 0 ? ' ✓' : ''}</b>` },
  ];
  return html`<${Cab} titulo="Recibir mercancía" sub="Escanea lo que llega y compáralo contra el pedido al proveedor."
    ayuda="Aquí aparecen los pedidos en estado 'Por surtir' (los que generas en Decisiones del día). Escanea lo que llegó: lo recibido pasa a existencia y lo que falte sigue por surtir. Si llega de más, el excedente no se suma; regístralo como compra aparte.">
  <//>
  ${!folios.length ? html`<p class="nota">No hay pedidos por recibir. Cuando generes un pedido en Decisiones del día aparecerá aquí.</p>` : html`
    <div class="filtros-linea"><${Campo} t="Pedido a recibir"><select value=${actual} onChange=${(e) => cambiaFolio(e.target.value)}>
      ${folios.map((f) => html`<option value=${f} selected=${f === actual}>${f} · ${fmt.cant(porSurtir.filter((c) => (c.proveedor_factura || SIN_FOLIO) === f).reduce((s, c) => s + Number(c.cantidad), 0))} botellas</option>`)}</select><//>
      <${CampoUbicacion} db=${db} value=${ub} onChange=${setUb} t="Recibir en" ayuda="Donde queda la mercancía recibida." /></div>
    <${CampoEscaneo} onCodigo=${leer} />
    ${ultimo ? html`<div class=${'aviso ' + (ultimo.enPedido ? (ultimo.total > ultimo.pedido ? 'ambar' : 'verde') : 'rojo')}>
      <b>${ultimo.p.producto}</b> · ${ultimo.enPedido ? `${fmt.cant(ultimo.total)} de ${fmt.cant(ultimo.pedido)}${ultimo.total > ultimo.pedido ? ' (¡de más!)' : ''}` : 'este producto NO está en el pedido'}</div>` : null}
    <${Chips} items=${[{ v: fmt.cant([...pedido.values()].reduce((s, n) => s + n, 0)), t: 'Botellas pedidas' }, { v: fmt.cant(aRecibir), t: 'Se recibirán', c: 'verde' },
      { v: fmt.cant(filas.reduce((s, f) => s + Math.max(f.pedido - f.escaneado, 0), 0)), t: 'Faltan', c: 'ambar' }, { v: fmt.num(sobran.length + fuera.length), t: 'De más / fuera de pedido', c: sobran.length + fuera.length ? 'rojo' : 'gris' }]} />
    <${Tabla} cols=${cols} filas=${filas} clave=${(f) => f.sku} />
    <label class="check-linea"><input type="checkbox" checked=${serializar} onChange=${(e) => setSerializar(e.target.checked)} /> Crear ya un código único por cada botella recibida (opcional, útil para botellas caras; normalmente la etiqueta se crea al vender, en Surtir)</label>
    <div class="barra-accion"><button class="btn" disabled=${aplicando || !aRecibir} onClick=${aplicar}>Recibir ${aRecibir ? fmt.cant(aRecibir) + ' botellas' : ''}</button>
      ${Object.keys(esc).length ? html`<button class="btn sec" onClick=${() => { set({}); setUltimo(null); }}>Limpiar escaneos</button>` : null}</div>`}
  ${ligar ? html`<${LigarCodigo} db=${db} codigo=${ligar} onCerrar=${() => setLigar(null)} onListo=${async () => { setLigar(null); await recargar(['inventario']); }} />` : null}`;
}

// ---------------------------------------------------------------- Surtir pedido a un distribuidor (la salida se guarda como venta)
const precioBase = (calc, sku) => { const pv = calc.preciosVenta.filas.find((x) => x.sku === sku); const p = pv ? (pv.base ?? pv.precioVenta) : null; return p === null || p === undefined ? null : Math.round(p * 100) / 100; };
export function InvSurtir({ db, calc, recargar }) {
  const [cliente, setCliente] = useState('');
  const [sur, setSur] = useState({}); // sku -> botellas surtidas
  const surRef = useRef(sur);
  const [precios, setPrecios] = useState({}); // sku -> precio escrito a mano
  const [objetivo, setObjetivo] = useState({}); // sku -> botellas pedidas (de una cotización)
  const [cotId, setCotId] = useState('');
  const [ligar, setLigar] = useState(null);
  const [ultimo, setUltimo] = useState(null);
  const [aplicando, setAplicando] = useState(false);
  // Etiquetar al vender: cada botella que sale sin código único recibe uno nuevo (se recuerda en este equipo).
  const [etiquetar, setEtiquetarEstado] = useState(() => { try { return localStorage.getItem('cp_surtir_etiquetar') !== '0'; } catch { return true; } });
  const setEtiquetar = (v) => { setEtiquetarEstado(v); try { localStorage.setItem('cp_surtir_etiquetar', v ? '1' : '0'); } catch {} };
  const [pendientes, setPendientes] = useState([]); // etiquetas de la última salida que no se confirmaron como impresas
  const sinEtiquetaOk = useRef(new Set()); // productos para los que ya dijeron "no tiene etiqueta" en esta salida (no volver a preguntar)
  const set = (n) => { surRef.current = n; setSur(n); };
  // Botellas con código único escaneadas para esta salida: al registrar, cada una queda marcada como vendida a este cliente.
  const [series, setSeries] = useState([]); // [{ id, serie, sku }]
  const seriesRef = useRef(series);
  const setSer = (a) => { seriesRef.current = a; setSeries(a); };
  const [ub, setUb] = useUbicacion(db, 'surtir'); // de qué ubicación sale (solo si hay varias)
  const varias = hayVariasUbicaciones(db.ubicaciones);
  const principalId = (ubicacionPrincipal(db.ubicaciones) || {}).id ?? null;
  const existe = (sku) => (varias ? existenciaEn(calc.porUbicacion, sku, ub) : (calc.existencias.get(sku) || { existencia: 0 }).existencia);
  const precio = (sku) => (precios[sku] !== undefined ? precios[sku] : precioBase(calc, sku));
  const vaciar = () => { sinEtiquetaOk.current = new Set(); set({}); setSer([]); setObjetivo({}); setPrecios({}); setCotId(''); setUltimo(null); };

  const leer = (c) => {
    const r = buscarCodigo(db, c);
    if (!r) { pitido(false); setLigar(c); return; }
    if (r.unidad) {
      const u = r.unidad;
      if (u.estado !== 'en_almacen') {
        pitido(false);
        toast(`Esa botella (${u.serie}) figura como ${(u.estado || '').replace('_', ' ')}${u.estado === 'vendida' ? ` a ${u.cliente_folio || '—'} el ${fmt.fecha(u.fecha_venta)}` : ''}. No se puede surtir otra vez.`, 'error');
        return;
      }
      if (varias && ubDeBotella(u, principalId) !== ub) { pitido(false); toast(`Esa botella (${u.serie}) está en ${nombreUbicacion(db, ubDeBotella(u, principalId))}, no en ${nombreUbicacion(db, ub)}. Cambia "Sale de" o haz un traspaso.`, 'error'); return; }
      if (seriesRef.current.some((x) => x.serie === u.serie)) { pitido(false); toast('Esa botella ya está en esta salida. No se cuenta otra vez.', 'error'); return; }
      setSer([...seriesRef.current, { id: u.id, serie: u.serie, sku: u.sku }]);
    }
    const sku = r.p.sku, act = surRef.current, total = (act[sku] || 0) + r.unidades;
    // Código de fábrica (o de caja) de un producto que tiene botellas con etiqueta Socaire en almacén: quizá esta botella la tiene.
    const etiquetadas = r.unidad || sinEtiquetaOk.current.has(sku) ? 0 : etiquetadasEnAlmacen(db.unidades, sku, seriesRef.current, varias ? ub : null, principalId);
    pitido(!etiquetadas && total <= existe(sku));
    set({ ...act, [sku]: total });
    setUltimo({ p: r.p, unidades: r.unidades, total, existencia: existe(sku), etiquetadas, t: Date.now() });
  };
  // Quita la última lectura (cuando se leyó el código de fábrica de una botella que sí traía etiqueta).
  const quitarUltima = () => {
    if (!ultimo) return;
    const act = surRef.current, sku = ultimo.p.sku, n = Math.max((act[sku] || 0) - ultimo.unidades, 0);
    const nuevo = { ...act }; if (n > 0) nuevo[sku] = n; else delete nuevo[sku];
    set(nuevo);
    setUltimo(null);
    toast('Lectura quitada. Ahora escanea la etiqueta Socaire de esa botella.');
  };
  const cargarCot = (id) => {
    setCotId(id);
    const cot = (db.cotizaciones || []).find((c) => String(c.id) === String(id));
    if (!cot) { setObjetivo({}); return; }
    const o = {};
    for (const i of cot.items || []) if (i.sku && i.cantidad > 0) o[i.sku] = (o[i.sku] || 0) + Number(i.cantidad);
    setObjetivo(o);
    setCliente(`${cot.folio || ''}${cot.cliente ? ' · ' + cot.cliente : ''}`.trim());
  };

  const filas = useMemo(() => [...new Set([...Object.keys(objetivo), ...Object.keys(sur)])].map((sku) => {
    const p = calc.productosMap.get(sku), cant = sur[sku] || 0, pr = precio(sku);
    return { sku, producto: p ? p.producto : sku, pedido: objetivo[sku] || 0, cant, existencia: existe(sku), precio: pr, importe: pr !== null ? cant * pr : null };
  }), [objetivo, sur, precios, calc]);
  const total = filas.reduce((s, f) => s + (f.importe || 0), 0);
  const botellas = filas.reduce((s, f) => s + f.cant, 0);
  const excede = filas.filter((f) => f.cant > f.existencia);
  const sinPrecio = filas.filter((f) => f.cant > 0 && f.precio === null);

  const plan = useMemo(() => planSalida(filas, series, etiquetar), [filas, series, etiquetar]);
  const nombreDe = (sku) => { const p = calc.productosMap.get(sku); return p ? p.producto : sku; };

  // Todo en una sola operación de la base: ventas + botellas con código vendidas + códigos nuevos para las que no tenían.
  const registrar = async () => {
    if (!botellas) return toast('Escanea al menos una botella.', 'error');
    if (!limpio(cliente)) return toast('Escribe el cliente o folio del pedido.', 'error');
    if (sinPrecio.length) return toast(`Falta precio en: ${sinPrecio.map((f) => f.producto).join(', ')}`, 'error');
    if (plan.nuevas > 500) return toast('Son más de 500 etiquetas nuevas en una salida; divídela en partes.', 'error');
    const msg = `Se registrará la salida de ${fmt.cant(botellas)} botellas para ${limpio(cliente)} por ${fmt.money(total)}; descuenta la existencia.`
      + (plan.conCodigo ? ` ${plan.conCodigo} botellas con código quedarán como vendidas a este cliente.` : '')
      + (plan.nuevas ? ` Se crearán ${plan.nuevas} códigos nuevos y se abrirá la impresión de sus etiquetas para pegarlas antes de entregar.` : '')
      + (varias ? ` Sale de ${nombreUbicacion(db, ub)}.` : '')
      + (excede.length ? ` OJO: ${excede.length} productos salen por más de lo que hay en existencia (la existencia quedará negativa).` : '');
    if (!(await confirmar(msg, { titulo: 'Registrar salida', ok: 'Registrar salida' }))) return;
    setAplicando(true);
    const r = await intentar(() => rpc('cp_registrar_salida', { p: cargaSalida({ fecha: hoyISO(), cliente: limpio(cliente), etiquetar, renglones: plan.renglones, ubicacion_id: ubParaGuardar(db, ub) }) }),
      `Salida registrada: ${fmt.cant(botellas)} botellas`);
    setAplicando(false);
    if (!r) return;
    vaciar(); setCliente('');
    await recargar(['ventas', 'inventario']);
    // Etiquetas de esta salida que aún no están impresas (las nuevas y alguna con código que nunca se imprimió)
    const porImprimir = (r.unidades || []).filter((u) => !u.impresa);
    if (porImprimir.length) {
      setPendientes(porImprimir);
      if (await imprimirEtiquetas(porImprimir, nombreDe)) { setPendientes([]); await recargar(['inventario']); }
    }
  };

  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true },
    ...(Object.keys(objetivo).length ? [{ k: 'pedido', t: 'Pedido', f: 'cant' }] : []),
    { k: 'cant', t: 'Surtido', sort: false, f: (v, f) => html`<span class="inv-celda"><${NumInput} value=${v} onInput=${(n) => set({ ...surRef.current, [f.sku]: n === null ? 0 : n })} />
      <button class="x-mini" title="Quitar" aria-label=${'Quitar ' + f.producto} onClick=${() => { const n = { ...surRef.current }; delete n[f.sku]; set(n); setSer(seriesRef.current.filter((s) => s.sku !== f.sku)); }}>×</button></span>` },
    { k: 'existencia', t: 'Existencia', f: (v, f) => html`<span class=${f.cant > v ? 'neg' : ''}>${fmt.cant(v)}</span>` },
    { k: 'precio', t: 'Precio unit.', sort: false, f: (v, f) => html`<span class="inv-celda"><${NumInput} value=${v} onInput=${(n) => setPrecios({ ...precios, [f.sku]: n })} /></span>` },
    { k: 'importe', t: 'Importe', f: 'money' },
  ];
  return html`<${Cab} titulo="Surtir pedido" sub="Escanea lo que sale para un distribuidor; al registrar, se descuenta de la existencia."
    ayuda="Cada salida se guarda como una venta (la misma de la pantalla Ventas), con el precio de venta actual, que puedes cambiar renglón por renglón. Si el pedido viene de una cotización, cárgala para ver lo pedido contra lo surtido. La factura sigue haciéndose en Wansoft: pon su folio en el campo Cliente / folio.">
  <//>
  <div class="rejilla2 filtros-surtir">
    <${Campo} t="Cliente / folio del pedido"><input value=${cliente} onInput=${(e) => setCliente(e.target.value)} placeholder="Ej. Distribuidora Norte · F-1234" /><//>
    <${Campo} t="Cargar pedido de una cotización (opcional)"><select value=${cotId} onChange=${(e) => cargarCot(e.target.value)}>
      <option value="" selected=${!cotId}>— Sin cotización —</option>
      ${[...(db.cotizaciones || [])].reverse().map((c) => html`<option value=${c.id} selected=${String(c.id) === String(cotId)}>${c.folio || '#' + c.id} · ${c.cliente || 'sin cliente'}</option>`)}</select><//>
    <${CampoUbicacion} db=${db} value=${ub} onChange=${setUb} t="Sale de" ayuda="Se descuenta de esta ubicación." />
    <div class="campo"><span>O pega el pedido del cliente</span><${BotonPegar} db=${db} conPrecio titulo="Pegar el pedido del cliente" boton="Cargar como pedido"
      ayuda="Pega lo que te mandó el cliente. Quedará como 'Pedido' para comparar contra lo que surtes con la pistola; si trae precios, se usan."
      onListo=${(rows) => { setCotId(''); setObjetivo((o) => { const n = { ...o }; for (const r of rows) n[r.sku] = (n[r.sku] || 0) + r.cantidad; return n; });
        setPrecios((p) => { const n = { ...p }; for (const r of rows) if (r.precio !== null && r.precio !== undefined) n[r.sku] = r.precio; return n; }); toast(`Pedido cargado: ${rows.length} productos. Escanea lo que surtes.`); }} /></div>
  </div>
  <${CampoEscaneo} onCodigo=${leer} />
  ${ultimo ? html`<div class=${'aviso ' + (ultimo.total > ultimo.existencia ? 'ambar' : 'verde')}><b>${ultimo.p.producto}</b> · +${ultimo.unidades} → ${fmt.cant(ultimo.total)} surtidas${ultimo.total > ultimo.existencia ? ` · ¡solo hay ${fmt.cant(ultimo.existencia)} en existencia!` : ''}</div>` : null}
  ${ultimo && ultimo.etiquetadas ? html`<div class="aviso rojo" role="alert"><b>¿Esta botella tiene etiqueta Socaire?</b> Leíste el código de fábrica, y de ${ultimo.p.producto} hay ${fmt.num(ultimo.etiquetadas)} ${ultimo.etiquetadas === 1 ? 'botella etiquetada' : 'botellas etiquetadas'} en almacén. Si la que tienes en la mano trae etiqueta, quita esta lectura y escanea la etiqueta; si no, la app le creará una segunda y la original seguirá "en almacén".
    <div class="barra-accion"><button class="btn" onClick=${quitarUltima}>Sí tiene etiqueta: quitar esta lectura</button>
    <button class="btn sec" onClick=${() => { sinEtiquetaOk.current.add(ultimo.p.sku); setUltimo({ ...ultimo, etiquetadas: 0 }); }}>No tiene etiqueta, seguir</button></div></div>` : null}
  <${Chips} items=${[{ v: fmt.cant(botellas), t: 'Botellas a surtir' }, { v: fmt.money(total), t: 'Importe', c: 'verde' }, { v: `${fmt.num(plan.conCodigo)} de ${fmt.cant(botellas)}`, t: 'Botellas con código único', c: plan.conCodigo ? 'verde' : 'gris' },
    ...(etiquetar ? [{ v: fmt.num(plan.nuevas), t: 'Etiquetas nuevas al registrar', c: plan.nuevas ? 'ambar' : 'gris' }] : []), { v: fmt.num(excede.length), t: 'Exceden existencia', c: excede.length ? 'rojo' : 'gris' }]} />
  <label class="check-linea"><input type="checkbox" checked=${etiquetar} onChange=${(e) => setEtiquetar(e.target.checked)} /> Etiquetar al vender: crear un código único para cada botella que sale sin él e imprimir su etiqueta (el cliente la usa para identificar la botella)</label>
  ${pendientes.length ? html`<div class="aviso ambar">Quedaron ${pendientes.length} etiquetas de la última salida sin confirmar como impresas.
    <button class="enlace" onClick=${async () => { if (await imprimirEtiquetas(pendientes, nombreDe)) { setPendientes([]); await recargar(['inventario']); } }}>Imprimirlas otra vez</button>
    · <button class="enlace" onClick=${() => setPendientes([])}>Ocultar</button> (también están en Inventario → Etiquetas)</div>` : null}
  <${Tabla} cols=${cols} filas=${filas} clave=${(f) => f.sku} vacio="Aún no hay nada por surtir. Escanea el primer producto." />
  <div class="barra-accion"><button class="btn" disabled=${aplicando || !botellas} onClick=${registrar}>Registrar salida</button>
    ${filas.length ? html`<button class="btn sec" onClick=${async () => { if (await confirmar('¿Vaciar esta salida? No se ha registrado nada todavía.', { ok: 'Vaciar', peligro: true })) vaciar(); }}>Vaciar</button>` : null}</div>
  ${ligar ? html`<${LigarCodigo} db=${db} codigo=${ligar} onCerrar=${() => setLigar(null)} onListo=${async () => { setLigar(null); await recargar(['inventario']); }} />` : null}`;
}
