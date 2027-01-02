// Configuración de Wansoft para el control por peso: qué items del menú se cuentan y la receta de cada bebida.
// La lógica está en js/wansoft.js; los datos, en cp_wansoft_items y cp_wansoft_recetas.
import { html, useState, useMemo, fmt, Tabla, Chips, Cab, Campo, NumInput, Modal, Filtro, Icono, SelProducto, intentar, toast } from '../ui.js';
import { rpc, xlsx } from '../datos.js';
import { round } from '../calc.js';
import { SHOT_ML } from '../peso.js';
import { leerLibro, unirItems, faltaEn, sugeridor } from '../wansoft.js';
import { deCliente, cfgDeCliente, dbDeCliente } from '../ubicaciones.js';
import { useCliente, CampoCliente } from './ubicacion-ui.js';

export const n1 = (v) => { const x = round(v, 1); return fmt.num(x, Number.isInteger(x) ? 0 : 1); };
export const shotCfg = (cfg) => (cfg.shot_ml > 0 ? cfg.shot_ml : SHOT_ML);
const nombreProd = (db, sku) => (db.productos.find((p) => p.sku === sku) || {}).producto || sku;
// cliente null: la base aún no separa clientes y su función no conoce ese dato.
const guardarItems = (items, cliente) => rpc('cp_wansoft_guardar', { ...(cliente ? { p_cliente: cliente } : {}), p_items: items.map(({ clave, nombre, grupo, contar, receta }) => ({ clave, nombre, grupo, contar, ...(receta ? { receta } : {}) })) });

/** Aviso cuando la base aún no tiene las tablas de Wansoft. */
export const SinWansoft = ({ titulo }) => html`<div><${Cab} titulo=${titulo} />
  <div class="aviso ambar">Falta preparar la base para los items y recetas de Wansoft. Hay que aplicar la actualización
    <span class="mono">migraciones/2026-12-28_items_y_recetas_wansoft.sql</span> en Supabase y recargar esta página. Si ya se aplicó y el aviso sigue, vuelve a ejecutar el archivo completo: también da el permiso de acceso.</div></div>`;

// El reporte abierto se conserva al cambiar de pestaña (no se guarda en la base ni en el equipo).
// Es de un cliente: al cambiar de cliente deja de verse, para no guardarle a uno los items de otro.
let abierto = null;
export function useReporte(cliente) {
  const [, setR] = useState(abierto);
  return [abierto && abierto.cliente === cliente ? abierto.r : null, (r) => { abierto = { r, cliente }; setR(abierto); }];
}

/** Botón para elegir el Excel de Wansoft. onListo recibe { archivo, sucursal, desde, hasta, items }. */
export function SubirReporte({ onListo, chico, t = 'Elegir el reporte de Wansoft (.xlsx)' }) {
  const [leyendo, setLeyendo] = useState(false);
  const leer = async (archivo) => {
    if (!archivo) return;
    setLeyendo(true);
    const r = await intentar(async () => {
      const X = await xlsx();
      const wb = X.read(await archivo.arrayBuffer());
      const x = leerLibro(wb.SheetNames.map((n) => X.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: null })));
      if (!x) throw new Error('Ese archivo no trae "Ventas por platillo / artículo". Descarga de Wansoft el reporte Ventas por sucursal en Excel.');
      return x;
    });
    setLeyendo(false);
    if (r) onListo({ ...r, archivo: archivo.name });
  };
  return html`<label class=${'subir' + (leyendo ? ' ocupado' : '') + (chico ? ' chico' : '')}>
    <input type="file" accept=".xlsx,.xls" onChange=${(e) => { leer(e.target.files[0]); e.target.value = ''; }} />
    <span class="icono"><${Icono} n="subir" t=${chico ? 18 : 24} /></span><span>${leyendo ? 'Leyendo el reporte…' : t}</span></label>`;
}

