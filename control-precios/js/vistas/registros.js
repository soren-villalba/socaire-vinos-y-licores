// Registros que se capturan: Ventas, Compras, Catálogo, Lista de precios.
import { html, useState, useMemo, useEffect, fmt, Badge, Tabla, Chips, Cab, Campo, Info, NumInput, SelProducto, Modal, Filtro, intentar, signo, toast, confirmar, Ayuda, Glosario } from '../ui.js';
import { hoyISO, iepsPct } from '../calc.js';
import { sb, insertar, actualizar, borrar } from '../datos.js';
import { buscarCodigo } from './inventario.js';
import { etiquetadasEnAlmacen } from '../salida.js';
import { codigoLegible } from '../barras.js';
import { hayVariasUbicaciones, existenciaEn, ubicacionPrincipal } from '../ubicaciones.js';
import { CampoUbicacion, useUbicacion, ubParaGuardar, nombreUbicacion } from './ubicacion-ui.js';
import { BotonPegar, PegarLista } from './pegar.js';

const tasa = (v) => fmt.pct(v, 1);
const enRango = (f, d, h) => (!d || f >= d) && (!h || f <= h);

// ---------- Ventas ----------
export function Ventas({ db, calc, recargar, accion, limpiarAccion }) {
  const [edit, setEdit] = useState(null);
  const [nueva, setNueva] = useState(null); // venta nueva con varios renglones
  // Atajo desde Inicio, el buscador o una cotización
  useEffect(() => {
    if (accion && accion.tipo === 'vender') { setNueva(accion.venta ? { ...accion.venta, aviso: accion.aviso } : ventaVacia(accion.sku)); limpiarAccion(); }
  }, [accion]);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [buscar, setBuscar] = useState('');
  const filas = calc.ventasCalc.filter((v) => enRango(v.fecha, desde, hasta) && (!buscar || (v.sku + ' ' + v.producto + ' ' + (v.cliente_folio || '')).toLowerCase().includes(buscar.toLowerCase()))).reverse();
  const tot = filas.reduce((a, v) => ({ cantidad: a.cantidad + v.cantidad, ingreso: a.ingreso + v.ingreso, costoTotal: a.costoTotal + (v.costoTotal || 0), utilidad: a.utilidad + (v.utilidad || 0) }), { cantidad: 0, ingreso: 0, costoTotal: 0, utilidad: 0 });
  const cols = [
    { k: 'fecha', t: 'Fecha', f: 'fecha' },
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true, color: (v) => (v.producto === 'SKU no existe' ? 'rojo-txt' : '') },
    { k: 'cantidad', t: 'Cantidad', f: 'cant' },
    { k: 'precio_unit', t: 'Precio unitario', f: 'money' },
    { k: 'cliente_folio', t: 'Cliente / folio' },
    { k: 'ingreso', t: 'Ingreso', f: 'money' },
    { k: 'costoUnit', t: 'Costo unit. (PEPS)', f: (v, r) => (r.sinCompras ? html`<${Badge} v="SIN COMPRAS" />` : fmt.money(v)) },
    { k: 'costoTotal', t: 'Costo total', f: 'money' },
    { k: 'utilidad', t: 'Utilidad', f: 'money', color: (v) => signo(v.utilidad) },
    { k: 'margenCosto', t: 'Margen s/costo', f: tasa },
    { k: 'margenVenta', t: 'Margen s/venta', f: tasa },
  ];
  return html`<div>
    <${Cab} titulo="Ventas" ayuda="Una fila por producto vendido. El precio va en la misma base que el precio calculado (con IVA si así está en Configuración de precios). Merma, rotura o regalo: precio 0. Toca una fila para corregirla o borrarla.">
      <button class="btn" onClick=${() => setNueva(ventaVacia())}>+ Registrar venta</button>
    <//>
    <div class="filtros-linea">
      <${Campo} t="Desde"><input type="date" value=${desde} onInput=${(e) => setDesde(e.target.value)} /><//>
      <${Campo} t="Hasta"><input type="date" value=${hasta} onInput=${(e) => setHasta(e.target.value)} /><//>
      <${Campo} t="Buscar"><input value=${buscar} placeholder="SKU, producto o cliente" onInput=${(e) => setBuscar(e.target.value)} /><//>
    </div>
    <${Tabla} cols=${cols} filas=${filas} clave=${(v) => v.id} onFila=${(v) => setEdit(v)} pie=${{ fecha: 'Total', ...tot }} vacio="No hay ventas registradas en este periodo." />
    <${Glosario} claves=${['peps', 'margenc', 'margenv']} />
    ${nueva ? html`<${FormVentaNueva} inicial=${nueva} aviso=${nueva.aviso} db=${db} calc=${calc} onCerrar=${() => setNueva(null)} recargar=${recargar} />` : null}
    ${edit ? html`<${FormVenta} v=${edit} db=${db} calc=${calc} onCerrar=${() => setEdit(null)} recargar=${recargar} />` : null}
  </div>`;
}

export const ventaVacia = (sku = null) => ({ fecha: hoyISO(), cliente_folio: '', lineas: [{ sku, cantidad: 1, precio_unit: null }] });

// Precio que se propone al elegir un producto: tu precio actual; si no hay, el calculado de hoy.
const precioPropuesto = (calc, sku) => {
  const pv = calc.preciosVenta.filas.find((x) => x.sku === sku);
  const p = pv ? (pv.base ?? pv.precioVenta) : null;
  return p === null || p === undefined ? null : Math.round(p * 100) / 100;
};

