// Mermas: qué producto se pierde, cuánto y en qué barra, en un periodo. El cálculo está en js/mermas.js.
// Lo ven el administrador de la barra (sus barras, sin dinero: la base no le manda precios) y Control de precios (todas, con costo).
// El operador no: ni la pantalla ni los datos (cp_suc_cargar no le manda pesajes).
import { html, useState, useEffect, useMemo, fmt, Tabla, Chips, Cab, Campo, Modal, Badge, intentar } from '../ui.js';
import { rpc } from '../datos.js';
import { hoyISO, addDays, addMonths } from '../calc.js';
import { ubicacionPrincipal, ubDeBotella, porCliente } from '../ubicaciones.js';
import { reporteMermas, periodoAnterior } from '../mermas.js';
import { reportePdf } from '../reportes.js';

const n1 = (v) => (typeof v === 'number' ? fmt.num(v, Number.isInteger(v) ? 0 : 1) : '');
const conSigno = (v) => (v > 0 ? '+' : '') + n1(v);
const deN = (x) => `${x.fueraTol} de ${x.pesajes}`;

/** Las botellas de una sucursal ya vienen filtradas por la base: todas son de esa barra. */
const deSucursal = (d, id) => ({ botellas: (d.botellas_peso || []).map((b) => ({ ...b, barra: id })), pesajes: d.pesajes || [] });

