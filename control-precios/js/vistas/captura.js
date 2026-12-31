// Captura del día: subir el PDF del proveedor (o pegar su lista de precios como texto), revisar lo que pide atención y cargar los precios al Historial.
// No registra compras: esas nacen al generar el pedido en Decisiones del día.
import { html, useState, useMemo, fmt, Badge, Tabla, Chips, Cab, Campo, NumInput, Filtro, intentar, toast, signo, Icono, confirmar } from '../ui.js';
import { leerPdfProveedor } from '../pdf-proveedor.js';
import { revisarCaptura, armarCarga } from '../captura.js';
import { pdfjs, rpc, borrar } from '../datos.js';
import { hoyISO } from '../calc.js';
import { BotonPegar } from './pegar.js';

// Estados que no piden revisión: se cargan solos o se omiten solos.
const SIN_REVISAR = ['OK', 'YA CARGADO', 'DUPLICADO', 'IGNORAR'];

export function Captura({ db, calc, recargar, ir }) {
  const [pdf, setPdf] = useState(null); // resultado del lector
  const [archivo, setArchivo] = useState('');
  const [fecha, setFecha] = useState('');
  const [folio, setFolio] = useState('');
  const [subtotal, setSubtotal] = useState(null);
  const [altas, setAltas] = useState({}); // sku -> {alta, categoria, marca, presentacion_ml, producto}
  const [leyendo, setLeyendo] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [listo, setListo] = useState(null); // última carga hecha aquí: siguiente paso y deshacer
  const [vista, setVista] = useState('revisar');
  // Preferencias fijas (Configuración de precios → Captura del día)
  const usarImporte = db.config.cap_usar_importe !== false;
  const incluirDudosos = db.config.cap_incluir_dudosos !== false;

  const abrir = async (file) => {
    if (!file) return;
    setLeyendo(true);
    const r = await intentar(async () => leerPdfProveedor(file, await pdfjs()));
    setLeyendo(false);
    if (!r) return;
    if (!r.filas.length) { toast('No encontré renglones de productos en el PDF. ¿Es un pedido o lista del proveedor?', 'error'); return; }
    setListo(null);
    setPdf(r); setArchivo(file.name); setFecha(r.fecha || ''); setFolio(r.folio || ''); setSubtotal(r.subtotal);
    setAltas({});
    setVista('revisar');
  };

  // Alternativa al PDF: la lista de precios pegada (WhatsApp, correo, Excel). Ya viene empatada con el Catálogo.
  const pegar = (rows) => {
    const filas = rows.map((r) => {
      const p = db.productos.find((x) => x.sku === r.sku);
      return { articulo: r.sku, nombre: p ? p.producto : r.sku, unidades: null, precio: r.precio, descto: null, importe: null };
    });
    setListo(null);
    setPdf({ filas, pegado: true }); setArchivo('Lista pegada'); setFecha(hoyISO()); setFolio(''); setSubtotal(null);
    setAltas({});
    setVista('revisar');
  };
  const pegado = !!(pdf && pdf.pegado);

  const rev = useMemo(() => pdf && revisarCaptura(pdf.filas, {
    fecha, productos: db.productos, historial: db.historial, tablero: calc.tablero, cfg: db.config, palabras: db.palabras_categoria,
    usarImporte, incluirDudosos, subtotal,
  }), [pdf, fecha, usarImporte, incluirDudosos, subtotal, db, calc]);

  const altaDe = (n) => altas[n.sku] || { alta: true, categoria: n.categoria, marca: n.marca, presentacion_ml: n.presentacion_ml, producto: n.producto };
  const setAlta = (sku, cambios) => setAltas({ ...altas, [sku]: { ...altaDe(rev.nuevos.find((x) => x.sku === sku)), ...cambios } });
  const altasElegidas = rev ? rev.nuevos.map((n) => ({ sku: n.sku, ...altaDe(n) })).filter((a) => a.alta).map(({ alta, ...a }) => a) : [];
  const carga = rev ? armarCarga(rev, { fecha, folio, archivo, subtotal, altas: altasElegidas, incluirDudosos }) : null;

  // Un clic: carga y deja a la mano "Deshacer" (no hace falta confirmar antes).
  const cargar = async () => {
    setCargando(true);
    const r = await intentar(() => rpc('cp_cargar_dia', { p: carga }));
    setCargando(false);
    if (!r) return;
    setListo({ ...r, carga: { id: r.carga_id, folio, fecha, n_precios: r.precios, n_compras: 0 } });
    setPdf(null);
    await recargar(['historial', 'productos']);
  };

  const deshacer = async (c) => {
    if (!(await confirmar(`Se borran los ${c.n_precios} precios de la carga ${c.folio || ''} del ${fmt.fecha(c.fecha)}${c.n_compras ? ` y sus ${c.n_compras} compras` : ''}. Los productos dados de alta se quedan en el Catálogo.`, { titulo: 'Deshacer carga', ok: 'Deshacer', peligro: true }))) return;
    const ok = await intentar(async () => {
      await borrar('cp_historial', { carga_id: c.id });
      await borrar('cp_compras', { carga_id: c.id });
      await borrar('cp_cargas', { id: c.id });
      return true;
    }, 'Carga deshecha');
    if (ok) { if (listo && listo.carga.id === c.id) setListo(null); recargar(['historial', 'compras']); }
  };

  const cols = [
    { k: 'articulo', t: 'Artículo', cls: 'mono' },
    { k: 'nombre', t: 'Nombre', principal: true },
    { k: 'productoCat', t: 'En catálogo como' },
    { k: 'neto', t: 'Precio', f: 'money', cls: 'fuerte' },
    { k: 'anterior', t: 'Precio anterior', f: 'money' },
    { k: 'variacion', t: 'Variación', f: (v) => fmt.pct(v), color: (x) => (x.variacion !== null && Math.abs(x.variacion) > db.config.alerta_salto ? 'ambar-txt' : signo(x.variacion)) },
    { k: 'estado', t: 'Estado', f: (v) => html`<${Badge} v=${v} />` },
  ];

  const porRevisar = rev ? rev.filas.filter((x) => !SIN_REVISAR.includes(x.estado)) : [];
  const vistaReal = porRevisar.length ? vista : 'todos';
  const dif = rev ? rev.resumen.diferencia : null;
  const cuadra = dif === null ? null : Math.abs(dif) <= 0.1;

  const ultimas = db.cargas.slice(-8).reverse();
  return html`<div>
    <${Cab} titulo="Captura del día" sub="Sube el PDF del proveedor o pega su lista de precios, y carga los precios. No registra compras: esas salen del pedido." />

    ${listo && !rev ? html`<div class="siguiente">
      <div><b>Precios cargados</b><small>${listo.precios} precios al Historial${listo.nuevos ? ` · ${listo.nuevos} productos nuevos` : ''}</small></div>
      <div class="acciones">
        <button class="btn sec" onClick=${() => deshacer(listo.carga)}>Deshacer</button>
        <button class="btn" onClick=${() => ir('decisiones/comprar')}>Ver decisiones del día<${Icono} n="derecha" t=${16} /></button>
      </div>
    </div>` : null}

    <label class=${'subir' + (leyendo ? ' ocupado' : '') + (rev ? ' chico' : '')}>
      <input type="file" accept="application/pdf,.pdf" onChange=${(e) => { abrir(e.target.files[0]); e.target.value = ''; }} />
      <span class="icono"><${Icono} n="subir" t=${24} /></span>
      <span>${leyendo ? 'Leyendo el PDF…' : pdf && !pegado ? `Cambiar PDF (${archivo})` : 'Elegir el PDF del proveedor'}</span>
    </label>
    <div class="captura-pegar">
      <span class="nota">${pegado ? 'Estás revisando una lista pegada.' : '¿La lista llegó por WhatsApp, correo o Excel?'}</span>
      <${BotonPegar} db=${db} modo="precios" texto=${pegado ? 'Pegar otra lista' : 'Pegar lista de precios'} titulo="Pegar la lista de precios del proveedor" boton="Revisar en la captura" onListo=${pegar} />
    </div>

    ${rev ? html`
      <div class="tarjeta">
        <div class="rejilla3">
          <${Campo} t="Fecha de la lista"><input type="date" value=${fecha} onInput=${(e) => setFecha(e.target.value)} /><//>
          <${Campo} t="Folio"><input value=${folio} onInput=${(e) => setFolio(e.target.value)} /><//>
          ${pegado ? html`<${Campo} t="Origen"><input value="Lista pegada" disabled /><//>` : html`<${Campo} t="Subtotal del PDF (para cuadrar)"><${NumInput} value=${subtotal} onInput=${setSubtotal} /><//>`}
        </div>
      </div>

      <${Chips} items=${[
        { t: 'Precios listos para cargar', v: carga.precios.length, c: 'verde' },
        { t: 'Productos nuevos', v: rev.resumen.nuevos, c: rev.resumen.nuevos ? 'azul' : '' },
        { t: incluirDudosos ? 'Dudosos (se cargan)' : 'Dudosos (no se cargan)', v: rev.resumen.dudosos, c: rev.resumen.dudosos ? 'ambar' : '' },
        ...(pegado ? [] : [{ t: cuadra === null ? 'Sin subtotal para cuadrar' : cuadra ? 'Cuadra con el PDF' : 'No cuadra con el PDF', v: cuadra === null ? '—' : cuadra ? 'Sí' : fmt.money(dif), c: cuadra === null ? 'gris' : cuadra ? 'verde' : 'rojo' }]),
      ]} />
      <p class="nota">${rev.resumen.yaCargados} ya estaban cargados · ${rev.resumen.ignoradas} ignorados o inválidos${pegado ? '' : ` · importe de la lista ${fmt.money(rev.resumen.importeLista)}`}</p>
      ${!fecha ? html`<div class="aviso rojo">Captura la fecha de la lista.</div>`
        : cuadra === false ? html`<div class="aviso rojo">La suma de los renglones no da el subtotal del PDF. Puede faltar un renglón: revisa antes de cargar.</div>`
        : rev.resumen.dudosos ? html`<div class="aviso ambar">Revisa los precios dudosos: cambiaron más de ${fmt.pct(db.config.alerta_salto, 0)} contra el último registrado.</div>`
        : carga.precios.length === 0 && rev.resumen.yaCargados ? html`<div class="aviso gris">Esta lista ya está cargada en el Historial: no hay nada nuevo.</div>` : null}

      ${rev.nuevos.length ? html`<div class="tarjeta">
        <h3>Productos nuevos (no están en el Catálogo)</h3>
        <p class="nota">Revisa la categoría y la marca sugeridas. Los marcados se dan de alta al cargar; los demás no se cargan.</p>
        <div class="tabla-wrap"><table class="tabla editable">
          <thead><tr><th>Alta</th><th>SKU</th><th>Producto</th><th>Categoría</th><th>Marca</th><th>ml</th></tr></thead>
          <tbody>${rev.nuevos.map((n) => { const a = altaDe(n); return html`<tr key=${n.sku}>
            <td data-l="Alta"><input type="checkbox" checked=${a.alta} onChange=${(e) => setAlta(n.sku, { alta: e.target.checked })} /></td>
            <td data-l="SKU" class="mono">${n.sku}</td>
            <td data-l="Producto"><input value=${a.producto} onInput=${(e) => setAlta(n.sku, { producto: e.target.value })} /></td>
            <td data-l="Categoría"><select value=${a.categoria} onChange=${(e) => setAlta(n.sku, { categoria: e.target.value })}>${db.categorias.map((c) => html`<option value=${c.nombre} selected=${c.nombre === a.categoria}>${c.nombre}</option>`)}</select></td>
            <td data-l="Marca"><input value=${a.marca} onInput=${(e) => setAlta(n.sku, { marca: e.target.value })} /></td>
            <td data-l="ml"><${NumInput} value=${a.presentacion_ml} onInput=${(v) => setAlta(n.sku, { presentacion_ml: v })} /></td>
          </tr>`; })}</tbody>
        </table></div>
      </div>` : null}

      <div class="barra-accion">
        <button class="btn" disabled=${!fecha || !carga.precios.length || cargando} onClick=${cargar}>${cargando ? 'Cargando…' : `Cargar ${carga.precios.length} precios`}</button>
        <button class="btn sec" onClick=${() => setPdf(null)}>Limpiar captura</button>
      </div>
      ${porRevisar.length ? html`<${Filtro} valor=${vistaReal} onCambio=${setVista}
        opciones=${[{ v: 'revisar', t: `Por revisar (${porRevisar.length})` }, { v: 'todos', t: `Todos (${rev.filas.length})` }]} />` : null}
      <${Tabla} cols=${cols} filas=${vistaReal === 'revisar' ? porRevisar : rev.filas} />
    ` : null}

    <h3 class="sec-t">Últimas cargas</h3>
    <${Tabla} filas=${ultimas} clave=${(c) => c.id} vacio="Aún no hay cargas."
      cols=${[
        { k: 'fecha', t: 'Fecha', f: 'fecha' }, { k: 'folio', t: 'Folio', principal: true }, { k: 'archivo', t: 'Archivo' },
        { k: 'n_precios', t: 'Precios', f: 'num' },
        { k: 'id', t: '', sort: false, f: (v, c) => html`<button class="btn mini sec" onClick=${(e) => { e.stopPropagation(); deshacer(c); }}>Deshacer</button>` },
      ]} />
  </div>`;
}