/** Venta nueva con uno o varios productos (mismo cliente y fecha). Cada renglón se guarda como una venta. */
export function FormVentaNueva({ inicial, db, calc, onCerrar, recargar, aviso }) {
  const prep = (v) => ({ ...v, lineas: v.lineas.map((l) => ({ ...l, precio_unit: l.precio_unit ?? (l.sku ? precioPropuesto(calc, l.sku) : null) })) });
  const [f, setF] = useState(() => prep(inicial));
  const [guardando, setGuardando] = useState(false);
  const [etiquetada, setEtiquetada] = useState(null); // botella con etiqueta Socaire escaneada aquí: debe salir por Surtir
  const [ub, setUb] = useUbicacion(db, 'venta'); // de qué ubicación sale la venta (solo si hay varias)
  const varias = hayVariasUbicaciones(db.ubicaciones);
  const pegar = (rows) => {
    const sinVacias = f.lineas.filter((l) => l.sku);
    const ya = new Map(sinVacias.map((l) => [l.sku, l]));
    for (const r of rows) {
      const x = ya.get(r.sku);
      if (x) { x.cantidad = (x.cantidad || 0) + r.cantidad; if (r.precio !== null && r.precio !== undefined) x.precio_unit = r.precio; }
      else sinVacias.push({ sku: r.sku, cantidad: r.cantidad, precio_unit: r.precio ?? precioPropuesto(calc, r.sku) });
    }
    setF({ ...f, lineas: sinVacias.map((l) => ({ ...l })) });
    toast(`Se agregaron ${rows.length} productos. Revisa cantidades y precios antes de guardar.`);
  };
  const setL = (i, cambios) => { const ls = f.lineas.slice(); ls[i] = { ...ls[i], ...cambios }; setF({ ...f, lineas: ls }); };
  // La pistola en el buscador de producto: código de fábrica → elige el producto (una caja pone sus botellas);
  // etiqueta Socaire → no se vende aquí (no la marcaría como vendida): se avisa y se ofrece ir a Surtir.
  const leerCodigo = (i, c) => {
    const r = buscarCodigo(db, c);
    if (!r) return false;
    if (r.unidad) { setEtiquetada(r.unidad); return true; }
    setEtiquetada(null);
    setL(i, { sku: r.p.sku, precio_unit: precioPropuesto(calc, r.p.sku), ...(r.tipo === 'caja' ? { cantidad: r.unidades } : {}) });
    return true;
  };
  const irASurtir = () => { onCerrar(); location.hash = '#/inv-surtir'; };
  const total = f.lineas.reduce((s, l) => s + (l.cantidad > 0 && l.precio_unit !== null ? l.cantidad * l.precio_unit : 0), 0);
  const guardar = async (otra) => {
    const ls = f.lineas.filter((l) => l.sku || l.precio_unit !== null);
    if (!f.fecha || !ls.length || ls.some((l) => !l.sku || !(l.cantidad > 0) || l.precio_unit === null || l.precio_unit < 0)) {
      return toast('Cada renglón necesita producto, cantidad mayor a 0 y precio (0 si es merma).', 'error');
    }
    setGuardando(true);
    const filas = ls.map((l) => ({ fecha: f.fecha, sku: l.sku, cantidad: l.cantidad, precio_unit: l.precio_unit, cliente_folio: f.cliente_folio || null, ubicacion_id: ubParaGuardar(db, ub) }));
    const ok = await intentar(() => insertar('cp_ventas', filas), filas.length === 1 ? 'Venta registrada' : `Venta registrada: ${filas.length} productos`);
    setGuardando(false);
    if (!ok) return;
    await recargar(['ventas']);
    if (otra) setF(ventaVacia()); else onCerrar();
  };
  return html`<${Modal} titulo="Registrar venta" onCerrar=${onCerrar} ancho="640px">
    <div class="form">
      ${aviso ? html`<div class="aviso ambar">${aviso}</div>` : null}
      ${etiquetada ? html`<div class="aviso rojo" role="alert"><b>Esa es una botella con etiqueta Socaire</b> (<span class="mono">${codigoLegible(etiquetada.serie)}</span>). Las botellas etiquetadas se venden en <b>Inventario → Surtir</b>, para que quede marcada como vendida a tu cliente; aquí no se agregó.
        <div class="barra-accion"><button class="btn" onClick=${irASurtir}>Ir a Surtir</button><button class="btn sec" onClick=${() => setEtiquetada(null)}>Entendido</button></div></div>` : null}
      <div class="rejilla2">
        <${Campo} t="Fecha"><input type="date" value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
        <${Campo} t="Cliente / folio (opcional)"><input value=${f.cliente_folio || ''} onInput=${(e) => setF({ ...f, cliente_folio: e.target.value })} /><//>
        <${CampoUbicacion} db=${db} value=${ub} onChange=${setUb} t="Sale de" />
      </div>
      ${f.lineas.map((l, i) => {
        const ex = l.sku ? (varias ? { existencia: existenciaEn(calc.porUbicacion, l.sku, ub) } : calc.existencias.get(l.sku)) : null;
        const pv = l.sku ? calc.preciosVenta.filas.find((x) => x.sku === l.sku) : null;
        const calcHoy = pv && pv.precioVenta ? Math.round(pv.precioVenta * 100) / 100 : null;
        return html`<div class="venta-linea" key=${i}>
          <div class="vl-prod">
            <${SelProducto} productos=${db.productos} value=${l.sku} onChange=${(sku) => setL(i, { sku, precio_unit: sku ? precioPropuesto(calc, sku) : null })} onCodigo=${(c) => leerCodigo(i, c)} placeholder="Buscar producto, SKU o escanear" />
            ${f.lineas.length > 1 ? html`<button class="x" title="Quitar" onClick=${() => setF({ ...f, lineas: f.lineas.filter((_, j) => j !== i) })}>×</button>` : null}
          </div>
          <div class="vl-datos">
            <${Campo} t="Cantidad"><${NumInput} value=${l.cantidad} onInput=${(v) => setL(i, { cantidad: v })} /><//>
            <${Campo} t="Precio unitario"><${NumInput} value=${l.precio_unit} onInput=${(v) => setL(i, { precio_unit: v })} /><//>
            <div class="cl-imp"><small>Importe</small><b>${fmt.money(l.cantidad > 0 && l.precio_unit !== null ? l.cantidad * l.precio_unit : null)}</b></div>
          </div>
          ${l.sku ? html`<p class="nota vl-nota">Existencia: <b class=${ex && l.cantidad > ex.existencia ? 'rojo-txt' : ''}>${fmt.cant(ex ? ex.existencia : 0)}</b>
            ${calcHoy !== null && calcHoy !== l.precio_unit ? html` · Calculado hoy ${fmt.money(calcHoy)} <button type="button" class="enlace" onClick=${() => setL(i, { precio_unit: calcHoy })}>usar</button>` : null}</p>` : null}
          ${l.sku && etiquetadasEnAlmacen(db.unidades, l.sku) ? html`<p class="nota vl-nota ambar-t">De este producto hay ${fmt.num(etiquetadasEnAlmacen(db.unidades, l.sku))} con etiqueta Socaire en almacén: si vendes una de esas, regístrala en <button type="button" class="enlace" onClick=${irASurtir}>Surtir</button>, no aquí.</p>` : null}
        </div>`;
      })}
      <div class="barra-accion"><button class="btn sec" onClick=${() => setF({ ...f, lineas: [...f.lineas, { sku: null, cantidad: 1, precio_unit: null }] })}>+ Otro producto</button>
        <${BotonPegar} db=${db} conPrecio titulo="Pegar los productos de la venta" boton="Agregar a la venta" ayuda="Pega lo que te pidió el cliente (WhatsApp, correo, Excel). Si trae precios, se usan; si no, se pone tu precio de hoy." onListo=${pegar} /></div>
      <div class="kv fuerte"><span>Total</span><b>${fmt.money(total)}</b></div>
      <${Ayuda} t="Qué precio va aquí">En la misma base que el precio calculado (con IVA si así está en Configuración de precios). Merma, rotura o regalo: precio 0.<//>
      <div class="barra-accion">
        <button class="btn" disabled=${guardando} onClick=${() => guardar(false)}>Guardar</button>
        <button class="btn sec" disabled=${guardando} onClick=${() => guardar(true)}>Guardar y registrar otra</button>
      </div>
    </div>
  <//>`;
}

