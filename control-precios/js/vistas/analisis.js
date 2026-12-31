// Análisis: Resultados (utilidad y margen), Por producto y Gráfica de precio.
import { html, useState, useEffect, useRef, useTema, fmt, Badge, Tabla, Chips, Cab, Campo, NumInput, SelProducto, signo, Glosario } from '../ui.js';
import { calcGrafica, hoyISO } from '../calc.js';
import { chartjs } from '../datos.js';
import { reportePdf } from '../reportes.js';

const tasa = (v) => fmt.pct(v, 1);

function Periodo({ periodo, setPeriodo, conGastos }) {
  const set = (k) => (v) => setPeriodo({ ...periodo, [k]: v });
  const mes = (n) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n);
    const ini = new Date(d.getFullYear(), d.getMonth(), 1), fin = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    setPeriodo({ ...periodo, desde: iso(ini), hasta: iso(fin) });
  };
  return html`<div class="tarjeta periodo">
    <${Campo} t="Desde"><input type="date" value=${periodo.desde} onInput=${(e) => set('desde')(e.target.value)} /><//>
    <${Campo} t="Hasta"><input type="date" value=${periodo.hasta} onInput=${(e) => set('hasta')(e.target.value)} /><//>
    ${conGastos ? html`<${Campo} t="Gastos operativos del periodo ($)" ayuda="Escribe aquí lo que gastaste en el periodo (renta, nómina, fletes, comisiones). Se resta de la utilidad bruta para dar la utilidad operativa. Se recuerda solo en este equipo."><${NumInput} value=${periodo.gastos} onInput=${set('gastos')} /><//>` : null}
    <p class="nota periodo-nota">Se cuentan las ventas con fecha de venta entre <b>${fmt.fecha(periodo.desde)}</b> y <b>${fmt.fecha(periodo.hasta)}</b>, sin importar la fecha de los precios del proveedor.</p>
    <div class="atajos"><button class="btn mini sec" onClick=${() => mes(0)}>Este mes</button><button class="btn mini sec" onClick=${() => mes(-1)}>Mes pasado</button>
      <button class="btn mini sec" onClick=${() => setPeriodo({ ...periodo, desde: hoyISO().slice(0, 4) + '-01-01', hasta: hoyISO() })}>Este año</button></div>
  </div>`;
}

// Colores de las series: nombres de variables CSS ('--marca'), así siguen al tema claro u oscuro.
function Grafico({ tipo, datos, opciones, alto = 260 }) {
  const ref = useRef(null);
  const tema = useTema();
  useEffect(() => {
    let ch, vivo = true;
    chartjs().then((Chart) => {
      if (!vivo || !ref.current) return;
      const css = getComputedStyle(document.documentElement);
      Chart.defaults.color = css.getPropertyValue('--txt2').trim() || '#666';
      Chart.defaults.borderColor = css.getPropertyValue('--linea').trim() || '#ddd';
      Chart.defaults.font.family = 'inherit';
      const col = (v) => (typeof v === 'string' && v.startsWith('--') ? css.getPropertyValue(v).trim() : v);
      const data = { ...datos, datasets: datos.datasets.map((d) => ({ ...d, borderColor: col(d.borderColor), backgroundColor: col(d.backgroundColor) })) };
      ch = new Chart(ref.current, { type: tipo, data, options: { responsive: true, maintainAspectRatio: false, ...opciones } });
    });
    return () => { vivo = false; if (ch) ch.destroy(); };
  }, [JSON.stringify(datos), tema]);
  return html`<div class="grafico" style=${`height:${alto}px`}><canvas ref=${ref}></canvas></div>`;
}
const moneyTick = (v) => '$' + Number(v).toLocaleString('es-MX', { maximumFractionDigits: 0 });

// ---------- Resultados ----------
export function Resultados({ calc, cfg, periodo, setPeriodo }) {
  const r = calc.resultados;
  if (!r) return null;
  const linea = (t, v, cls) => html`<div class=${'kv ' + (cls || '')}><span>${t}</span><b>${v}</b></div>`;
  const pdf = () => reportePdf({
    titulo: 'Resultados: ganancia y margen', empresa: cfg.empresa, sub: `Periodo: ${fmt.fecha(periodo.desde)} al ${fmt.fecha(periodo.hasta)}`,
    resumen: [
      ['Ingresos por ventas', fmt.money(r.ingresos)], ['Costo de ventas (PEPS)', fmt.money(r.costo)], ['Utilidad bruta', fmt.money(r.utilBruta)],
      ['Margen s/costo', `${tasa(r.margenCosto)} ${r.cumpleObjetivo === null ? '' : r.cumpleObjetivo ? '(cumple el objetivo)' : '(por debajo del objetivo)'}`],
      ['Margen bruto s/venta', tasa(r.margenVenta)], ['Gastos operativos', fmt.money(r.gastos)], ['Utilidad operativa', fmt.money(r.utilOper)],
      ['Margen operativo s/venta', tasa(r.margenOper)], ['Punto de equilibrio', fmt.money(r.puntoEq)], ['Cobertura', r.cobertura ? fmt.num(r.cobertura, 2) + 'x' : ''],
      ['Valor del inventario (PEPS)', fmt.money(r.valorInv)], ['Botellas en existencia', fmt.cant(r.existenciaTotal)], ['Compras del periodo (a costo)', fmt.money(r.comprasPeriodo)],
      ['Rotación', r.rotacion ? fmt.num(r.rotacion, 2) + ' veces' : ''], ['Días de inventario', fmt.num(r.diasInv, 0)],
      ['Botellas vendidas', fmt.cant(r.botellas)], ['Precio promedio por botella', fmt.money(r.precioPromedio)], ['Utilidad por botella', fmt.money(r.utilPorBotella)],
      ['Productos bajo el margen objetivo', r.bajoObjetivo], ['Ventas sin costo (falta compra)', r.ventasSinCosto],
    ],
    tablas: [
      { titulo: 'Por mes (12 meses)', head: ['Mes', 'Ingresos', 'Costo', 'Utilidad', 'Margen s/costo', 'Margen s/venta'], der: [1, 2, 3, 4, 5],
        body: r.meses.map((m) => [m.mes, fmt.money(m.ingresos), fmt.money(m.costo), fmt.money(m.utilidad), tasa(m.margenCosto), tasa(m.margenVenta)]),
        pie: ['Total', fmt.money(r.totMeses.ingresos), fmt.money(r.totMeses.costo), fmt.money(r.totMeses.utilidad), tasa(r.totMeses.margenCosto), tasa(r.totMeses.margenVenta)] },
      { titulo: 'Por categoría', head: ['Categoría', 'Ingresos', 'Costo', 'Utilidad', 'Margen s/costo', 'Margen s/venta', '% utilidad'], der: [1, 2, 3, 4, 5, 6],
        body: r.cats.filter((c) => c.ingresos || c.costo).map((c) => [c.categoria, fmt.money(c.ingresos), fmt.money(c.costo), fmt.money(c.utilidad), tasa(c.margenCosto), tasa(c.margenVenta), tasa(c.pctUtilidad)]),
        pie: ['Total', fmt.money(r.totCat.ingresos), fmt.money(r.totCat.costo), fmt.money(r.totCat.utilidad), tasa(r.totCat.margenCosto), tasa(r.totCat.margenVenta), ''] },
      { titulo: '10 productos que más utilidad dejaron', head: ['Producto', 'SKU', 'Botellas', 'Ingresos', 'Utilidad', 'Margen s/costo', 'vs. objetivo'], der: [2, 3, 4, 5, 6],
        body: r.top.map((x) => [x.producto, x.sku, fmt.cant(x.botellas), fmt.money(x.ingresos), fmt.money(x.utilidad), tasa(x.margenCosto), tasa(x.vsObjetivo)]) },
      { titulo: '5 productos con menor margen', head: ['Producto', 'SKU', 'Botellas', 'Ingresos', 'Utilidad', 'Margen s/costo', 'vs. objetivo'], der: [2, 3, 4, 5, 6],
        body: r.peores.map((x) => [x.producto, x.sku, fmt.cant(x.botellas), fmt.money(x.ingresos), fmt.money(x.utilidad), tasa(x.margenCosto), tasa(x.vsObjetivo)]) },
    ],
    archivo: `Resultados_${periodo.desde}_${periodo.hasta}.pdf`,
  });
  const colsTop = [
    { k: 'producto', t: 'Producto', principal: true }, { k: 'sku', t: 'SKU', cls: 'mono' }, { k: 'botellas', t: 'Botellas', f: 'cant' },
    { k: 'ingresos', t: 'Ingresos', f: 'money' }, { k: 'utilidad', t: 'Utilidad', f: 'money' }, { k: 'margenCosto', t: 'Margen s/costo', f: tasa },
    { k: 'vsObjetivo', t: 'vs. objetivo', f: tasa, color: (x) => signo(x.vsObjetivo) },
  ];
  return html`<div>
    <${Cab} titulo="Resultados" sub="Ganancia, margen y análisis financiero básico."><button class="btn sec" onClick=${pdf}>PDF</button><//>
    <${Periodo} periodo=${periodo} setPeriodo=${setPeriodo} conGastos=${true} />
    ${r.ingresos ? null : html`<div class="aviso ambar">No hay ventas registradas entre ${fmt.fecha(periodo.desde)} y ${fmt.fecha(periodo.hasta)}. Los ceros de abajo significan "sin ventas", no un error. Prueba con otro periodo.</div>`}
    <div class="rejilla-res">
      <div class="tarjeta"><h3>Resumen del periodo</h3>
        ${linea('Ingresos por ventas', fmt.money(r.ingresos))}${linea('Costo de ventas (lo que te costó lo vendido)', fmt.money(r.costo))}
        ${linea('Utilidad bruta (ventas − costo, antes de gastos)', fmt.money(r.utilBruta), 'fuerte')}
        ${linea('Margen s/costo (tu margen objetivo)', html`${tasa(r.margenCosto)} ${r.cumpleObjetivo === null ? '' : html`<${Badge} v=${r.cumpleObjetivo ? 'OK' : 'BAJO OBJETIVO'} />`}`)}
        ${linea('Margen bruto s/venta', tasa(r.margenVenta))}${linea('Gastos operativos', fmt.money(r.gastos))}
        ${linea('Utilidad operativa (ganancia real, ya con gastos)', fmt.money(r.utilOper), 'fuerte ' + (r.utilOper < 0 ? 'rojo-txt' : ''))}${linea('Margen operativo s/venta', tasa(r.margenOper))}
        ${linea('Punto de equilibrio (lo que debes vender para cubrir tus gastos)', fmt.money(r.puntoEq))}${linea('Ventas / punto de equilibrio', r.cobertura ? fmt.num(r.cobertura, 2) + 'x' : '')}
      </div>
      <div class="tarjeta"><h3>Inventario y capital de trabajo</h3>
        ${linea('Valor del inventario actual (PEPS)', fmt.money(r.valorInv))}${linea('Botellas en existencia', fmt.cant(r.existenciaTotal))}
        ${linea('Compras del periodo (a costo)', fmt.money(r.comprasPeriodo))}${linea('Rotación (veces en el periodo)', r.rotacion ? fmt.num(r.rotacion, 2) : '')}
        ${linea('Días de inventario', fmt.num(r.diasInv, 0))}
        <h3>Volumen, precio y control</h3>
        ${linea('Botellas vendidas', fmt.cant(r.botellas))}${linea('Precio promedio por botella', fmt.money(r.precioPromedio))}
        ${linea('Utilidad por botella', fmt.money(r.utilPorBotella))}
        ${linea('Productos bajo el margen objetivo', r.bajoObjetivo, r.bajoObjetivo ? 'rojo-txt' : '')}
        ${linea('Ventas sin costo (falta registrar compra)', r.ventasSinCosto, r.ventasSinCosto ? 'rojo-txt' : '')}
      </div>
    </div>
    <${Glosario} claves=${['peps', 'margenc', 'margenv']} />
    <h3 class="sec-t">Mes por mes (los 12 meses que terminan en el mes de "Hasta")</h3>
    <${Grafico} tipo="bar" datos=${{ labels: r.meses.map((m) => m.mes), datasets: [
      { label: 'Ingresos', data: r.meses.map((m) => m.ingresos), backgroundColor: '--marca' },
      { label: 'Costo de ventas', data: r.meses.map((m) => m.costo), backgroundColor: '--logo-gris' },
      { label: 'Utilidad', data: r.meses.map((m) => m.utilidad), backgroundColor: '--verde' }] }}
      opciones=${{ scales: { y: { ticks: { callback: moneyTick } } }, plugins: { legend: { position: 'bottom' } } }} />
    <${Tabla} filas=${r.meses} clave=${(m) => m.mes} pie=${{ mes: 'Total 12 meses', ...r.totMeses }} cols=${[
      { k: 'mes', t: 'Mes', principal: true, sort: false }, { k: 'ingresos', t: 'Ingresos', f: 'money' }, { k: 'costo', t: 'Costo de ventas', f: 'money' },
      { k: 'utilidad', t: 'Utilidad', f: 'money' }, { k: 'margenCosto', t: 'Margen s/costo', f: 'pct' }, { k: 'margenVenta', t: 'Margen s/venta', f: 'pct' }]} />
    <h3 class="sec-t">Por categoría (periodo)</h3>
    <${Tabla} filas=${r.cats} clave=${(c) => c.categoria} pie=${{ categoria: 'Total', ...r.totCat }} cols=${[
      { k: 'categoria', t: 'Categoría', principal: true }, { k: 'ingresos', t: 'Ingresos', f: 'money' }, { k: 'costo', t: 'Costo de ventas', f: 'money' },
      { k: 'utilidad', t: 'Utilidad', f: 'money' }, { k: 'margenCosto', t: 'Margen s/costo', f: 'pct' }, { k: 'margenVenta', t: 'Margen s/venta', f: 'pct' },
      { k: 'pctUtilidad', t: '% de la utilidad', f: 'pct' }]} />
    ${r.sinCategoria ? html`<p class="nota">El total difiere del resumen: hay productos con una categoría que no está en la lista de categorías.</p>` : null}
    <h3 class="sec-t">10 productos que más utilidad dejaron</h3>
    <${Tabla} filas=${r.top} cols=${colsTop} clave=${(x) => x.sku} vacio="Sin ventas en el periodo." />
    <h3 class="sec-t">5 productos con menor margen s/costo</h3>
    <${Tabla} filas=${r.peores} cols=${colsTop} clave=${(x) => x.sku} vacio="Sin ventas en el periodo." />
  </div>`;
}

// ---------- Por producto ----------
export function PorProducto({ calc, cfg, periodo, setPeriodo }) {
  const filas = calc.porProducto || [];
  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' }, { k: 'producto', t: 'Producto', principal: true }, { k: 'categoria', t: 'Categoría' },
    { k: 'botellas', t: 'Botellas vendidas', f: 'cant' }, { k: 'ingresos', t: 'Ingresos', f: 'money' }, { k: 'costo', t: 'Costo de ventas', f: 'money' },
    { k: 'utilidad', t: 'Utilidad', f: 'money', color: (x) => signo(x.utilidad) }, { k: 'margenCosto', t: 'Margen s/costo', f: tasa },
    { k: 'margenVenta', t: 'Margen s/venta', f: tasa }, { k: 'vsObjetivo', t: 'vs. objetivo', f: tasa, color: (x) => signo(x.vsObjetivo) },
    { k: 'pctUtilidad', t: '% de la utilidad', f: tasa }, { k: 'existencia', t: 'Existencia', f: 'cant' },
    { k: 'costoUnitInv', t: 'Costo unit. inventario', f: 'money' }, { k: 'valorInv', t: 'Valor inventario', f: 'money' },
    { k: 'diasInv', t: 'Días de inventario', f: (v) => fmt.num(v, 0) }, { k: 'ultimaVenta', t: 'Última venta', f: 'fecha' },
    { k: 'ultimoPrecio', t: 'Último precio', f: 'money' }, { k: 'estatusMargen', t: 'Margen vs. objetivo', f: (v) => html`<${Badge} v=${v} />` },
  ];
  const sum = (k) => filas.reduce((s, f) => s + (f[k] || 0), 0);
  const pie = { sku: 'Total', botellas: sum('botellas'), ingresos: sum('ingresos'), costo: sum('costo'), utilidad: sum('utilidad'), existencia: sum('existencia'), valorInv: sum('valorInv') };
  const pdf = () => reportePdf({
    titulo: 'Resultados por producto', horizontal: true, empresa: cfg.empresa,
    sub: `Periodo: ${fmt.fecha(periodo.desde)} al ${fmt.fecha(periodo.hasta)}. Existencia y valor del inventario (PEPS) al día de hoy.`,
    tablas: [{ head: ['SKU', 'Producto', 'Categoría', 'Botellas', 'Ingresos', 'Costo', 'Utilidad', 'Margen s/costo', 'vs. obj.', 'Existencia', 'Valor inv.', 'Días inv.', 'Estatus'], der: [3, 4, 5, 6, 7, 8, 9, 10, 11],
      body: filas.map((x) => [x.sku, x.producto, x.categoria, fmt.cant(x.botellas), fmt.money(x.ingresos), fmt.money(x.costo), fmt.money(x.utilidad), tasa(x.margenCosto), tasa(x.vsObjetivo), fmt.cant(x.existencia), fmt.money(x.valorInv), fmt.num(x.diasInv, 0), x.estatusMargen || '']),
      pie: ['Total', '', '', fmt.cant(pie.botellas), fmt.money(pie.ingresos), fmt.money(pie.costo), fmt.money(pie.utilidad), '', '', fmt.cant(pie.existencia), fmt.money(pie.valorInv), '', ''] }],
    archivo: `Por_producto_${periodo.desde}_${periodo.hasta}.pdf`,
  });
  return html`<div>
    <${Cab} titulo="Por producto" sub="Detalle de cada producto en el periodo." ayuda="BAJO OBJETIVO = el margen real quedó debajo del margen de Configuración de precios."><button class="btn sec" onClick=${pdf}>PDF</button><//>
    <${Periodo} periodo=${periodo} setPeriodo=${setPeriodo} />
    <${Tabla} cols=${cols} filas=${filas} clave=${(x) => x.sku} pie=${pie} />
  </div>`;
}

// ---------- Gráfica ----------
export function Grafica({ db, calc, cfg }) {
  const [sku, setSku] = useState(() => { try { return localStorage.getItem('cp_grafica_sku') || (db.productos[0] && db.productos[0].sku); } catch { return db.productos[0] && db.productos[0].sku; } });
  const elegir = (s) => { setSku(s); try { if (s) localStorage.setItem('cp_grafica_sku', s); } catch {} };
  const puntos = sku ? calcGrafica(sku, db.historial, calc.tablero, cfg) : [];
  const t = calc.tablero.filas.find((f) => f.sku === sku);
  return html`<div>
    <${Cab} titulo="Gráfica de precio" sub="Últimos 30 registros del producto (precio de lista), con su promedio y la línea de compra." />
    <div class="tarjeta"><${Campo} t="Producto"><${SelProducto} productos=${db.productos} value=${sku} onChange=${elegir} /><//>
      ${t ? html`<div class="chips-mini"><${Badge} v=${t.senal} /> <span>Hoy ${fmt.money(t.precioHoy)}</span> <span>Promedio ${fmt.money(t.promedio)}</span> <span>Compra si baja de ${fmt.money(t.compraSiBajaDe)} (con imp.)</span></div>` : null}
    </div>
    ${puntos.length ? html`
      <${Grafico} tipo="line" alto=${320} datos=${{ labels: puntos.map((p) => fmt.fecha(p.fecha)), datasets: [
        { label: 'Precio', data: puntos.map((p) => p.precio), borderColor: '--marca', backgroundColor: '--marca', tension: 0.2, pointRadius: 3 },
        { label: 'Promedio', data: puntos.map((p) => p.promedio), borderColor: '--txt2', borderDash: [6, 4], pointRadius: 0 },
        { label: 'Línea de compra', data: puntos.map((p) => p.lineaCompra), borderColor: '--verde', borderDash: [2, 3], pointRadius: 0 }] }}
        opciones=${{ scales: { y: { ticks: { callback: moneyTick } } }, plugins: { legend: { position: 'bottom' } } }} />
      <${Tabla} filas=${puntos.slice().reverse()} clave=${(p) => p.fecha} cols=${[{ k: 'fecha', t: 'Fecha', f: 'fecha' }, { k: 'precio', t: 'Precio', f: 'money' }, { k: 'promedio', t: 'Promedio', f: 'money' }, { k: 'lineaCompra', t: 'Línea de compra', f: 'money' }]} />
    ` : html`<div class="vacio">${sku ? 'Este producto aún no tiene precios en el historial.' : 'Elige un producto en el buscador de arriba para ver cómo ha cambiado su precio.'}</div>`}
  </div>`;
}
