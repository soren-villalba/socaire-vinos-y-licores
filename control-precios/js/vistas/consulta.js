// Pantallas de consulta: Inicio, Tablero, Compras del día, Precios de venta.
import { porRevisar } from './guia.js';
import { html, useState, fmt, Badge, Tabla, Chips, Cab, Filtro, Info, signo, Icono } from '../ui.js';
import { hoyISO } from '../calc.js';
import { reportePdf } from '../reportes.js';

const tasa = (v) => fmt.pct(v, 1);

// ---------- Inicio ----------
// Arriba, el paso que abre el día (subir el PDF). Abajo, solo lo que está pendiente; lo que está en cero no se muestra.
export function Inicio({ db, calc, ir, hacer, sudo }) {
  const cd = calc.comprasDia.resumen, pv = calc.preciosVenta.resumen;
  const ultCarga = db.cargas.length ? db.cargas[db.cargas.length - 1] : null;
  const hoy = hoyISO();
  const cargadoHoy = ultCarga && ultCarga.fecha === hoy;
  const pend = [
    { v: cd.comprarYa + cd.revisar, t: 'Para comprar', d: 'Precio bajo contra su promedio', r: 'decisiones/comprar', c: 'verde' },
    { v: pv.negados, t: 'Precios que no cubren el costo', d: 'Tu precio de venta ya no alcanza con el costo de hoy', r: 'decisiones/precios', c: 'rojo' },
    { v: cd.reponer, t: 'Para reponer', d: 'Bajo su stock mínimo', r: 'decisiones/reponer', c: 'azul' },
    { v: calc.alertas.porSurtir, t: 'Por recibir', d: 'Renglones de pedidos Por surtir', r: 'compras', c: 'ambar' },
    { v: pv.ajustados, t: 'Precios con ajuste leve', d: 'Apenas por encima de tu precio', r: 'decisiones/precios', c: 'gris' },
    { v: sudo ? porRevisar(db) : 0, t: 'Productos nuevos por revisar', d: 'Los demás clientes no los ven hasta que los agregues a la guía', r: 'guia', c: 'gris' },
  ].filter((x) => x.v > 0);
  return html`<div>
    <${Cab} titulo="Hoy" sub=${`${fmt.fecha(hoy)} · Precios al ${calc.tablero.ultimaGlobal ? fmt.fecha(calc.tablero.ultimaGlobal) : '(sin datos)'}`} />
    ${calc.alertas.ieps !== 'OK' ? html`<div class="aviso rojo">${calc.alertas.ieps} <button type="button" class="enlace" onClick=${() => ir('catalogo')}>Ir al Catálogo →</button></div>` : null}

    <button class=${'inicio-subir' + (cargadoHoy ? ' hecho' : '')} onClick=${() => ir('captura')}>
      <${Icono} n="subir" t=${28} />
      <span><b>${cargadoHoy ? 'Precios de hoy cargados' : 'Subir el PDF del proveedor'}</b>
        <small>${ultCarga ? `Última carga: ${fmt.fecha(ultCarga.fecha)} · folio del proveedor ${ultCarga.folio || 'sin folio'} · ${ultCarga.n_precios} precios` : 'Aún no hay cargas'}</small></span>
      <${Icono} n="derecha" />
    </button>

    <h3 class="sec-t">Pendientes</h3>
    ${pend.length ? html`<div class="pendientes">
      ${pend.map((x) => html`<div class=${'pendiente ' + x.c} key=${x.t}>
        <b>${x.v}</b><span><button type="button" onClick=${() => ir(x.r)}>${x.t}</button><${Info}>${x.d}<//></span><${Icono} n="derecha" /></div>`)}
    </div>` : html`<div class="vacio">Nada pendiente: no hay compras sugeridas, precios que no cubran el costo ni pedidos por recibir.</div>`}

    <div class="atajos-inicio">
      <button class="btn sec" onClick=${() => hacer('vender')}><${Icono} n="ventas" t=${16} />Registrar venta</button>
      <button class="btn sec" onClick=${() => hacer('cotizar')}><${Icono} n="documento" t=${16} />Nueva cotización</button>
    </div>
    <div class="mini-stats">
      <span>${db.productos.length} productos</span><span>${fmt.num(db.historial.length)} precios en historial</span>
      <span>${fmt.num(db.compras.length)} compras</span><span>${fmt.num(db.ventas.length)} ventas</span>
    </div>
  </div>`;
}