function FormVenta({ v, db, calc, onCerrar, recargar }) {
  const [f, setF] = useState({ ...v });
  const set = (k) => (x) => setF({ ...f, [k]: x });
  const pv = f.sku ? calc.preciosVenta.filas.find((x) => x.sku === f.sku) : null;
  const ex = f.sku ? calc.existencias.get(f.sku) : null;
  const ubVenta = f.ubicacion_id ?? (calc.porUbicacion.principalId || null); // sin ubicación = la principal
  const guardar = async () => {
    if (!f.fecha || !f.sku || !(f.cantidad > 0) || f.precio_unit === null || f.precio_unit < 0) return toast('Captura fecha, producto, cantidad mayor a 0 y precio (0 si es merma).', 'error');
    const datos = { fecha: f.fecha, sku: f.sku, cantidad: f.cantidad, precio_unit: f.precio_unit, cliente_folio: f.cliente_folio || null, ...(hayVariasUbicaciones(db.ubicaciones) ? { ubicacion_id: ubVenta } : {}) };
    const ok = await intentar(() => (v.id ? actualizar('cp_ventas', { id: v.id }, datos) : insertar('cp_ventas', [datos])), v.id ? 'Venta actualizada' : 'Venta registrada');
    if (ok) { await recargar(['ventas']); onCerrar(); }
  };
  const eliminar = async () => {
    const conCodigo = (db.unidades || []).filter((u) => u.venta_id === v.id && u.estado === 'vendida').length;
    if (!(await confirmar('La venta se borra y no se puede recuperar.' + (conCodigo ? ` Sus ${conCodigo} botellas con código regresan al almacén (queda anotado en su historial).` : ''), { titulo: 'Borrar venta', ok: 'Borrar', peligro: true }))) return;
    const ok = await intentar(() => borrar('cp_ventas', { id: v.id }).then(() => true), 'Venta borrada');
    if (ok) { await recargar(['ventas', 'inventario']); onCerrar(); }
  };
  return html`<${Modal} titulo=${v.id ? 'Editar venta' : 'Registrar venta'} onCerrar=${onCerrar}>
    <div class="form">
      <${Campo} t="Fecha"><input type="date" value=${f.fecha} onInput=${(e) => set('fecha')(e.target.value)} /><//>
      <${Campo} t="Producto"><${SelProducto} productos=${db.productos} value=${f.sku} onChange=${set('sku')} /><//>
      ${f.sku ? html`<p class="nota">Existencia: <b>${fmt.cant(ex ? ex.existencia : 0)}</b> · Precio calculado hoy: <b>${fmt.money(pv && pv.precioVenta)}</b>
        ${pv && pv.precioVenta ? html` <button type="button" class="enlace" onClick=${() => set('precio_unit')(Math.round(pv.precioVenta * 100) / 100)}>usar</button>` : null}</p>` : null}
      <div class="rejilla2">
        <${Campo} t="Cantidad (botellas)"><${NumInput} value=${f.cantidad} onInput=${set('cantidad')} /><//>
        <${Campo} t="Precio unitario de venta"><${NumInput} value=${f.precio_unit} onInput=${set('precio_unit')} /><//>
      </div>
      <${Campo} t="Cliente / folio (opcional)"><input value=${f.cliente_folio || ''} onInput=${(e) => set('cliente_folio')(e.target.value)} /><//>
      <${CampoUbicacion} db=${db} value=${ubVenta} onChange=${set('ubicacion_id')} t="Sale de" />
      ${f.cantidad > 0 && f.precio_unit !== null ? html`<p class="nota">Ingreso: <b>${fmt.money(f.cantidad * f.precio_unit)}</b></p>` : null}
      <div class="barra-accion">
        <button class="btn" onClick=${guardar}>Guardar</button>
        ${v.id ? html`<button class="btn peligro" onClick=${eliminar}>Borrar</button>` : null}
      </div>
    </div>
  <//>`;
}