export const periodo = (r) => [r.sucursal, r.desde && `del ${fmt.fecha(r.desde)} al ${fmt.fecha(r.hasta)}`].filter(Boolean).join(', ');
const textoReceta = (db, x) => x.receta.map((r) => `${nombreProd(db, r.sku)} (${r.ml ? `${n1(r.ml)} ml` : '1 shot'})`).join(' + ');
const Estado = ({ x }) => { const f = faltaEn(x); return html`<span class=${'badge ' + (f ? 'ambar' : x.contar ? 'verde' : 'gris')}>${f === 'decidir' ? 'Por decidir' : f === 'receta' ? 'Falta receta' : x.contar ? 'Se cuenta' : 'No se cuenta'}</span>`; };

/** Receta de un item: qué productos se descuentan y cuántos ml de cada uno por venta. */
export function EditorItem({ x, cliente, db: todo, cfg, sugerir, onCerrar, recargar }) {
  const db = useMemo(() => dbDeCliente(todo, cliente), [todo, cliente]);
  const shot = shotCfg(cfg);
  const inicial = () => {
    if (x.receta.length) return x.receta;
    const s = sugerir(x);
    return [s ? { sku: s.sku, ml: s.doble ? 2 * shot : null } : { sku: null, ml: null }];
  };
  const [filas, setFilas] = useState(() => inicial().map((r, i) => ({ ...r, id: i })));
  const [guardando, setGuardando] = useState(false);
  const cambia = (id, c) => setFilas((fs) => fs.map((f) => (f.id === id ? { ...f, ...c } : f)));
  const enviar = async (cambios, ok) => {
    setGuardando(true);
    const r = await intentar(() => guardarItems([{ ...x, receta: undefined, ...cambios }], cliente), ok);
    if (r !== undefined) await recargar(['wansoft']);
    setGuardando(false);
    if (r !== undefined) onCerrar();
  };
  const guardar = () => {
    const receta = filas.filter((f) => f.sku).map(({ sku, ml }) => ({ sku, ml }));
    if (!receta.length) return toast('Elige al menos un producto del Catálogo.', 'error');
    if (new Set(receta.map((r) => r.sku)).size < receta.length) return toast('Un producto está repetido: déjalo una vez con sus ml sumados.', 'error');
    if (receta.some((r) => r.ml !== null && !(r.ml > 0 && r.ml <= 1000))) return toast('Los ml deben estar entre 1 y 1,000.', 'error');
    return enviar({ contar: true, receta }, 'Receta guardada');
  };
  return html`<${Modal} titulo=${x.nombre} ayuda="Escribe solo los licores que se sirven de una botella en barra, con los ml que lleva cada venta. Los refrescos y jugos no se anotan." onCerrar=${onCerrar} ancho="640px">
    <p class="nota">${x.grupo || 'Sin grupo'} · clave <span class="mono">${x.clave}</span></p>
    ${filas.map((f) => html`<div class="receta-fila" key=${f.id}>
      <${SelProducto} productos=${db.productos} value=${f.sku} onChange=${(sku) => cambia(f.id, { sku })} placeholder="Producto del Catálogo…" />
      <${Campo} t="ml por venta"><${NumInput} value=${f.ml} onInput=${(ml) => cambia(f.id, { ml })} placeholder=${`${n1(shot)} (1 shot)`} /><//>
      <button class="x" title="Quitar este producto" aria-label="Quitar este producto" onClick=${() => setFilas(filas.filter((y) => y.id !== f.id))}>×</button></div>`)}
    <button class="enlace" onClick=${() => setFilas([...filas, { id: Math.max(-1, ...filas.map((f) => f.id)) + 1, sku: null, ml: null }])}>+ Otro licor</button>
    <div class="barra-accion"><button class="btn" data-foco=${filas[0] && filas[0].sku ? true : null} disabled=${guardando} onClick=${guardar}>Guardar receta</button>
      <button class="btn sec" disabled=${guardando} onClick=${() => enviar({ contar: false }, 'No se contará')}>No contar este item</button>
      <button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
  <//>`;
}