function useDatos(db, barras, todas) {
  const [otras, setOtras] = useState(null), [error, setError] = useState('');
  // El administrador trae solo la barra en la que está; las demás se piden al elegir "Todas".
  useEffect(() => {
    if (!db.sucursal || !todas) return undefined;
    let vivo = true; setOtras(null); setError('');
    Promise.all(barras.filter((u) => u.id !== db.sucursal).map(async (u) => [u.id, await rpc('cp_suc_cargar', { p_ubicacion: u.id })]))
      .then((r) => vivo && setOtras(r), (e) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [db, todas]);
  return useMemo(() => {
    if (!db.sucursal) { const pr = (ubicacionPrincipal(db.ubicaciones) || {}).id ?? null; return { botellas: db.botellas_peso.map((b) => ({ ...b, barra: ubDeBotella(b, pr) })), pesajes: db.pesajes || [] }; }
    const mia = deSucursal(db, db.sucursal);
    if (!todas) return mia;
    if (!otras) return { error };
    // Donde es operador la base no manda pesajes: esa barra no entra.
    const xs = otras.filter(([, d]) => d.rol !== 'operador').map(([id, d]) => deSucursal(d, id));
    return { botellas: [mia, ...xs].flatMap((x) => x.botellas), pesajes: [mia, ...xs].flatMap((x) => x.pesajes), fuera: otras.filter(([, d]) => d.rol === 'operador').map(([id]) => id) };
  }, [db, todas, otras, error]);
}

function PesoMermas_({ db, calc, cfg, ubicaciones }) {
  const barras = db.sucursal ? ubicaciones || db.ubicaciones : (db.ubicaciones || []).filter((u) => u.activa !== false || db.botellas_peso.some((b) => b.ubicacion_id === u.id));
  const grupos = db.sucursal ? [{ id: null, nombre: '', tiendas: barras }] : porCliente(db.clientes, barras);
  const [sel, setSel] = useState(() => (db.sucursal ? String(db.sucursal) : !grupos.length ? '' : grupos[0].tiendas.length > 1 ? 'c0' : String(grupos[0].tiendas[0].id)));
  const [per, setPer] = useState(() => ({ desde: addDays(hoyISO(), -29), hasta: hoyISO() })), [ver, setVer] = useState(null), [lista, setLista] = useState(null);
  const todas = sel.startsWith('c'), elegidas = !sel ? null : todas ? grupos[Number(sel.slice(1))].tiendas.map((u) => u.id) : [Number(sel)];
  const datos = useDatos(db, barras, todas), valido = per.desde && per.hasta && per.desde <= per.hasta;
  // Costo de hoy del Tablero. Solo existe para Control de precios.
  const costos = useMemo(() => (calc ? new Map(calc.tablero.filas.map((f) => [f.sku, f.costoHoyImp])) : null), [calc]);
  const [r, antes] = useMemo(() => {
    if (!datos.botellas || !valido) return [null, null];
    const botellas = elegidas ? datos.botellas.filter((b) => elegidas.includes(b.barra)) : datos.botellas;
    return [reporteMermas({ botellas, pesajes: datos.pesajes, costos, ...per }), reporteMermas({ botellas, pesajes: datos.pesajes, ...periodoAnterior(per.desde, per.hasta) }).total];
  }, [datos, costos, sel, per]);

  const nombre = (id) => (barras.find((u) => u.id === id) || {}).nombre || '', titBarras = !elegidas ? '' : todas ? (grupos[Number(sel.slice(1))].nombre || 'Todas las barras') : nombre(elegidas[0]);
  const opcion = (v, t) => html`<option key=${v} value=${v} selected=${v === sel}>${t}</option>`;
  const opciones = (g, i) => [...(g.tiendas.length > 1 ? [opcion('c' + i, grupos.length > 1 ? `Todas las de ${g.nombre || 'sin cliente'}` : 'Todas')] : []), ...g.tiendas.map((u) => opcion(String(u.id), u.nombre))];
  const hoy = hoyISO(), mes = hoy.slice(0, 8) + '01';
  const atajo = (t, desde, hasta) => html`<button type="button" class="btn mini sec" onClick=${() => setPer({ desde, hasta })}>${t}</button>`;
  const cols = [{ k: 'producto', t: 'Producto', principal: true }, { k: 'categoria', t: 'Categoría' }, { k: 'vendidos', t: 'Shots vendidos', cls: 'der', f: n1 }, { k: 'merma', t: 'Merma (shots)', cls: 'der fuerte', f: n1 },
    { k: 'mermaMl', t: 'Merma (ml)', f: 'num' }, { k: 'pct', t: '% de merma', f: 'pct' }, ...(costos ? [{ k: 'costo', t: 'Costo', cls: 'der', f: (v) => (v === null ? 'Sin precio' : fmt.money(v)) }] : []),
    { k: 'sobrante', t: 'Sobrante (shots)', cls: 'der', f: (v) => (v ? n1(v) : '') }, { k: 'fueraTol', t: 'Fuera de tolerancia', cls: 'der', f: (_v, x) => deN(x) }];
  const t = r && r.total, x = r && ver && r.productos.find((p) => p.sku === ver);
  const tablaBarras = r && todas ? elegidas.filter((id) => !(datos.fuera || []).includes(id)).map((id) => ({ nombre: nombre(id), pesajes: 0, fueraTol: 0, vendidos: 0, merma: 0, mermaMl: 0, pct: null, ...r.barras.find((b) => b.barra === id), barra: id, sinPesar: r.sinPesar.filter((b) => b.barra === id).length })).sort((a, b) => b.mermaMl - a.mermaMl) : [];
  const pie = t && { producto: 'Total', vendidos: n1(t.vendidos), merma: n1(t.merma), mermaMl: t.mermaMl, pct: t.pct, costo: t.costo === null ? '' : fmt.money(t.costo), sobrante: t.sobrante ? n1(t.sobrante) : '', fueraTol: deN(t) };

  // Lo que el reporte no ve: se abre la lista al tocarlo.
  const faltan = !r ? [] : [...(r.sinPesar.length ? [{ v: r.sinPesar.length, t: r.sinPesar.length === 1 ? 'botella sin pesar' : 'botellas sin pesar', onClick: () => setLista('sinPesar') }] : []), ...(r.sinCierre.length ? [{ v: r.sinCierre.length, t: r.sinCierre.length === 1 ? 'terminada sin pesaje final' : 'terminadas sin pesaje final', c: 'ambar', onClick: () => setLista('sinCierre') }] : [])];

  const pdf = () => reportePdf({
    titulo: 'Mermas de barra', sub: `${titBarras ? titBarras + '. ' : ''}Pesajes del ${fmt.fecha(per.desde)} al ${fmt.fecha(per.hasta)}.`, horizontal: true, empresa: cfg.empresa,
    resumen: [['Merma', `${n1(t.merma)} shots (${fmt.num(t.mermaMl)} ml)`], ['% de merma', fmt.pct(t.pct)], ...(t.costo !== null ? [['Costo de la merma', fmt.money(t.costo)]] : []), ['Sobrante', `${n1(t.sobrante)} shots`], ['Fuera de tolerancia', deN(t)],
      ['Botellas sin pesar', String(r.sinPesar.length)], ['Botellas terminadas sin pesaje final', String(r.sinCierre.length)]],
    tablas: [...(tablaBarras.length ? [{ titulo: 'Por barra', head: ['Barra', 'Shots vendidos', 'Merma (shots)', 'Merma (ml)', '% de merma', 'Fuera de tolerancia', 'Sin pesar'], der: [1, 2, 3, 4, 5, 6], body: tablaBarras.map((b) => [b.nombre, n1(b.vendidos), n1(b.merma), fmt.num(b.mermaMl), fmt.pct(b.pct), deN(b), b.sinPesar]) }] : []),
      { titulo: 'Por producto', head: ['Producto', 'Categoría', 'Shots vendidos', 'Merma (shots)', 'Merma (ml)', '% de merma', ...(costos ? ['Costo'] : []), 'Sobrante (shots)', 'Fuera de tolerancia'], der: costos ? [2, 3, 4, 5, 6, 7, 8] : [2, 3, 4, 5, 6, 7],
        body: r.productos.map((p) => [p.producto, p.categoria || '', n1(p.vendidos), n1(p.merma), fmt.num(p.mermaMl), fmt.pct(p.pct), ...(costos ? [p.costo === null ? 'Sin precio' : fmt.money(p.costo)] : []), p.sobrante ? n1(p.sobrante) : '', deN(p)]),
        pie: ['Total', '', n1(t.vendidos), n1(t.merma), fmt.num(t.mermaMl), fmt.pct(t.pct), ...(costos ? [pie.costo] : []), pie.sobrante, deN(t)] }],
    archivo: `Mermas_${per.desde}_${per.hasta}.pdf`,
  });

  return html`<div>
    <${Cab} titulo="Mermas"
      ayuda=${`Merma es el líquido que faltó en los pesajes contra lo vendido en Wansoft. Se suman también las diferencias pequeñas que quedaron dentro de la tolerancia; "Fuera de tolerancia" cuenta los pesajes que la pasaron, por falta o por sobra. El porcentaje es sobre lo que salió de las botellas. El sobrante se muestra aparte y no se resta. Cada pesaje compara desde el anterior, así que su merma cuenta en la fecha en que se pesó. Lo que quedaba en botellas terminadas sin pesaje final no está incluido.${costos ? ' El costo usa el precio de hoy del proveedor.' : ''}`}>
      ${t && t.pesajes ? html`<button class="btn sec" onClick=${() => intentar(pdf)}>PDF</button>` : null}<//>
    <div class="tarjeta periodo">
      ${barras.length > 1 ? html`<${Campo} t="Barra"><select value=${sel} onChange=${(e) => { setSel(e.target.value); setVer(null); }}>${grupos.length > 1 ? grupos.map((g, i) => html`<optgroup key=${i} label=${g.nombre || 'Sin cliente'}>${opciones(g, i)}</optgroup>`) : grupos.flatMap(opciones)}</select><//>` : null}
      <${Campo} t="Desde"><input type="date" value=${per.desde} onInput=${(e) => setPer({ ...per, desde: e.target.value })} /><//>
      <${Campo} t="Hasta"><input type="date" value=${per.hasta} onInput=${(e) => setPer({ ...per, hasta: e.target.value })} /><//>
      <div class="atajos">${atajo('7 días', addDays(hoy, -6), hoy)}${atajo('30 días', addDays(hoy, -29), hoy)}${atajo('Este mes', mes, hoy)}${atajo('Mes pasado', addMonths(mes, -1), addDays(mes, -1))}</div>
    </div>
    ${!valido ? html`<div class="aviso ambar">Revisa las fechas: "Desde" debe ser antes de "Hasta".</div>` : !r ? (datos.error ? html`<div class="aviso rojo">No se pudieron leer las otras barras: ${datos.error}</div>` : html`<div class="vacio">Cargando las barras…</div>`) : html`
    ${datos.fuera && datos.fuera.length ? html`<div class="aviso gris">No se incluye ${datos.fuera.map(nombre).join(', ')}: ahí no eres administrador.</div>` : null}
    ${t.pesajes || faltan.length ? html`<${Chips} items=${[...(t.pesajes ? [{ v: n1(t.merma), t: 'shots de merma', c: t.fueraTol ? 'rojo' : '' }, { v: fmt.pct(t.pct) || '0%', t: 'de lo que salió' }, ...(t.costo !== null ? [{ v: fmt.money(t.costo), t: 'a costo de hoy' }] : []),
      ...(t.sinPrecio ? [{ v: t.sinPrecio, t: t.sinPrecio === 1 ? 'producto sin precio' : 'productos sin precio', c: 'ambar' }] : []), { v: deN(t), t: 'pesajes fuera de tolerancia' }, { v: n1(t.sobrante), t: 'shots de sobrante' }, ...(antes.pesajes && antes.pct !== null ? [{ v: fmt.pct(antes.pct), t: 'merma del periodo anterior' }] : [])] : []), ...faltan]} />` : null}
    ${tablaBarras.length > 1 ? html`<h3 class="sec-t">Por barra</h3><${Tabla} filas=${tablaBarras} clave=${(b) => b.barra} onFila=${(b) => setSel(String(b.barra))} cols=${[{ k: 'nombre', t: 'Barra', principal: true }, { k: 'vendidos', t: 'Shots vendidos', cls: 'der', f: n1 },
      { k: 'merma', t: 'Merma (shots)', cls: 'der fuerte', f: n1 }, { k: 'mermaMl', t: 'Merma (ml)', f: 'num' }, { k: 'pct', t: '% de merma', f: 'pct' }, { k: 'fueraTol', t: 'Fuera de tolerancia', cls: 'der', f: (_v, b) => deN(b) }, { k: 'sinPesar', t: 'Botellas sin pesar', cls: 'der', f: (v) => v || '' }]} />` : null}
    <h3 class="sec-t">Por producto</h3>
    <${Tabla} filas=${r.productos} clave=${(p) => p.sku} cols=${cols} pie=${pie} onFila=${(p) => setVer(p.sku)} vacio="No hay pesajes en este periodo. Prueba con otras fechas." />`}
    ${x ? html`<${Modal} titulo=${x.producto} ancho="820px" onCerrar=${() => setVer(null)}><${Tabla} filas=${x.filas} clave=${(p) => p.id} cols=${[{ k: 'fecha', t: 'Fecha', f: 'fecha', principal: true }, { k: 'botella_id', t: 'Botella', v: (p) => p.botella.id, f: (v) => '#' + v },
      ...(todas ? [{ k: 'barra', t: 'Barra', v: (p) => nombre(p.botella.barra) }] : []), { k: 'vendidos', t: 'Shots vendidos', cls: 'der', f: n1 }, { k: 'difShots', t: 'Diferencia (shots)', cls: 'der', f: conSigno, color: (p) => (p.difShots < 0 ? 'neg' : p.difShots > 0 ? 'pos' : '') },
      { k: 'resultado', t: 'Resultado', f: (v) => html`<${Badge} v=${v} />` }, { k: 'folio_wansoft', t: 'Reporte de Wansoft' }, { k: 'nota', t: 'Nota', sort: false }]} /><//>` : null}
    ${r && lista ? html`<${Modal} titulo=${lista === 'sinPesar' ? 'Botellas sin pesar en el periodo' : 'Terminadas sin pesaje final'} onCerrar=${() => setLista(null)}>
      <${Tabla} filas=${r[lista]} clave=${(b) => b.id} cols=${[{ k: 'producto', t: 'Botella', principal: true, v: (b) => `${b.producto || b.sku} · #${b.id}` }, ...(todas ? [{ k: 'barra', t: 'Barra', v: (b) => nombre(b.barra) }] : []),
        ...(lista === 'sinPesar' ? [{ k: 'fecha_alta', t: 'Alta', f: 'fecha' }] : [{ k: 'fecha_fin', t: 'Terminada', f: 'fecha' }, { k: 'quedaban', t: 'Quedaban (shots)', cls: 'der', f: n1 }])]} /><//>` : null}
  </div>`;
}
export const PesoMermas = (props) => (props.db.botellas_peso ? html`<${PesoMermas_} ...${props} />` : html`<div><${Cab} titulo="Mermas" /><div class="aviso ambar">Falta preparar la base para el control por peso.</div></div>`);
