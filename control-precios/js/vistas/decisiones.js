// Decisiones del día: una sola pantalla con lo que pide acción hoy.
// Pestañas: Comprar · Revisar precio · Reponer · Todos. Las tablas completas siguen en Tablero, Compras del día y Precios de venta.
import { html, useState, useMemo, fmt, Badge, Tabla, Cab, Campo, Info, Pestanas, NumInput, Modal, intentar, signo, Icono, confirmar, Ayuda, Glosario } from '../ui.js';
import { hoyISO } from '../calc.js';
import { actualizar, insertar } from '../datos.js';
import { reportePdf } from '../reportes.js';

const tasa = (v) => fmt.pct(v, 1);
const alto = (e) => e.stopPropagation(); // que un clic en un control no abra el detalle

// Precio sugerido redondeado al peso hacia arriba (en la misma base que el precio calculado).
export const sugerido = (precioVenta) => (precioVenta === null || precioVenta === undefined ? null : Math.ceil(precioVenta - 0.005));

// Guarda el precio sugerido como precio de venta: en el Catálogo (referencia con IVA, fecha de hoy) y en la Lista de precios ligada.
export async function aplicarPrecios(filas, cfg) {
  const iva = Number(cfg.iva_tasa);
  const conIvaDe = (p) => Math.round((cfg.sumar_iva ? p : p * (1 + iva)) * 100) / 100;
  const hoy = hoyISO();
  await Promise.all(filas.map(async (x) => {
    const conIva = conIvaDe(sugerido(x.precioVenta));
    await actualizar('cp_productos', { sku: x.sku }, { precio_ref_con_iva: conIva, fecha_ref: hoy });
    await actualizar('cp_lista_precios', { sku: x.sku }, { precio_con_iva: conIva, precio_sin_iva: Math.round((conIva / (1 + iva)) * 100) / 100 });
  }));
}