/** Lista de coincidencias completas con el Catálogo, para aceptarlas juntas (1 shot por venta). */
function Sugerencias({ lista, cliente, db, cfg, onCerrar, recargar }) {
  const [filas, setFilas] = useState(lista);
  const [guardando, setGuardando] = useState(false);
  const aceptar = async () => {
    setGuardando(true);
    const r = await intentar(() => guardarItems(filas.map(({ x, s }) => ({ ...x, contar: true, receta: [{ sku: s.sku, ml: s.doble ? 2 * shotCfg(cfg) : null }] })), cliente), `${filas.length} recetas guardadas`);
    if (r !== undefined) await recargar(['wansoft']);
    setGuardando(false);
    if (r !== undefined) onCerrar();
  };
  return html`<${Modal} titulo="Copas reconocidas" ayuda=${`Cada venta descuenta un shot de ${n1(shotCfg(cfg))} ml (dos si dice doble). Quita con la × las que no correspondan.`} onCerrar=${onCerrar} ancho="720px">
    <div class="pegar-lista">${filas.map(({ x, s }) => html`<div class="corte-linea" key=${x.clave}><span>${x.nombre}</span><span class="tenue">${nombreProd(db, s.sku)}</span>
      <button class="x" title="Quitar" aria-label=${`Quitar ${x.nombre}`} onClick=${() => setFilas(filas.filter((f) => f.x.clave !== x.clave))}>×</button></div>`)}</div>
    <div class="barra-accion"><button class="btn" disabled=${guardando || !filas.length} onClick=${aceptar}>Aceptar (${filas.length})</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
  <//>`;
}

export const useSugeridor = (db, cliente) => useMemo(() => sugeridor(dbDeCliente(db, cliente).productos, (db.botellas_peso || []).filter((b) => b.estado === 'En barra').map((b) => b.sku)), [db.productos, db.guia_productos, db.botellas_peso, cliente]);