// ---------- Tablero ----------
export function Tablero({ db, calc, cfg, ir }) {
  const [f, setF] = useState('todos');
  const r = calc.tablero.resumen;
  const filas = calc.tablero.filas.filter((x) => f === 'todos' || x.senal === f);
  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'senal', t: 'Señal', f: (v) => html`<${Badge} v=${v} />` },
    { k: 'costoHoyImp', t: 'Costo hoy (con imp.)', f: 'money' },
    { k: 'cambioVsAnterior', t: 'Cambio vs. anterior', f: tasa, color: (x) => signo(x.cambioVsAnterior) },
    { k: 'vsPromedio', t: 'vs. promedio', f: tasa, color: (x) => signo(x.vsPromedio) },
    { k: 'compraSiBajaDe', t: 'Compra si baja de', f: 'money' },
    { k: 'ultima', t: 'Última fecha', f: 'fecha', color: (x) => (x.atrasada ? 'rojo-txt' : '') },
    { k: 'precioHoy', t: 'Lista hoy', f: 'money' },
    { k: 'precioAnterior', t: 'Lista anterior', f: 'money' },
    { k: 'promedio', t: 'Promedio', f: 'money' },
    { k: 'minimo', t: 'Mínimo', f: 'money' },
    { k: 'maximo', t: 'Máximo', f: 'money' },
    { k: 'registros', t: 'Registros', f: 'num' },
    { k: 'categoria', t: 'Categoría' },
  ];
  const pdf = () => reportePdf({
    titulo: 'Tablero: ¿cómo amanecieron los precios?', horizontal: true, empresa: cfg.empresa,
    sub: `Último registro: ${fmt.fecha(calc.tablero.ultimaGlobal)} · Promedio de ${cfg.dias_promedio} días · COMPRAR ≥ ${fmt.pct(cfg.umbral_comprar)} bajo el promedio`,
    resumen: [['Para comprar', r.comprar], ['Normal', r.normal], ['Caros', r.caros], ['Pocos datos', r.pocos]],
    tablas: [{ head: ['SKU', 'Producto', 'Señal', 'Costo hoy', 'vs. anterior', 'vs. promedio', 'Compra si baja de', 'Última fecha', 'Registros'], der: [3, 4, 5, 6, 8],
      body: filas.map((x) => [x.sku, x.producto, x.senal, fmt.money(x.costoHoyImp), tasa(x.cambioVsAnterior), tasa(x.vsPromedio), fmt.money(x.compraSiBajaDe), fmt.fecha(x.ultima), fmt.num(x.registros)]) }],
    archivo: `Tablero_${hoyISO()}.pdf`,
  });
  return html`<div>
    <${Cab} titulo="Tablero" sub=${`Precios al ${fmt.fecha(calc.tablero.ultimaGlobal) || '(sin datos)'}`} ayuda="Cómo amanecieron los precios contra su promedio. Fecha en rojo = ese producto no tiene precio del último día.">
      <button class="btn sec" onClick=${() => ir('decisiones/todos')}>← Decisiones</button>
      <button class="btn sec" onClick=${pdf}>PDF</button>
    <//>
    <${Chips} items=${[
      { t: 'Para comprar', v: r.comprar, c: 'verde', onClick: () => setF('COMPRAR') },
      { t: 'Normal', v: r.normal, onClick: () => setF('NORMAL') },
      { t: 'Caros', v: r.caros, c: 'rojo', onClick: () => setF('CARO - ESPERAR') },
      { t: 'Pocos datos', v: r.pocos, c: 'gris', onClick: () => setF('POCOS DATOS') },
    ]} />
    <${Filtro} valor=${f} onCambio=${setF} opciones=${[{ v: 'todos', t: 'Todos' }, { v: 'COMPRAR', t: 'Comprar' }, { v: 'NORMAL', t: 'Normal' }, { v: 'CARO - ESPERAR', t: 'Caros' }, { v: 'POCOS DATOS', t: 'Pocos datos' }, { v: 'SIN DATOS', t: 'Sin datos' }]} />
    <${Tabla} cols=${cols} filas=${filas} clave=${(x) => x.sku} />
  </div>`;
}