// ---------- Compras ----------
export function Compras({ db, calc, recargar }) {
  const [edit, setEdit] = useState(null);
  const [f, setF] = useState('todas');
  const [buscar, setBuscar] = useState('');
  const [pegando, setPegando] = useState(false); // ventana de pegar el pedido
  const [lote, setLote] = useState(null); // renglones pegados, por revisar y guardar
  const porSurtir = calc.comprasCalc.filter((c) => c.estatus === 'Por surtir');
  const filas = calc.comprasCalc.filter((c) => (f === 'todas' || c.estatus === f) && (!buscar || (c.sku + ' ' + c.producto + ' ' + (c.proveedor_factura || '')).toLowerCase().includes(buscar.toLowerCase()))).reverse();
  const folios = [...new Set(porSurtir.map((c) => c.proveedor_factura || '(sin folio)'))];
  const recibir = async (ids, texto) => {
    const ok = await intentar(() => Promise.all(chunks(ids, 200).map((g) => recibirIds(g))), `Recibido: ${texto}`);
    if (ok) recargar(['compras']);
  };
  const cols = [
    { k: 'fecha', t: 'Fecha', f: 'fecha' },
    { k: 'sku', t: 'SKU', cls: 'mono' },
    { k: 'producto', t: 'Producto', principal: true, color: (v) => (v.producto === 'SKU no existe' ? 'rojo-txt' : '') },
    { k: 'cantidad', t: 'Cantidad', f: 'cant' },
    { k: 'precio_lista', t: 'Precio de lista (sin imp.)', f: 'money' },
    { k: 'proveedor_factura', t: 'Proveedor / factura' },
    { k: 'costoUnit', t: 'Costo unit. (con imp.)', f: 'money' },
    { k: 'costoTotal', t: 'Costo total', f: 'money' },
    { k: 'estatus', t: 'Estatus', f: (v, c) => html`<span class="estatus-cel"><${Badge} v=${v} />${v === 'Por surtir' ? html`<button class="btn mini sec" onClick=${(e) => { e.stopPropagation(); recibir([c.id], 'esta compra'); }}>Recibir</button>` : null}</span>` },
  ];
  return html`<div>
    <${Cab} titulo="Compras" ayuda="Pedidos y compras; marca Recibido lo que llegue. Los pedidos generados en Decisiones del día entran como Por surtir. El costo aplica el IVA/IEPS de Configuración de precios. Tu inventario inicial se carga como una compra. El costo de lo vendido (PEPS) consume primero las compras más antiguas.">
      <button class="btn sec" onClick=${() => setPegando(true)}>Pegar pedido</button>
      <button class="btn" onClick=${() => setEdit({ fecha: hoyISO(), sku: null, cantidad: 1, precio_lista: null, proveedor_factura: '', estatus: 'Recibido' })}>+ Registrar compra</button>
    <//>
    ${porSurtir.length ? html`<div class="aviso ambar">
      ${porSurtir.length} renglón(es) Por surtir: no cuentan en existencia ni en el costo PEPS hasta marcarlos Recibido.
      <div class="folios">${folios.map((fo) => html`<button class="btn mini" onClick=${() => recibir(porSurtir.filter((c) => (c.proveedor_factura || '(sin folio)') === fo).map((c) => c.id), `todo el folio ${fo}`)}>Recibir todo ${fo}</button>`)}</div>
    </div>` : html`<p class="nota">No tienes pedidos por recibir.<${Info}>Cuando generes un pedido en Decisiones del día aparecerá aquí con un botón "Recibir todo" para sumarlo a tu existencia.<//></p>`}
    <div class="filtros-linea">
      <${Filtro} valor=${f} onCambio=${setF} opciones=${[{ v: 'todas', t: 'Todas' }, { v: 'Recibido', t: 'Recibidas' }, { v: 'Por surtir', t: 'Por surtir' }]} />
      <input class="buscar" value=${buscar} placeholder="Buscar SKU, producto o folio" onInput=${(e) => setBuscar(e.target.value)} />
    </div>
    <${Tabla} cols=${cols} filas=${filas} clave=${(c) => c.id} onFila=${(c) => setEdit(c)} vacio="No hay compras." />
    ${edit ? html`<${FormCompra} c=${edit} db=${db} onCerrar=${() => setEdit(null)} recargar=${recargar} />` : null}
    ${pegando ? html`<${PegarLista} db=${db} conPrecio titulo="Pegar un pedido o compra" boton="Continuar" ayuda="Pega la lista de lo que compraste o pediste (correo, WhatsApp, Excel). En el siguiente paso eliges fecha, folio y si ya llegó. Si no trae precios, se pone el precio de lista de hoy." onCerrar=${() => setPegando(false)} onListo=${(rows) => { setPegando(false); setLote(rows); }} />` : null}
    ${lote ? html`<${FormCompraLote} filas=${lote} db=${db} calc=${calc} onCerrar=${() => setLote(null)} recargar=${recargar} />` : null}
  </div>`;
}

/** Compra o pedido con varios productos (viene de "Pegar pedido"): una compra por renglón, con el mismo folio. */
function FormCompraLote({ filas, db, calc, onCerrar, recargar }) {
  const costoLista = (sku) => { const x = calc.preciosVenta.filas.find((p) => p.sku === sku); return x && x.costoLista !== null && x.costoLista !== undefined ? x.costoLista : null; };
  const [f, setF] = useState({ fecha: hoyISO(), proveedor_factura: '', estatus: 'Por surtir' });
  const [ls, setLs] = useState(() => filas.map((r) => ({ ...r, precio: r.precio ?? costoLista(r.sku) })));
  const [ub, setUb] = useUbicacion(db, 'compra');
  const [guardando, setGuardando] = useState(false);
  const setL = (sku, c) => setLs(ls.map((l) => (l.sku === sku ? { ...l, ...c } : l)));
  const guardar = async () => {
    if (!f.fecha || !ls.length) return toast('Falta la fecha o los productos.', 'error');
    if (ls.some((l) => !(l.cantidad > 0) || l.precio === null || l.precio < 0)) return toast('Cada producto necesita cantidad mayor a 0 y precio de lista.', 'error');
    const recibido = f.estatus === 'Recibido';
    const datos = ls.map((l) => ({ fecha: f.fecha, sku: l.sku, cantidad: l.cantidad, precio_lista: l.precio, proveedor_factura: f.proveedor_factura.trim() || null, estatus: f.estatus, ubicacion_id: recibido ? ubParaGuardar(db, ub) : null }));
    setGuardando(true);
    const ok = await intentar(() => insertar('cp_compras', datos), `Compra registrada: ${datos.length} productos`);
    setGuardando(false);
    if (ok) { await recargar(['compras']); onCerrar(); }
  };
  const total = ls.reduce((s, l) => s + (l.cantidad > 0 && l.precio !== null ? l.cantidad * l.precio : 0), 0);
  return html`<${Modal} titulo="Registrar compra pegada" onCerrar=${onCerrar} ancho="760px">
    <div class="form">
      <div class="rejilla2">
        <${Campo} t="Fecha"><input type="date" value=${f.fecha} onInput=${(e) => setF({ ...f, fecha: e.target.value })} /><//>
        <${Campo} t="Proveedor / folio del pedido (opcional)"><input value=${f.proveedor_factura} onInput=${(e) => setF({ ...f, proveedor_factura: e.target.value })} placeholder="Ej. PED-20261117" /><//>
        <${Campo} t="Estatus" ayuda="Por surtir = aún no llega; no cuenta en existencia."><select value=${f.estatus} onChange=${(e) => setF({ ...f, estatus: e.target.value })}>
          <option value="Por surtir" selected=${f.estatus === 'Por surtir'}>Por surtir</option><option value="Recibido" selected=${f.estatus === 'Recibido'}>Recibido</option></select><//>
        ${f.estatus === 'Recibido' ? html`<${CampoUbicacion} db=${db} value=${ub} onChange=${setUb} t="Recibir en" />` : null}
      </div>
      ${ls.map((l) => { const p = db.productos.find((x) => x.sku === l.sku); return html`<div class="tr-linea" key=${l.sku}>
        <div><b>${p ? p.producto : l.sku}</b><br /><small class="mono">${l.sku}</small></div>
        <${Campo} t="Cantidad"><${NumInput} value=${l.cantidad} onInput=${(v) => setL(l.sku, { cantidad: v })} /><//>
        <${Campo} t="Precio de lista (sin imp.)"><${NumInput} value=${l.precio} onInput=${(v) => setL(l.sku, { precio: v })} /><//>
        <p class="tr-nota">${l.precio === null ? 'Sin precio de hoy: captúralo.' : `Importe ${fmt.money((l.cantidad || 0) * l.precio)}`} · <button class="enlace" onClick=${() => setLs(ls.filter((x) => x.sku !== l.sku))}>quitar</button></p>
      </div>`; })}
      <div class="kv fuerte"><span>Importe estimado (sin impuestos)</span><b>${fmt.money(total)}</b></div>
      <div class="barra-accion"><button class="btn" disabled=${guardando || !ls.length} onClick=${guardar}>Guardar compra</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
    </div>
  <//>`;
}
const chunks = (xs, n) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
async function recibirIds(ids) {
  if (!ids.length) return true;
  const { error } = await sb.from('cp_compras').update({ estatus: 'Recibido' }).in('id', ids);
  if (error) throw new Error(error.message);
  return true;
}