export function Decisiones({ db, calc, cfg, recargar, ir, sub }) {
  const tab = ['comprar', 'precios', 'reponer', 'todos'].includes(sub) ? sub : 'comprar';
  const setTab = (t) => ir('decisiones/' + t);
  const [ficha, setFicha] = useState(null);
  const [aplicando, setAplicando] = useState(false);
  const [armando, setArmando] = useState(false); // ventana para registrar el pedido

  const cd = calc.comprasDia.filas;
  const comprar = cd.filter((x) => x.tier <= 2);
  const reponer = cd.filter((x) => x.tier >= 3);
  const precios = calc.preciosVenta.filas.filter((x) => x.estatus === 'NEGADO' || x.estatus === 'AJUSTADO')
    .sort((a, b) => (a.estatus === b.estatus ? (b.difPct || 0) - (a.difPct || 0) : a.estatus === 'NEGADO' ? -1 : 1));

  // Pedido: sku -> cantidad. Arranca con "Comprar ya" y "Reponer bajo mínimo" con su cantidad sugerida.
  const [pedido, setPedido] = useState(() => {
    const m = {};
    // Los productos con precio de venta NEGADO no arrancan marcados: antes hay que revisar su precio.
    const negados = new Set(calc.preciosVenta.filas.filter((p) => p.estatus === 'NEGADO').map((p) => p.sku));
    for (const x of cd) if ((x.tier === 1 || x.tier === 3) && x.cantidad > 0 && !negados.has(x.sku)) m[x.sku] = x.cantidad;
    return m;
  });
  const marcar = (x, si) => { const m = { ...pedido }; if (si) m[x.sku] = x.cantidad > 0 ? x.cantidad : 1; else delete m[x.sku]; setPedido(m); };
  const negadosSet = useMemo(() => new Set(calc.preciosVenta.filas.filter((p) => p.estatus === 'NEGADO').map((p) => p.sku)), [calc]);
  // Marca o desmarca todos los de la pestaña a la vez
  const marcarTodos = (filas, si) => {
    const m = { ...pedido };
    for (const x of filas) { if (si) m[x.sku] = m[x.sku] > 0 ? m[x.sku] : (x.cantidad > 0 ? x.cantidad : 1); else delete m[x.sku]; }
    setPedido(m);
  };
  const cantidad = (x, v) => setPedido({ ...pedido, [x.sku]: v });
  const lineasPedido = cd.filter((x) => pedido[x.sku] !== undefined && pedido[x.sku] > 0).map((x) => ({ ...x, pide: pedido[x.sku] }));
  const totPedido = lineasPedido.reduce((a, x) => ({ bot: a.bot + x.pide, imp: a.imp + x.pide * (x.costoLista || 0) }), { bot: 0, imp: 0 });

  const usarPrecio = async (filas) => {
    setAplicando(true);
    const ok = await intentar(() => aplicarPrecios(filas, cfg).then(() => true),
      filas.length === 1 ? `Precio actualizado: ${filas[0].producto}` : `${filas.length} precios actualizados`);
    setAplicando(false);
    if (ok) { setFicha(null); await recargar(['productos', 'lista']); }
  };

  const filasTab = tab === 'reponer' ? reponer : comprar;
  const nSel = filasTab.filter((x) => pedido[x.sku] !== undefined).length;
  const colsCompra = [
    { k: 'sel', t: 'Incluir', sort: false,
      th: html`<input type="checkbox" checked=${nSel > 0 && nSel === filasTab.length} ref=${(el) => { if (el) el.indeterminate = nSel > 0 && nSel < filasTab.length; }}
        onChange=${(e) => marcarTodos(filasTab, e.target.checked)} aria-label="Marcar o desmarcar todos" title="Marcar o desmarcar todos" />`,
      f: (v, x) => html`<input type="checkbox" checked=${pedido[x.sku] !== undefined} onClick=${alto} onChange=${(e) => marcar(x, e.target.checked)} aria-label="Incluir en el pedido" />` },
    { k: 'producto', t: 'Producto', principal: true, f: (v, x) => html`${v}${negadosSet.has(x.sku) ? html` <small class="nota">· tu precio de venta no cubre el costo: revísalo antes de pedir</small>` : null}` },
    { k: 'prioridad', t: 'Por qué', f: (v, x) => html`<${Badge} v=${x.prioridad} />`, v: (x) => x.tier },
    { k: 'costoLista', t: 'Costo hoy', f: 'money' },
    { k: 'vsPromedio', t: 'vs. promedio', f: tasa, color: (x) => signo(x.vsPromedio) },
    { k: 'conCamino', t: 'Tengo', f: 'cant' },
    { k: 'pide', t: 'Pedir (botellas)', sort: false, v: (x) => pedido[x.sku], f: (v, x) => html`<span class="cant-ped" onClick=${alto}>
      <${NumInput} value=${pedido[x.sku] ?? null} placeholder=${x.cantidad ?? ''} onInput=${(n) => (n === null ? marcar(x, false) : cantidad(x, n))} /></span>` },
  ];

  const colsPrecio = [
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'estatus', t: 'Tu precio de venta', f: (v) => html`<${Badge} v=${v} />` },
    { k: 'base', t: 'Precio actual', f: 'money' },
    { k: 'nuevo', t: 'Precio sugerido', v: (x) => sugerido(x.precioVenta), f: 'money', cls: 'fuerte' },
    { k: 'difPct', t: 'Debería subir', f: tasa },
    { k: 'accion', t: '', sort: false, f: (v, x) => html`<button class="btn mini sec" disabled=${aplicando} onClick=${(e) => { alto(e); usarPrecio([x]); }}>Usar ${fmt.money(sugerido(x.precioVenta))}</button>` },
  ];

  const [buscar, setBuscar] = useState('');
  const pvMap = useMemo(() => new Map(calc.preciosVenta.filas.map((x) => [x.sku, x])), [calc]);
  const todos = useMemo(() => calc.tablero.filas
    .filter((x) => !buscar || (x.sku + ' ' + x.producto).toLowerCase().includes(buscar.toLowerCase()))
    .map((x) => ({ ...x, precioVenta: (pvMap.get(x.sku) || {}).precioVenta ?? null, existencia: (calc.existencias.get(x.sku) || {}).existencia ?? 0 })), [calc, buscar]);
  const colsTodos = [
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'senal', t: 'Señal', f: (v) => html`<${Badge} v=${v} />` },
    { k: 'costoHoyImp', t: 'Costo hoy', f: 'money' },
    { k: 'vsPromedio', t: 'vs. promedio', f: tasa, color: (x) => signo(x.vsPromedio) },
    { k: 'precioVenta', t: 'Precio de venta', f: 'money' },
    { k: 'existencia', t: 'Existencia', f: 'cant' },
  ];

  const hacerPdf = (lineas, folio, fecha) => reportePdf({
    titulo: `Pedido ${folio}`, empresa: cfg.empresa, sub: `Fecha: ${fmt.fecha(fecha)}`,
    resumen: [['Productos', lineas.length], ['Botellas', fmt.cant(lineas.reduce((a, x) => a + x.pide, 0))], ['Importe estimado (precio de lista)', fmt.money(lineas.reduce((a, x) => a + x.pide * x.costoLista, 0))]],
    tablas: [{ head: ['#', 'SKU', 'Producto', 'Cantidad', 'Precio de lista', 'Importe'], der: [3, 4, 5],
      body: lineas.map((x, i) => [i + 1, x.sku, x.producto, fmt.cant(x.pide), fmt.money(x.costoLista), fmt.money(x.pide * x.costoLista)]),
      pie: ['', '', 'Total', fmt.cant(lineas.reduce((a, x) => a + x.pide, 0)), '', fmt.money(lineas.reduce((a, x) => a + x.pide * x.costoLista, 0))] }],
    archivo: `Pedido_${folio}.pdf`,
  });
  const textoPedido = (lineas, folio, fecha) => [`Pedido ${folio} · ${fmt.fecha(fecha)}`, ...lineas.map((x) => `${fmt.cant(x.pide)} × ${x.producto} (${x.sku})`),
    `Total: ${fmt.cant(lineas.reduce((a, x) => a + x.pide, 0))} botellas`].join('\n');

  // Registra el pedido como compras "Por surtir" (cuentan como en camino) y entrega el PDF o el texto para el proveedor.
  const registrarPedido = async ({ folio, fecha, salida }) => {
    const lineas = lineasPedido.filter((x) => x.costoLista !== null);
    const filas = lineas.map((x) => ({ fecha, sku: x.sku, cantidad: x.pide, precio_lista: x.costoLista, proveedor_factura: folio, estatus: 'Por surtir' }));
    // El texto se copia antes de guardar: el navegador solo deja copiar justo después del clic.
    if (salida === 'texto') await intentar(() => navigator.clipboard.writeText(textoPedido(lineas, folio, fecha)));
    const ok = await intentar(() => insertar('cp_compras', filas).then(() => true),
      `Pedido ${folio} registrado: ${filas.length} compra(s) Por surtir${salida === 'texto' ? '. Texto copiado: pégalo en WhatsApp o correo' : ''}`);
    if (!ok) return;
    if (salida === 'pdf') await intentar(() => hacerPdf(lineas, folio, fecha));
    setArmando(false);
    setPedido({});
    await recargar(['compras']);
  };

  const tabs = [
    { v: 'comprar', t: `Comprar (${comprar.length})` },
    { v: 'precios', t: `Revisar precio (${precios.length})` },
    { v: 'reponer', t: `Reponer (${reponer.length})` },
    { v: 'todos', t: 'Todos' },
  ];
  const ultima = calc.tablero.ultimaGlobal;

  return html`<div>
    <${Cab} titulo="Decisiones del día" sub=${`Precios al ${ultima ? fmt.fecha(ultima) : '(sin datos)'}`} ayuda="Toca un producto para ver su detalle." />
    <${Pestanas} etiqueta="Decisiones del día" items=${tabs.map((x) => ({ href: '#/decisiones/' + x.v, t: x.t, on: x.v === tab }))} />

    ${tab === 'comprar' || tab === 'reponer' ? html`
      <${Tabla} cols=${colsCompra} filas=${tab === 'comprar' ? comprar : reponer} clave=${(x) => x.sku} onFila=${(x) => setFicha(x.sku)}
        vacio=${tab === 'comprar' ? 'Nada barato hoy: ningún producto está por debajo de su tendencia.' : 'Nada que reponer: todo está arriba de su stock mínimo.'} />
      <div class="nota-fila"><${Ayuda} t="Qué significa">${tab === 'comprar' ? 'Comprar ya = precio bajo contra su promedio. Revisar precio de venta = está barato, pero tu precio de venta ya no cubre.' : 'Reponer = bajo el stock mínimo. "Precio caro" sugiere solo lo justo para llegar al mínimo.'}<//>
        <button type="button" class="enlace" onClick=${() => ir('compras-dia')}>Ver tabla completa</button></div>
      <div class="barra-pedido">
        <div><b>Tu pedido: ${lineasPedido.length} producto(s) marcados · ${fmt.cant(totPedido.bot)} botellas</b><small>Importe estimado ${fmt.money(totPedido.imp)}<${Info}>Es a precio de lista, sin impuestos. Suma lo marcado en Comprar y Reponer (${cd.filter((x) => (x.tier === 1 || x.tier === 3) && x.cantidad > 0).length} sugeridos); los que primero piden revisar su precio de venta arrancan sin marcar.<//></small></div>
        <div class="acciones">
          <button class="btn" disabled=${!lineasPedido.length} onClick=${() => setArmando(true)}><${Icono} n="documento" t=${16} />Generar pedido</button>
        </div>
      </div>
      <${Glosario} claves=${['pedir', 'tengo', 'camino', 'vsprom', 'importe', 'nocubre']} />
      <${Ayuda} t="Cómo funciona el pedido">El pedido se arma con lo marcado en Comprar y en Reponer. Al generarlo se registra en Compras como Por surtir; márcalo Recibido cuando llegue la mercancía.<//>
    ` : null}

    ${tab === 'precios' ? html`
      ${precios.some((x) => x.estatus === 'NEGADO') ? html`<div class="barra-accion">
        <button class="btn" disabled=${aplicando} onClick=${async () => {
          const neg = precios.filter((x) => x.estatus === 'NEGADO');
          if (await confirmar(`Se cambia el precio de ${neg.length} productos al sugerido, en el Catálogo y en la Lista de precios.`, { titulo: 'Usar precio sugerido', ok: `Cambiar ${neg.length} precios` })) usarPrecio(neg);
        }}>Usar precio sugerido en todos los que no cubren costo</button>
      </div>` : null}
      <${Tabla} cols=${colsPrecio} filas=${precios} clave=${(x) => x.sku} onFila=${(x) => setFicha(x.sku)}
        vacio="Todos tus precios cubren el costo de hoy." />
      <div class="nota-fila"><${Ayuda} t="Qué significa">NO CUBRE COSTO = el costo de hoy más tu margen ya supera tu precio actual. AJUSTE LEVE = lo supera poquito (dentro de la tolerancia). El sugerido se redondea al peso.<//>
        <button type="button" class="enlace" onClick=${() => ir('precios')}>Ver tabla completa</button></div>
    ` : null}

    ${tab === 'todos' ? html`
      <input class="buscar" value=${buscar} placeholder="Buscar producto o SKU" onInput=${(e) => setBuscar(e.target.value)} />
      <${Tabla} cols=${colsTodos} filas=${todos} clave=${(x) => x.sku} onFila=${(x) => setFicha(x.sku)} />
      <p class="nota"><button type="button" class="enlace" onClick=${() => ir('tablero')}>Ver tablero completo</button></p>
    ` : null}

    ${armando ? html`<${VentanaPedido} lineas=${lineasPedido} compras=${db.compras} onRegistrar=${registrarPedido} onCerrar=${() => setArmando(false)} />` : null}
    ${ficha ? html`<${Ficha} sku=${ficha} calc=${calc} cfg=${cfg} aplicando=${aplicando} onUsar=${(x) => usarPrecio([x])} onCerrar=${() => setFicha(null)} />` : null}
  </div>`;
}