// ---------- Compras del día ----------
export function ComprasDia({ calc, cfg, ir }) {
  const r = calc.comprasDia.resumen;
  const filas = calc.comprasDia.filas.map((x, i) => ({ ...x, n: i + 1 }));
  const cols = [
    { k: 'n', t: '#', f: 'num' },
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'prioridad', t: 'Prioridad', f: (v) => html`<${Badge} v=${v} />`, v: (x) => x.tier },
    { k: 'costoLista', t: 'Costo de lista hoy', f: 'money' },
    { k: 'vsPromedio', t: 'vs. promedio', f: tasa, color: (x) => signo(x.vsPromedio) },
    { k: 'precioVenta', t: 'Precio de venta calculado', f: 'money' },
    { k: 'base', t: 'Último precio de venta', f: 'money' },
    { k: 'estatusVenta', t: 'Estatus de venta', f: (v) => html`<${Badge} v=${v} />` },
    { k: 'conCamino', t: 'Existencia + en camino', f: 'cant' },
    { k: 'min', t: 'Stock mín.', f: 'cant' },
    { k: 'max', t: 'Stock máx.', f: 'cant' },
    { k: 'cantidad', t: 'Cantidad sugerida', f: 'cant', cls: 'fuerte' },
    { k: 'inversion', t: 'Inversión (con imp.)', f: 'money' },
  ];
  const pdf = () => reportePdf({
    titulo: 'Compras del día: qué comprar y cuánto', horizontal: true, empresa: cfg.empresa,
    sub: 'Prioridad: 1) precio bajo contra su tendencia y todavía vendible, 2) barato pero el precio de venta ya no cubre, 3) reposición bajo mínimo.',
    resumen: [['Comprar ya', r.comprarYa], ['Revisar precio de venta', r.revisar], ['Reponer', r.reponer], ['Inversión sugerida total', fmt.money(r.inversion)]],
    tablas: [{ head: ['#', 'SKU', 'Producto', 'Prioridad', 'Costo lista', 'vs. prom.', 'P. venta calc.', 'Últ. p. venta', 'Estatus', 'Exist.+camino', 'Mín', 'Máx', 'Cantidad', 'Inversión'], der: [4, 5, 6, 7, 9, 10, 11, 12, 13],
      body: filas.map((x) => [x.n, x.sku, x.producto, x.prioridad, fmt.money(x.costoLista), tasa(x.vsPromedio), fmt.money(x.precioVenta), fmt.money(x.base), x.estatusVenta, fmt.cant(x.conCamino), fmt.cant(x.min), fmt.cant(x.max), fmt.cant(x.cantidad), fmt.money(x.inversion)]),
      pie: ['', '', '', '', '', '', '', '', '', '', '', '', 'Total', fmt.money(r.inversion)] }],
    archivo: `Compras_del_dia_${hoyISO()}.pdf`,
  });
  return html`<div>
    <${Cab} titulo="Compras del día" ayuda="Qué comprar y cuánto. Orden de prioridad: 1) precio bajo contra su tendencia y todavía vendible, 2) barato pero el precio de venta ya no cubre, 3) reposición bajo mínimo. Cantidad sugerida: con precio bajo se completa hasta el stock máximo; para reponer, hasta el máximo (o solo hasta el mínimo si está caro). Lo que ya está pedido (Por surtir) cuenta como en camino.">
      <button class="btn sec" onClick=${() => ir('decisiones/comprar')}>← Decisiones</button>
      <button class="btn sec" onClick=${pdf}>PDF</button>
    <//>
    <${Chips} items=${[
      { t: 'Comprar ya', v: r.comprarYa, c: 'verde' }, { t: 'Revisar precio de venta', v: r.revisar, c: 'ambar' },
      { t: 'Reponer', v: r.reponer, c: 'azul' }, { t: 'Inversión sugerida (todo lo listado, con impuestos)', v: fmt.money(r.inversion) },
    ]} />
    <${Tabla} cols=${cols} filas=${filas} clave=${(x) => x.sku} pie=${{ cantidad: 'Total', inversion: r.inversion }}
      vacio="Nada que comprar hoy: ningún producto está barato contra su tendencia ni por debajo de su stock mínimo." />
  </div>`;
}