function FormCompra({ c, db, onCerrar, recargar }) {
  const [f, setF] = useState({ ...c });
  const set = (k) => (x) => setF({ ...f, [k]: x });
  const ubCompra = f.ubicacion_id ?? (ubicacionPrincipal(db.ubicaciones) || {}).id ?? null; // sin ubicación = la principal
  const guardar = async () => {
    if (!f.fecha || !f.sku || !(f.cantidad > 0) || f.precio_lista === null || f.precio_lista < 0) return toast('Captura fecha, producto, cantidad mayor a 0 y precio de lista.', 'error');
    const datos = { fecha: f.fecha, sku: f.sku, cantidad: f.cantidad, precio_lista: f.precio_lista, proveedor_factura: f.proveedor_factura || null, estatus: f.estatus,
      ...(hayVariasUbicaciones(db.ubicaciones) ? { ubicacion_id: f.estatus === 'Recibido' ? ubCompra : null } : {}) };
    const ok = await intentar(() => (c.id ? actualizar('cp_compras', { id: c.id }, datos) : insertar('cp_compras', [datos])), c.id ? 'Compra actualizada' : 'Compra registrada');
    if (ok) { await recargar(['compras']); onCerrar(); }
  };
  const eliminar = async () => {
    if (!(await confirmar('La compra se borra y cambia el costo PEPS de las ventas posteriores.', { titulo: 'Borrar compra', ok: 'Borrar', peligro: true }))) return;
    const ok = await intentar(() => borrar('cp_compras', { id: c.id }).then(() => true), 'Compra borrada');
    if (ok) { await recargar(['compras']); onCerrar(); }
  };
  return html`<${Modal} titulo=${c.id ? 'Editar compra' : 'Registrar compra'} onCerrar=${onCerrar}>
    <div class="form">
      <${Campo} t="Fecha"><input type="date" value=${f.fecha} onInput=${(e) => set('fecha')(e.target.value)} /><//>
      <${Campo} t="Producto"><${SelProducto} productos=${db.productos} value=${f.sku} onChange=${set('sku')} /><//>
      <div class="rejilla2">
        <${Campo} t="Cantidad (botellas)"><${NumInput} value=${f.cantidad} onInput=${set('cantidad')} /><//>
        <${Campo} t="Precio de lista unitario (sin imp.)"><${NumInput} value=${f.precio_lista} onInput=${set('precio_lista')} /><//>
      </div>
      <${Campo} t="Proveedor / factura (opcional)"><input value=${f.proveedor_factura || ''} onInput=${(e) => set('proveedor_factura')(e.target.value)} /><//>
      <${Campo} t="Estatus"><select value=${f.estatus} onChange=${(e) => set('estatus')(e.target.value)}><option value="Recibido" selected=${f.estatus === 'Recibido'}>Recibido</option><option value="Por surtir" selected=${f.estatus === 'Por surtir'}>Por surtir</option></select><//>
      ${f.estatus === 'Recibido' ? html`<${CampoUbicacion} db=${db} value=${ubCompra} onChange=${set('ubicacion_id')} t="Recibida en" />` : null}
      <div class="barra-accion">
        <button class="btn" onClick=${guardar}>Guardar</button>
        ${c.id ? html`<button class="btn peligro" onClick=${eliminar}>Borrar</button>` : null}
      </div>
    </div>
  <//>`;
}