// ---------- Items ----------
function WansoftItems_({ db, recargar }) {
  const [cliente, setCliente] = useCliente(db), cfg = cfgDeCliente(db, cliente);
  const [reporte, setReporte] = useReporte(cliente);
  const guardados = useMemo(() => [deCliente(db.wansoft_items, cliente), deCliente(db.wansoft_recetas, cliente)], [db.wansoft_items, db.wansoft_recetas, cliente]);
  const [tipo, setTipo] = useState('licor');
  const [estado, setEstado] = useState('todos');
  const [grupo, setGrupo] = useState('');
  const [busca, setBusca] = useState('');
  const [editar, setEditar] = useState(null);
  const [verSug, setVerSug] = useState(false);
  const sugerir = useSugeridor(db, cliente);
  const items = useMemo(() => unirItems(reporte ? reporte.items : [], ...guardados), [reporte, guardados]);
  const sugeridas = useMemo(() => items.filter((x) => faltaEn(x)).map((x) => ({ x, s: sugerir(x) })).filter((y) => y.s && y.s.seguro), [items, sugerir]);
  const deTipo = items.filter((x) => (tipo === 'todos' || x.tipo === tipo || (tipo === 'licor' && x.contar)));
  const grupos = [...new Set(deTipo.map((x) => x.grupo || ''))].sort((a, b) => a.localeCompare(b, 'es'));
  const enEstado = { todos: () => true, faltan: (x) => faltaEn(x), si: (x) => x.contar && !faltaEn(x), no: (x) => x.contar === false };
  const q = busca.trim().toLowerCase();
  const base = deTipo.filter((x) => (!grupo || (x.grupo || '') === grupo) && (!q || `${x.nombre} ${x.clave}`.toLowerCase().includes(q)));
  const vista = base.filter(enEstado[estado]);

  const cargar = async (r) => {
    setReporte(r);
    const nuevos = unirItems(r.items, ...guardados).filter((x) => x.cantidad !== null && !x.guardado);
    if (!nuevos.length) return toast('Reporte leído: no trae items nuevos');
    const ok = await intentar(() => guardarItems(nuevos.map((x) => ({ ...x, receta: undefined })), cliente), `${nuevos.length} items nuevos`);
    if (ok !== undefined) await recargar(['wansoft']);
  };
  const decidir = async (xs, contar, ok) => {
    const r = await intentar(() => guardarItems(xs.map((x) => ({ ...x, contar, receta: undefined })), cliente), ok);
    if (r !== undefined) await recargar(['wansoft']);
  };
  const cols = [
    { k: 'nombre', t: 'Item', principal: true }, { k: 'grupo', t: 'Grupo' },
    ...(reporte ? [{ k: 'cantidad', t: 'Vendidos', f: 'cant' }] : []),
    { k: 'receta', t: 'Se descuenta', v: (x) => textoReceta(db, x) },
    { k: 'contar', t: 'Estado', v: (x) => faltaEn(x) || String(x.contar), f: (v, x) => html`<${Estado} x=${x} />` },
    { k: 'accion', t: '', v: () => '', f: (v, x) => (x.contar === false
      ? html`<button class="btn mini sec" onClick=${(e) => { e.stopPropagation(); setEditar(x); }}>Contar</button>`
      : html`<button class="btn mini sec" onClick=${(e) => { e.stopPropagation(); decidir([x], false, 'No se contará'); }}>No contar</button>`) },
  ];
  return html`<div>
    <${Cab} titulo="Items de Wansoft" ayuda="Elige qué bebidas del menú se descuentan de las botellas en barra. Al subir el reporte, la página guarda los items nuevos. Las copas, cocteles y vinos por copa quedan por decidir. La comida, los refrescos, la cerveza y las botellas completas empiezan sin contarse, porque no salen de una botella que se pesa; si alguno sí, usa Contar. No se guardan ventas ni importes, solo la clave, el nombre y el grupo." />
    <${CampoCliente} db=${db} value=${cliente} onChange=${(c) => { setCliente(c); setGrupo(''); }} />
    <${SubirReporte} onListo=${cargar} chico=${items.length > 0} t=${reporte ? `Cambiar reporte (${periodo(reporte)})` : undefined} />
    ${items.length ? html`
      ${sugeridas.length ? html`<div class="aviso">${sugeridas.length === 1 ? 'Reconocí 1 copa' : `Reconocí ${sugeridas.length} copas`} que ya están en tu Catálogo. <button class="enlace" onClick=${() => setVerSug(true)}>Revisar y aceptar</button></div>` : null}
      <${Chips} items=${[
        { v: items.filter((x) => faltaEn(x)).length, t: 'por decidir o sin receta', c: items.some((x) => faltaEn(x)) ? 'ambar' : '', onClick: () => { setTipo('todos'); setGrupo(''); setBusca(''); setEstado('faltan'); } },
        { v: items.filter((x) => x.contar && !faltaEn(x)).length, t: 'se cuentan', onClick: () => { setTipo('todos'); setGrupo(''); setBusca(''); setEstado('si'); } },
        { v: items.filter((x) => x.contar === false).length, t: 'no se cuentan' }]} />
      <${Filtro} valor=${tipo} onCambio=${(v) => { setTipo(v); setGrupo(''); }} opciones=${[{ v: 'licor', t: 'Con licor' }, { v: 'bebida', t: 'Otras bebidas' }, { v: 'todos', t: 'Todo el menú' }]} />
      <div class="items-filtros">
        <${Campo} t="Buscar"><input value=${busca} onInput=${(e) => setBusca(e.target.value)} placeholder="Nombre o clave" /><//>
        <${Campo} t="Grupo"><select value=${grupo} onChange=${(e) => setGrupo(e.target.value)}><option value="">Todos</option>${grupos.filter(Boolean).map((g) => html`<option value=${g} selected=${g === grupo}>${g}</option>`)}</select><//>
        <${Campo} t="Estado"><select value=${estado} onChange=${(e) => setEstado(e.target.value)}>${[['todos', 'Todos'], ['faltan', 'Por decidir o sin receta'], ['si', 'Se cuentan'], ['no', 'No se cuentan']].map(([v, t]) => html`<option value=${v} selected=${v === estado}>${t}</option>`)}</select><//>
        ${(grupo || estado === 'faltan') && vista.some((x) => x.contar !== false) ? html`<button class="btn sec" onClick=${() => decidir(vista.filter((x) => x.contar !== false), false, 'No se contarán')}>No contar estos ${vista.filter((x) => x.contar !== false).length}</button>` : null}
      </div>
      <${Tabla} cols=${cols} filas=${vista} clave=${(x) => x.clave} onFila=${setEditar} vacio="Ningún item con estos filtros." />`
    : html`<div class="vacio">Sube un reporte de Ventas por sucursal para traer el menú.</div>`}
    ${editar ? html`<${EditorItem} x=${editar} cliente=${cliente} db=${db} cfg=${cfg} sugerir=${sugerir} recargar=${recargar} onCerrar=${() => setEditar(null)} />` : null}
    ${verSug ? html`<${Sugerencias} lista=${sugeridas} cliente=${cliente} db=${db} cfg=${cfg} recargar=${recargar} onCerrar=${() => setVerSug(false)} />` : null}
  </div>`;
}