// ---------- Precios de venta ----------
export function PreciosVenta({ calc, cfg, ir }) {
  const [f, setF] = useState('todos');
  const r = calc.preciosVenta.resumen;
  const filas = calc.preciosVenta.filas.filter((x) => f === 'todos' || x.estatus === f);
  const ivaApl = cfg.sumar_iva ? cfg.iva_tasa : 0;
  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true },
    { k: 'estatus', t: 'Estatus', f: (v) => html`<${Badge} v=${v} />` },
    { k: 'costoLista', t: 'Costo de lista hoy', f: 'money' },
    { k: 'costoTotal', t: 'Costo total (con imp.)', f: 'money' },
    { k: 'precioVenta', t: 'Precio de venta', f: 'money', cls: 'fuerte' },
    { k: 'base', t: 'Último precio de venta (base)', f: 'money' },
    { k: 'origen', t: 'Origen de la base' },
    { k: 'difPesos', t: 'Diferencia $', f: 'money', color: (x) => signo(-x.difPesos) },
    { k: 'difPct', t: 'Diferencia %', f: tasa },
    { k: 'margenReal', t: 'Margen real al último precio', f: tasa, color: (x) => signo(x.margenReal) },
    { k: 'costoMax', t: 'Costo de lista máx.', f: 'money' },
    { k: 'bajaNecesaria', t: 'Baja de costo necesaria', f: tasa },
    { k: 'senal', t: 'Señal de compra', f: (v) => html`<${Badge} v=${v} />` },
  ];
  const reglas = `IVA: ${ivaApl ? 'sí (' + fmt.pct(ivaApl) + ')' : 'no'} · IEPS: ${cfg.sumar_ieps ? 'sí' : 'no'} · Margen: ${fmt.pct(cfg.margen)} · Tolerancia: ${fmt.pct(cfg.tolerancia)}`;
  const pdf = () => reportePdf({
    titulo: 'Precios de venta: ¿todavía soy competitivo?', horizontal: true, empresa: cfg.empresa, sub: reglas,
    resumen: [['Vender', r.vender], ['Ajustados', r.ajustados], ['No cubren costo', r.negados], ['Sin datos', r.sinDatos]],
    tablas: [{ head: ['SKU', 'Producto', 'Estatus', 'Costo lista', 'Costo total', 'Precio venta', 'Base', 'Origen', 'Dif. $', 'Dif. %', 'Margen real', 'Costo máx.'], der: [3, 4, 5, 6, 8, 9, 10, 11],
      body: filas.map((x) => [x.sku, x.producto, x.estatus, fmt.money(x.costoLista), fmt.money(x.costoTotal), fmt.money(x.precioVenta), fmt.money(x.base), x.origen || '', fmt.money(x.difPesos), tasa(x.difPct), tasa(x.margenReal), fmt.money(x.costoMax)]) }],
    archivo: `Precios_de_venta_${hoyISO()}.pdf`,
  });
  return html`<div>
    <${Cab} titulo="Precios de venta" sub=${reglas} ayuda="¿Todavía soy competitivo con el costo de hoy? Precio calculado = costo de lista × (1 + IEPS si aplica) × (1 + IVA si aplica) × (1 + margen). NO CUBRE COSTO = el calculado supera tu precio actual más la tolerancia; AJUSTE LEVE = lo supera pero dentro de la tolerancia. El precio actual es tu última venta (o el precio que fijaste después); si no hay, la referencia del Catálogo; si tampoco, el costo anterior + margen.">
      <button class="btn sec" onClick=${() => ir('decisiones/precios')}>← Decisiones</button>
      <button class="btn sec" onClick=${pdf}>PDF</button>
    <//>
    <${Chips} items=${[
      { t: 'Vender', v: r.vender, c: 'verde', onClick: () => setF('VENDER') }, { t: 'Ajustados', v: r.ajustados, c: 'ambar', onClick: () => setF('AJUSTADO') },
      { t: 'No cubren costo', v: r.negados, c: 'rojo', onClick: () => setF('NEGADO') }, { t: 'Sin datos', v: r.sinDatos, c: 'gris', onClick: () => setF('SIN DATOS') },
    ]} />
    <${Filtro} valor=${f} onCambio=${setF} opciones=${[{ v: 'todos', t: 'Todos' }, { v: 'VENDER', t: 'Vender' }, { v: 'AJUSTADO', t: 'Ajustados' }, { v: 'NEGADO', t: 'No cubren costo' }, { v: 'SIN DATOS', t: 'Sin datos' }]} />
    <${Tabla} cols=${cols} filas=${filas} clave=${(x) => x.sku} />
  </div>`;
}