// ---------- Catálogo ----------
export function Catalogo({ db, calc, recargar }) {
  const [edit, setEdit] = useState(null);
  const [buscar, setBuscar] = useState('');
  const filas = db.productos.filter((p) => !buscar || (p.sku + ' ' + p.producto + ' ' + (p.marca || '') + ' ' + p.categoria).toLowerCase().includes(buscar.toLowerCase())).map((p) => {
    const e = calc.existencias.get(p.sku) || {};
    return { ...p, ieps: iepsPct(p.grado_alc, db.ieps_tramos), existencia: e.existencia, porSurtir: e.porSurtir, conCamino: e.conCamino };
  });
  const cols = [
    { k: 'sku', t: 'SKU', cls: 'mono' }, { k: 'producto', t: 'Producto', principal: true }, { k: 'categoria', t: 'Categoría' }, { k: 'marca', t: 'Marca' },
    { k: 'presentacion_ml', t: 'ml', f: 'num' }, { k: 'grado_alc', t: '°GL', f: 'num' }, { k: 'ieps', t: 'IEPS %', f: tasa },
    { k: 'precio_ref_con_iva', t: 'Precio ref. con IVA', f: 'money' }, { k: 'existencia', t: 'Existencia', f: 'cant' }, { k: 'stock_min', t: 'Mín.', f: 'cant' },
    { k: 'stock_max', t: 'Máx.', f: 'cant' }, { k: 'porSurtir', t: 'En camino', f: 'cant' }, { k: 'conCamino', t: 'Exist. + camino', f: 'cant' },
    { k: 'codigo_proveedor', t: 'Código repetido', cls: 'mono' },
  ];
  return html`<div>
    <${Cab} titulo="Catálogo" sub=${`${db.productos.length} productos.`} ayuda="Usa el código que trae la lista del proveedor (Artículo). La existencia se calcula sola. Códigos repetidos: si el proveedor usa el mismo código para dos productos (Macallan 12 y 18), da de alta cada uno con su propia clave y anota el código del proveedor y la palabra del nombre que lo distingue.">
      <button class="btn" onClick=${() => setEdit({ categoria: 'Otro' })}>+ Producto</button>
    <//>
    <input class="buscar" value=${buscar} placeholder="Buscar SKU, producto, marca o categoría" onInput=${(e) => setBuscar(e.target.value)} />
    <${Tabla} cols=${cols} filas=${filas} clave=${(p) => p.sku} onFila=${(p) => setEdit(p)} />
    ${edit ? html`<${FormProducto} p=${edit} db=${db} onCerrar=${() => setEdit(null)} recargar=${recargar} />` : null}
  </div>`;
}