// Detalle de un producto: todo lo que antes estaba en columnas.
export function Ficha({ sku, calc, cfg, aplicando, onUsar, onCerrar, children }) {
  const t = calc.tablero.filas.find((x) => x.sku === sku) || {};
  const v = calc.preciosVenta.filas.find((x) => x.sku === sku) || {};
  const c = calc.comprasDia.filas.find((x) => x.sku === sku);
  const e = calc.existencias.get(sku) || {};
  const p = calc.productosMap.get(sku) || {};
  const kv = (k, val) => html`<div class="kv"><span>${k}</span><b>${val === null || val === undefined || val === '' ? '—' : val}</b></div>`;
  const nuevo = sugerido(v.precioVenta);
  return html`<${Modal} titulo=${t.producto || p.producto || sku} onCerrar=${onCerrar} ancho="560px">
    ${children ? html`<div class="barra-accion ficha-acciones">${children}</div>` : null}
    <div class="ficha-badges"><span class="mono">${sku}</span><${Badge} v=${t.senal} /><${Badge} v=${v.estatus} />${c ? html`<${Badge} v=${c.prioridad} />` : null}</div>
    ${(v.estatus === 'NEGADO' || v.estatus === 'AJUSTADO') && nuevo ? html`<div class="aviso ambar">
      Tu precio actual (${fmt.money(v.base)}) ya no cubre el costo de hoy más tu ganancia. Se sugiere subirlo a ${fmt.money(nuevo)}.
      <div class="barra-accion" style="margin:8px 0 0"><button class="btn" disabled=${aplicando} onClick=${() => onUsar(v)}>Usar ${fmt.money(nuevo)}</button></div>
    </div>` : null}
    <div class="barra-accion ficha-acciones"><button type="button" class="enlace" onClick=${() => { try { localStorage.setItem('cp_grafica_sku', sku); } catch {} onCerrar(); location.hash = '#/grafica'; }}>Ver historial de precios por fecha</button></div>
    <div class="rejilla-ficha">
      <div><h3>Costo</h3>
        ${kv('Lista del proveedor hoy', fmt.money(t.precioHoy))}${kv('Lista anterior', fmt.money(t.precioAnterior))}${kv('Promedio', fmt.money(t.promedio))}
        ${kv('vs. promedio', tasa(t.vsPromedio))}${kv('Mínimo / máximo', t.minimo ? `${fmt.money(t.minimo)} / ${fmt.money(t.maximo)}` : null)}
        ${kv('Compra si baja de', fmt.money(t.compraSiBajaDe))}${kv('Costo con IVA e impuestos incluidos', fmt.money(v.costoTotal))}
        ${kv('Fecha del último precio del proveedor', fmt.fecha(t.ultima))}${kv('Precios registrados del proveedor', fmt.num(t.registros))}</div>
      <div><h3>Venta</h3>
        ${kv('Precio calculado (mínimo para ganar tu margen)', fmt.money(v.precioVenta))}${kv('Precio al que vendes ahora', fmt.money(v.base))}${kv('Origen', v.origen)}
        ${kv('Margen real al precio actual', tasa(v.margenReal))}${kv('Costo de lista máximo', fmt.money(v.costoMax))}
        <h3 style="margin-top:16px">Inventario</h3>
        ${kv('Existencia (botellas en bodega)', fmt.cant(e.existencia ?? 0))}${kv('En camino (pedido, sin recibir)', fmt.cant(e.porSurtir ?? 0))}
        ${kv('Stock mín. / máx. (botellas)', p.stock_min !== null && p.stock_min !== undefined ? `${fmt.cant(p.stock_min)} / ${fmt.cant(p.stock_max)}` : null)}
        ${c ? kv('Cantidad sugerida (botellas)', fmt.cant(c.cantidad)) : null}</div>
    </div>
  <//>`;
}