// ---------- Recetas ----------
function Recetas_({ db, recargar, ir }) {
  const [cliente, setCliente] = useCliente(db), cfg = cfgDeCliente(db, cliente);
  const [reporte] = useReporte(cliente);
  const guardados = useMemo(() => [deCliente(db.wansoft_items, cliente), deCliente(db.wansoft_recetas, cliente)], [db.wansoft_items, db.wansoft_recetas, cliente]);
  const [ver, setVer] = useState('listas');
  const [busca, setBusca] = useState('');
  const [editar, setEditar] = useState(null);
  const sugerir = useSugeridor(db, cliente);
  const items = useMemo(() => unirItems(reporte ? reporte.items : [], ...guardados).filter((x) => x.contar !== false), [reporte, guardados]);
  const faltan = items.filter((x) => faltaEn(x)), listas = items.filter((x) => !faltaEn(x));
  const q = busca.trim().toLowerCase();
  const vista = (ver === 'faltan' ? faltan : listas).filter((x) => !q || `${x.nombre} ${textoReceta(db, x)}`.toLowerCase().includes(q));
  return html`<div>
    <${Cab} titulo="Recetas" ayuda="Qué licores y cuántos ml lleva cada bebida. Por cada venta en Wansoft se descuentan estos ml de la botella en barra. Una copa sencilla lleva un producto; un coctel puede llevar varios. Si dejas vacíos los ml, se toma un shot del tamaño configurado en la botella." />
    <${CampoCliente} db=${db} value=${cliente} onChange=${setCliente} />
    ${!items.length ? html`<div class="vacio">Todavía no hay bebidas que se cuenten. <button class="enlace" onClick=${() => ir('peso-items')}>Sube el reporte en Items de Wansoft</button>.</div>` : html`
      <${Filtro} valor=${ver} onCambio=${setVer} opciones=${[{ v: 'listas', t: `Con receta (${listas.length})` }, { v: 'faltan', t: `Sin receta (${faltan.length})` }]} />
      <div class="items-filtros"><${Campo} t="Buscar"><input value=${busca} onInput=${(e) => setBusca(e.target.value)} placeholder="Bebida o licor" /><//></div>
      <${Tabla} filas=${vista} clave=${(x) => x.clave} onFila=${setEditar} vacio=${ver === 'faltan' ? 'Todas las bebidas que se cuentan tienen receta.' : 'Ninguna bebida con receta.'} cols=${[
        { k: 'nombre', t: 'Bebida', principal: true }, { k: 'grupo', t: 'Grupo' },
        { k: 'receta', t: 'Licores por venta', v: (x) => textoReceta(db, x), f: (v) => v || html`<span class="badge ambar">Falta receta</span>` },
        ...(reporte ? [{ k: 'cantidad', t: 'Vendidos', f: 'cant' }] : [])]} />`}
    ${editar ? html`<${EditorItem} x=${editar} cliente=${cliente} db=${db} cfg=${cfg} sugerir=${sugerir} recargar=${recargar} onCerrar=${() => setEditar(null)} />` : null}
  </div>`;
}

export const WansoftItems = (props) => (props.db.wansoft_items && props.db.wansoft_recetas ? html`<${WansoftItems_} ...${props} />` : html`<${SinWansoft} titulo="Items de Wansoft" />`);
export const Recetas = (props) => (props.db.wansoft_items && props.db.wansoft_recetas ? html`<${Recetas_} ...${props} />` : html`<${SinWansoft} titulo="Recetas" />`);