function FormProducto({ p, db, onCerrar, recargar }) {
  const nuevo = !p.sku;
  const [f, setF] = useState({ ...p });
  const set = (k) => (x) => setF({ ...f, [k]: x });
  const txt = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const guardar = async () => {
    if (!f.sku || !f.producto) return toast('SKU y producto son obligatorios.', 'error');
    const datos = {
      sku: f.sku.trim(), producto: f.producto.trim(), categoria: f.categoria || 'Otro', marca: f.marca || null, presentacion_ml: f.presentacion_ml ?? null,
      grado_alc: f.grado_alc ?? null, precio_ref_con_iva: f.precio_ref_con_iva ?? null, fecha_ref: f.fecha_ref || null, stock_min: f.stock_min ?? null,
      stock_max: f.stock_max ?? null, notas: f.notas || null, codigo_proveedor: f.codigo_proveedor || null, palabra_distintiva: f.palabra_distintiva || null,
    };
    const ok = await intentar(() => (nuevo ? insertar('cp_productos', [datos]) : actualizar('cp_productos', { sku: p.sku }, datos)), nuevo ? 'Producto dado de alta' : 'Producto actualizado');
    if (ok) { await recargar(nuevo || datos.sku !== p.sku ? ['productos', 'historial', 'compras', 'ventas', 'lista'] : ['productos']); onCerrar(); }
  };
  const eliminar = async () => {
    // La base no lo impide (al restaurar un Excel el catálogo se borra y vuelve), así que se revisa aquí.
    if ((db.botellas_peso || []).some((b) => b.sku === p.sku) || (db.wansoft_recetas || []).some((r) => r.sku === p.sku)) return toast('No se puede borrar: hay botellas de barra o recetas que usan este producto.', 'error');
    if (!(await confirmar(`${p.producto} se borra del Catálogo. Solo se puede si no tiene historial, compras ni ventas.`, { titulo: 'Borrar producto', ok: 'Borrar', peligro: true }))) return;
    const ok = await intentar(() => borrar('cp_productos', { sku: p.sku }).then(() => true), 'Producto borrado');
    if (ok) { await recargar(['productos', 'lista']); onCerrar(); }
  };
  return html`<${Modal} titulo=${nuevo ? 'Nuevo producto' : p.producto} onCerrar=${onCerrar} ancho="640px">
    <div class="form">
      <div class="rejilla2">
        <${Campo} t="SKU (clave del proveedor)" ayuda=${nuevo ? '' : 'Si lo cambias, se actualiza en historial, compras y ventas.'}><input value=${f.sku || ''} onInput=${txt('sku')} /><//>
        <${Campo} t="Categoría"><select value=${f.categoria} onChange=${txt('categoria')}>${db.categorias.map((c) => html`<option value=${c.nombre} selected=${c.nombre === f.categoria}>${c.nombre}</option>`)}</select><//>
      </div>
      <${Campo} t="Producto"><input value=${f.producto || ''} onInput=${txt('producto')} /><//>
      <div class="rejilla3">
        <${Campo} t="Marca"><input value=${f.marca || ''} onInput=${txt('marca')} /><//>
        <${Campo} t="Presentación (ml)"><${NumInput} value=${f.presentacion_ml} onInput=${set('presentacion_ml')} /><//>
        <${Campo} t="Grado alc. (°GL)" ayuda="Para el IEPS"><${NumInput} value=${f.grado_alc} onInput=${set('grado_alc')} /><//>
      </div>
      <div class="rejilla2">
        <${Campo} t="Precio de venta de referencia CON IVA" ayuda="Solo si aún no hay ventas"><${NumInput} value=${f.precio_ref_con_iva} onInput=${set('precio_ref_con_iva')} /><//>
        <${Campo} t="Fecha de la referencia"><input type="date" value=${f.fecha_ref || ''} onInput=${txt('fecha_ref')} /><//>
        <${Campo} t="Stock mínimo"><${NumInput} value=${f.stock_min} onInput=${set('stock_min')} /><//>
        <${Campo} t="Stock máximo"><${NumInput} value=${f.stock_max} onInput=${set('stock_max')} /><//>
        <${Campo} t="Código en la lista del proveedor" ayuda="Solo si el proveedor lo repite"><input value=${f.codigo_proveedor || ''} onInput=${txt('codigo_proveedor')} /><//>
        <${Campo} t="Palabra del nombre que lo distingue"><input value=${f.palabra_distintiva || ''} onInput=${txt('palabra_distintiva')} /><//>
      </div>
      <${Campo} t="Notas"><input value=${f.notas || ''} onInput=${txt('notas')} /><//>
      <div class="barra-accion">
        <button class="btn" onClick=${guardar}>Guardar</button>
        ${!nuevo ? html`<button class="btn peligro" onClick=${eliminar}>Borrar</button>` : null}
      </div>
    </div>
  <//>`;
}