// Confirmación del pedido: folio, fecha y cómo mandarlo al proveedor.
function VentanaPedido({ lineas, compras, onRegistrar, onCerrar }) {
  const hoy = hoyISO();
  const folioLibre = useMemo(() => {
    const usados = new Set(compras.map((c) => c.proveedor_factura));
    const base = 'PED-' + hoy.replace(/-/g, '');
    let f = base, n = 2;
    while (usados.has(f)) f = `${base}-${n++}`;
    return f;
  }, []);
  const [folio, setFolio] = useState(folioLibre);
  const [fecha, setFecha] = useState(hoy);
  const [enviando, setEnviando] = useState(false);
  const sinPrecio = lineas.filter((x) => x.costoLista === null);
  const validas = lineas.filter((x) => x.costoLista !== null);
  const bot = validas.reduce((a, x) => a + x.pide, 0), imp = validas.reduce((a, x) => a + x.pide * x.costoLista, 0);
  const ir = async (salida) => { setEnviando(true); await onRegistrar({ folio: folio.trim(), fecha, salida }); setEnviando(false); };
  const listo = folio.trim() && fecha && validas.length && !enviando;
  return html`<${Modal} titulo="Generar pedido" ayuda=${html`Se registra en Compras como <b>Por surtir</b> con este folio. Cuenta como "en camino" y deja de sugerirse. Cuando llegue, márcalo Recibido en Compras (botón "Recibir todo ${folio.trim() || 'el folio'}").`} onCerrar=${onCerrar}>
    <div class="form">
      <div class="rejilla2">
        <${Campo} t="Folio del pedido"><input value=${folio} onInput=${(e) => setFolio(e.target.value)} /><//>
        <${Campo} t="Fecha"><input type="date" value=${fecha} onInput=${(e) => setFecha(e.target.value)} /><//>
      </div>
      <dl class="resumen">
        <dt>Productos</dt><dd>${validas.length}</dd>
        <dt>Botellas</dt><dd>${fmt.cant(bot)}</dd>
        <dt>Importe estimado (lista)</dt><dd>${fmt.money(imp)}</dd>
      </dl>
      ${sinPrecio.length ? html`<div class="aviso ambar">Sin precio de lista hoy, no se incluyen: ${sinPrecio.map((x) => x.producto).join(', ')}.</div>` : null}
      <div class="barra-accion">
        <button class="btn" disabled=${!listo} onClick=${() => ir('pdf')}>${enviando ? 'Registrando…' : 'Registrar y descargar PDF'}</button>
        <button class="btn sec" disabled=${!listo} onClick=${() => ir('texto')}>Registrar y copiar texto</button>
      </div>
    </div>
  <//>`;
}