// ---------- Lista de precios ----------
export function ListaPrecios({ db, calc, recargar }) {
  const [buscar, setBuscar] = useState('');
  const [f, setF] = useState('todos');
  const [edit, setEdit] = useState(null);
  const filas = useMemo(() => calc.listaPrecios.filter((r) =>
    (f === 'todos' || (f === 'ligados' ? r.sku : r.estatus === f)) &&
    (!buscar || ((r.grupo || '') + ' ' + r.descripcion + ' ' + (r.sku || '')).toLowerCase().includes(buscar.toLowerCase()))), [calc, f, buscar]);
  const cuenta = (e) => calc.listaPrecios.filter((r) => r.estatus === e).length;
  const cols = [
    { k: 'grupo', t: 'Grupo' }, { k: 'descripcion', t: 'Descripción', principal: true }, { k: 'tipo', t: 'Tipo' },
    { k: 'precio_sin_iva', t: 'Precio sin IVA', f: 'money' }, { k: 'precio_con_iva', t: 'Precio con IVA', f: 'money' },
    { k: 'sku', t: 'SKU del proveedor', cls: 'mono' }, { k: 'enlace', t: 'Enlace' },
    { k: 'productoCat', t: 'Producto en catálogo', color: (r) => (r.productoCat === 'SKU no existe' ? 'rojo-txt' : '') },
    { k: 'calculado', t: 'Precio calculado hoy', f: 'money' }, { k: 'vsLista', t: 'Calculado vs. lista', f: tasa, color: (r) => signo(-r.vsLista) },
    { k: 'estatus', t: 'Estatus', f: (v) => html`<${Badge} v=${v} />` },
  ];
  const guardar = async () => {
    const ok = await intentar(() => actualizar('cp_lista_precios', { id: edit.id }, { sku: edit.sku || null, enlace: edit.sku ? 'Revisado' : null, precio_sin_iva: edit.precio_sin_iva, precio_con_iva: edit.precio_con_iva }), 'Guardado');
    if (ok) { await recargar(['lista']); setEdit(null); }
  };
  return html`<div>
    <${Cab} titulo="Lista de precios" sub=${`${db.lista_precios.length} productos.`} ayuda="Tu lista de precios de venta. Liga un renglón con su SKU del proveedor para compararlo contra el precio calculado de hoy." />
    <${Chips} items=${[{ t: 'Ligados', v: calc.listaPrecios.filter((r) => r.sku).length, onClick: () => setF('ligados') }, { t: 'Vender', v: cuenta('VENDER'), c: 'verde', onClick: () => setF('VENDER') }, { t: 'Ajustados', v: cuenta('AJUSTADO'), c: 'ambar', onClick: () => setF('AJUSTADO') }, { t: 'No cubren costo', v: cuenta('NEGADO'), c: 'rojo', onClick: () => setF('NEGADO') }]} />
    <div class="filtros-linea">
      <${Filtro} valor=${f} onCambio=${setF} opciones=${[{ v: 'todos', t: 'Todos' }, { v: 'ligados', t: 'Ligados' }, { v: 'VENDER', t: 'Vender' }, { v: 'AJUSTADO', t: 'Ajustados' }, { v: 'NEGADO', t: 'No cubren costo' }]} />
      <input class="buscar" value=${buscar} placeholder="Buscar grupo, descripción o SKU" onInput=${(e) => setBuscar(e.target.value)} />
    </div>
    <${Tabla} cols=${cols} filas=${filas} clave=${(r) => r.id} onFila=${(r) => setEdit({ ...r })} />
    ${edit ? html`<${Modal} titulo=${edit.descripcion} onCerrar=${() => setEdit(null)}>
      <div class="form">
        <${Campo} t="SKU del proveedor (deja vacío para desligar)"><${SelProducto} productos=${db.productos} value=${edit.sku} onChange=${(s) => setEdit({ ...edit, sku: s })} /><//>
        <div class="rejilla2">
          <${Campo} t="Precio sin IVA"><${NumInput} value=${edit.precio_sin_iva} onInput=${(v) => setEdit({ ...edit, precio_sin_iva: v })} /><//>
          <${Campo} t="Precio con IVA"><${NumInput} value=${edit.precio_con_iva} onInput=${(v) => setEdit({ ...edit, precio_con_iva: v })} /><//>
        </div>
        <div class="barra-accion"><button class="btn" onClick=${guardar}>Guardar</button></div>
      </div>
    <//>` : null}
  </div>`;
}
