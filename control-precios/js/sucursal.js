// Barra para la gente de una sucursal, con los mismos dos tipos de usuario que Cocina.
// Administrador: control por peso, existencias y conteo, traspasos y usuarios de su sucursal. Operador: solo captura.
// La base entrega los datos ya filtrados y sin costos (cp_suc_cargar); no tienen permiso de leer ninguna tabla. Al operador
// ni siquiera le manda existencias, pesajes ni ventas: no poner aquí nada que revele cuánto debería haber.
import { html, useState, useEffect, useMemo, useRef, fmt, Toasts, toast, Logo, Icono, Confirmaciones, TemaSwitch, BotonPanel, Pestanas, Tabla, Chips, Cab, Campo, NumInput, Modal, Filtro, intentar, confirmar } from './ui.js';
import { sb, rpc, enSucursal } from './datos.js';
import { cuentaRecepcion, capturasDe } from './ubicaciones.js';
import { codigoLegible } from './barras.js';
import { buscarCodigo, CampoEscaneo, pitido } from './vistas/inventario.js';
import { PesoBotellas, PesoPesar, PesoAlta, ES_ETIQUETA } from './vistas/peso.js';
import { PesoCorte } from './vistas/peso-corte.js';
import { Usuarios, apiUsuarios, MiClave, cambiarClavePropia } from './usuarios.js';

const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// ---------- Existencias y conteo ----------
function Existencias({ db, ub, recargar }) {
  const llave = 'cp_suc_conteo_' + ub;
  const [contando, setContando] = useState(() => { try { return JSON.parse(localStorage.getItem(llave)); } catch { return null; } }); // { cont: { sku: n }, series: [] }
  const [busca, setBusca] = useState(''), [ver, setVer] = useState('hay'), [ocupado, setOcupado] = useState(false);
  const guardar = (c) => { setContando(c); try { if (c) localStorage.setItem(llave, JSON.stringify(c)); else localStorage.removeItem(llave); } catch { /* sigue en memoria */ } };
  const hay = useMemo(() => new Map(db.existencias.map((x) => [x.sku, x.cantidad])), [db.existencias]);
  const cont = contando ? contando.cont : {}, q = norm(busca);
  const filas = db.productos.filter((p) => (q ? norm(`${p.sku} ${p.producto}`).includes(q) : ver === 'todos' || hay.get(p.sku) || cont[p.sku] !== undefined))
    .map((p) => ({ ...p, hay: hay.get(p.sku) || 0, contado: cont[p.sku] ?? null }));
  const contados = Object.keys(cont), dif = contados.filter((s) => cont[s] !== (hay.get(s) || 0));
  const poner = (sku, n) => { const c = { ...cont }; if (n === null) delete c[sku]; else c[sku] = n; guardar({ ...contando, cont: c }); };
  const leer = (codigo) => {
    const r = buscarCodigo(db, codigo);
    if (!r) { pitido(false); return toast('Ese código no está en el Catálogo.', 'error'); }
    if (r.unidad && r.unidad.estado !== 'en_almacen') { pitido(false); return toast('Esa botella no figura en el almacén de esta sucursal. Sepárala y avisa a un administrador.', 'error'); }
    if (r.unidad && contando.series.includes(r.unidad.serie)) { pitido(false); return toast('Esa botella ya la contaste.', 'error'); }
    pitido(true);
    guardar({ cont: { ...cont, [r.p.sku]: (cont[r.p.sku] || 0) + r.unidades }, series: r.unidad ? [...contando.series, r.unidad.serie] : contando.series });
    toast(`${r.p.producto}: ${fmt.cant((cont[r.p.sku] || 0) + r.unidades)}`);
  };
  const aplicar = async () => {
    if (!contados.length) return toast('Todavía no cuentas ningún producto.', 'error');
    if (contados.some((s) => !(cont[s] >= 0))) return toast('Las cantidades no pueden ser negativas.', 'error');
    if (!(await confirmar(dif.length ? `Se ajustarán ${dif.length} de ${contados.length} productos contados. Lo que no contaste se queda igual.` : `Los ${contados.length} productos contados coinciden: no se cambia nada.`, { titulo: 'Aplicar conteo', ok: 'Aplicar' }))) return;
    setOcupado(true);
    const n = await intentar(() => rpc('cp_suc_contar', { p_ubicacion: ub, p: contados.map((sku) => ({ sku, contado: cont[sku], sistema: hay.get(sku) || 0 })) }));
    if (n !== undefined) { toast(n ? `Conteo aplicado: ${n} ${n === 1 ? 'ajuste' : 'ajustes'}` : 'El conteo coincide'); guardar(null); }
    await recargar(); setOcupado(false);
  };
  const capturas = capturasDe(db, 'conteo');
  const traer = () => guardar({ cont: { ...cont, ...Object.fromEntries([...capturas].map(([s, c]) => [s, Number(c.valor)])) }, series: contando ? contando.series : [] });
  const cancelar = async () => { if (!contados.length || (await confirmar('Se borra lo que llevas contado. La existencia no cambia.', { titulo: 'Cancelar conteo', ok: 'Borrar conteo', peligro: true }))) guardar(null); };
  return html`<div><${Cab} titulo="Existencias" sub="Botellas cerradas que hay en esta sucursal.">${contando ? null : html`<button class="btn" onClick=${() => guardar({ cont: {}, series: [] })}>Contar</button>`}<//>
    ${capturas.size && [...capturas].some(([s, c]) => cont[s] !== Number(c.valor)) ? html`<div class="aviso">Hay ${capturas.size} ${capturas.size === 1 ? 'producto contado' : 'productos contados'} por el operador. <button class="enlace" onClick=${traer}>Revisar contra la existencia</button></div>` : null}
    ${contando ? html`<${CampoEscaneo} onCodigo=${leer} placeholder="Escanea cada botella, o escribe la cantidad en la tabla" />` : null}
    <div class="items-filtros"><${Campo} t="Buscar"><input value=${busca} onInput=${(e) => setBusca(e.target.value)} placeholder="Producto o SKU" /><//></div>
    <${Filtro} valor=${ver} onCambio=${setVer} opciones=${[{ v: 'hay', t: 'Con existencia' }, { v: 'todos', t: 'Todo el catálogo' }]} />
    <${Tabla} filas=${filas} clave=${(x) => x.sku} vacio="No hay botellas registradas en esta sucursal." cols=${[{ k: 'producto', t: 'Producto', principal: true }, { k: 'categoria', t: 'Categoría' }, { k: 'hay', t: 'Hay', f: 'cant' },
      ...(contando ? [{ k: 'contado', t: 'Contado', sort: false, f: (v, x) => html`<span class="inv-celda"><${NumInput} value=${v} onInput=${(n) => poner(x.sku, n)} /></span>` },
        { k: 'dif', t: 'Diferencia', v: (x) => (x.contado === null ? null : x.contado - x.hay), f: (v) => (v ? html`<b class=${v < 0 ? 'neg' : 'pos'}>${v > 0 ? '+' : ''}${fmt.cant(v)}</b>` : v === 0 ? 'Igual' : '') }] : [])]} />
    ${contando ? html`<div class="barra-accion"><button class="btn" disabled=${ocupado} onClick=${aplicar}>Aplicar conteo (${contados.length})</button><button class="btn sec" onClick=${cancelar}>Cancelar conteo</button></div>` : null}</div>`;
}

// ---------- Traspasos por recibir ----------
function Recibir({ db, t, onCerrar, recargar }) {
  const [rec, setRec] = useState({}), [llegaron, setLlegaron] = useState(() => new Set()), [nota, setNota] = useState(''), [ocupado, setOcupado] = useState(false);
  const nom = (sku) => (db.productos.find((p) => p.sku === sku) || {}).producto || sku;
  const cuenta = cuentaRecepcion(t.items, t.unidades, llegaron, rec), porId = new Map(cuenta.renglones.map((r) => [r.id, r]));
  const serie = (id) => (db.unidades.find((u) => u.id === id) || {});
  const alternar = (id) => setLlegaron((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const leer = (c) => {
    const r = buscarCodigo(db, c), x = r && r.unidad && t.unidades.find((u) => u.unidad_id === r.unidad.id);
    if (!x) { pitido(false); return toast('Esa botella no viene en este traspaso.', 'error'); }
    pitido(true); setLlegaron((s) => new Set(s).add(x.unidad_id));
  };
  const recibir = async () => {
    for (const r of cuenta.renglones) if (!(r.sinCodigo >= 0) || r.sinCodigo > r.enviadas - r.conCodigo) return toast('Revisa lo recibido: no puede ser más de lo enviado.', 'error');
    const partes = [cuenta.faltan > 0 && `Llegaron ${fmt.cant(cuenta.faltan)} botellas menos de las enviadas. Quedan anotadas como faltante.`, cuenta.extraviadas > 0 && `${fmt.num(cuenta.extraviadas)} con etiqueta no se marcaron y quedan como extraviadas.`].filter(Boolean);
    if (partes.length && !(await confirmar(partes.join(' '), { titulo: 'Recibir con faltante', ok: 'Recibir con faltante' }))) return;
    setOcupado(true);
    const r = await intentar(() => rpc('cp_recibir_traspaso', { p_id: t.id, p_recibidas: cuenta.renglones.map((x) => ({ item_id: x.id, cantidad: x.recibidas })), p_nota: nota.trim() || null, p_unidades_recibidas: t.unidades.length ? [...llegaron] : null }), 'Traspaso recibido');
    setOcupado(false);
    if (r) { onCerrar(); await recargar(); }
  };
  return html`<${Modal} titulo=${`Traspaso ${t.folio}`} onCerrar=${onCerrar} ancho="720px"><p class="nota">Viene de ${t.origen}, enviado el ${fmt.fecha(t.fecha)}.${t.nota ? ` ${t.nota}` : ''}</p>
    ${t.unidades.length ? html`<${CampoEscaneo} onCodigo=${leer} placeholder="Escanea las botellas con etiqueta que llegaron" />
      <div class="usr-subs">${t.unidades.map((u) => html`<label class="check"><input type="checkbox" checked=${llegaron.has(u.unidad_id)} onChange=${() => alternar(u.unidad_id)} /> <span>${nom(serie(u.unidad_id).sku)} <small class="mono tenue">${codigoLegible(serie(u.unidad_id).serie || '')}</small></span></label>`)}</div>` : null}
    <${Tabla} filas=${t.items} clave=${(i) => i.id} cols=${[{ k: 'producto', t: 'Producto', principal: true, v: (i) => nom(i.sku) }, { k: 'cantidad', t: 'Enviadas', f: 'cant' },
      { k: 'rec', t: t.unidades.length ? 'Llegaron sin etiqueta' : 'Llegaron', sort: false, f: (_v, i) => html`<span class="inv-celda"><${NumInput} value=${porId.get(i.id).sinCodigo} onInput=${(n) => setRec({ ...rec, [i.id]: n === null ? 0 : n })} /></span>` }]} />
    <${Campo} t="Nota (opcional)"><input value=${nota} onInput=${(e) => setNota(e.target.value)} placeholder="Ej. llegó una caja maltratada" /><//>
    <div class="barra-accion"><button class="btn" disabled=${ocupado} onClick=${recibir}>Recibir</button><button class="btn sec" onClick=${onCerrar}>Cerrar</button></div><//>`;
}
function Traspasos({ db, recargar }) {
  const [id, setId] = useState(null), t = db.traspasos.find((x) => x.id === id);
  return html`<div><${Cab} titulo="Traspasos por recibir" sub="Botellas que vienen en camino a esta sucursal." />
    <${Tabla} filas=${db.traspasos} clave=${(x) => x.id} onFila=${(x) => setId(x.id)} vacio="No viene ningún traspaso en camino." cols=${[{ k: 'folio', t: 'Folio', principal: true }, { k: 'origen', t: 'Viene de' }, { k: 'fecha', t: 'Enviado', f: 'fecha' },
      { k: 'n', t: 'Botellas', f: 'cant', v: (x) => x.items.reduce((a, i) => a + i.cantidad, 0) }, { k: 'nota', t: 'Nota' }]} />
    ${t ? html`<${Recibir} key=${t.id} db=${db} t=${t} recargar=${recargar} onCerrar=${() => setId(null)} />` : null}</div>`;
}

// ---------- Captura del operador ----------
// Cada número se guarda al salir de la celda. Un administrador lo compara después.
function useCapturas(db, ub, tipo) {
  const [vals, setVals] = useState(() => new Map([...capturasDe(db, tipo)].map(([k, c]) => [k, Number(c.valor)]))), ref = useRef(vals);
  const cola = useRef(Promise.resolve());
  useEffect(() => { const m = new Map([...capturasDe(db, tipo)].map(([k, c]) => [k, Number(c.valor)])); ref.current = m; setVals(m); }, [db.capturas]);
  const poner = (k, v) => { const m = new Map(ref.current); if (v === null) m.delete(k); else m.set(k, v); ref.current = m; setVals(m); };
  const guardar = (k, v) => {
    const antes = ref.current.has(k) ? ref.current.get(k) : null; if (v === antes) return;
    poner(k, v);
    cola.current = cola.current.then(async () => {
      const r = await intentar(async () => { await rpc('cp_suc_capturar', { p_ubicacion: ub, p_tipo: tipo, p_clave: k, p_valor: v }); return true; });
      if (r) { const i = db.capturas.findIndex((c) => c.tipo === tipo && c.clave === k); if (i >= 0) db.capturas.splice(i, 1); if (v !== null) db.capturas.push({ tipo, clave: k, valor: v }); } // para cuando vuelva a esta pantalla
      if (!r && ref.current.get(k) === (v === null ? undefined : v)) poner(k, antes); // no se guardó: vuelve a lo que hay en la base
    });
  };
  return [vals, guardar, ref];
}
function Celda({ valor, onGuardar, etiqueta, id }) {
  const [t, setT] = useState(valor ?? '');
  const visto = useRef(valor);
  useEffect(() => { if (visto.current !== valor) { visto.current = valor; setT(valor ?? ''); } }, [valor]);
  const salir = (e) => {
    const x = e.target.value.replace(/[,\s]/g, ''), n = x === '' ? null : Number(x);
    if (n !== null && !(n >= 0)) { setT(valor ?? ''); return toast('Escribe solo números.', 'error'); }
    onGuardar(n);
  };
  const tecla = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const xs = [...document.querySelectorAll('.cap-celda input')], s = xs[xs.indexOf(e.target) + 1]; if (s) { s.focus(); s.select(); } else e.target.blur(); };
  return html`<span class="cap-celda" id=${id}><input inputmode="decimal" aria-label=${etiqueta} value=${t} onInput=${(e) => setT(e.target.value)} onBlur=${salir} onKeyDown=${tecla} /></span>`;
}
function PesarOp({ db, ub, ir }) {
  const [vals, guardar] = useCapturas(db, ub, 'peso');
  const leer = (codigo) => {
    const x = buscarCodigo(db, codigo), b = x && db.botellas_peso.filter((y) => (x.unidad ? y.unidad_id === x.unidad.id : y.sku === x.p.sku));
    if (!b || !b.length) { pitido(false); return toast('No hay una botella en barra con ese código.', 'error'); }
    pitido(true); const d = b.find((y) => !vals.has(String(y.id))) || b[0];
    if (b.length > 1) toast(`Hay ${b.length} botellas iguales: revisa que sea la #${d.id}.`);
    setTimeout(() => { const el = document.querySelector(`#cap-${d.id} input`); if (el) { el.focus(); el.select(); } }, 50);
  };
  const listas = db.botellas_peso.filter((b) => vals.has(String(b.id))).length;
  return html`<div><${Cab} titulo="Pesar" sub=${`${listas} de ${db.botellas_peso.length} botellas pesadas. Se guarda solo.`} ayuda="Pon cada botella abierta en la báscula, como está, y escribe lo que marca en gramos. Si te equivocas, corrige el número. Un administrador revisa los pesos después." />
    ${db.botellas_peso.length ? html`<${CampoEscaneo} onCodigo=${leer} placeholder="Escanea la botella para ir a su peso" />` : null}
    <${Tabla} filas=${db.botellas_peso} clave=${(b) => b.id} vacio=${html`No hay botellas en barra. <button class="enlace" onClick=${() => ir('peso-alta')}>Da de alta una botella</button>.`} cols=${[{ k: 'producto', t: 'Botella', principal: true, v: (b) => `${b.producto || b.sku} · #${b.id}` },
      { k: 'peso', t: 'Peso en báscula (g)', sort: false, f: (_v, b) => html`<${Celda} id=${'cap-' + b.id} etiqueta=${`Peso de ${b.producto || b.sku} #${b.id}`} valor=${vals.get(String(b.id)) ?? null} onGuardar=${(n) => guardar(String(b.id), n)} />` }]} /></div>`;
}
function ContarOp({ db, ub }) {
  const [vals, guardar, ref] = useCapturas(db, ub, 'conteo'), [busca, setBusca] = useState(''), [ver, setVer] = useState('todos');
  const llave = 'cp_suc_series_' + ub, series = useRef(null);
  if (!series.current) { try { series.current = JSON.parse(localStorage.getItem(llave)) || {}; } catch { series.current = {}; } }
  const q = norm(busca), filas = db.productos.filter((p) => (ver === 'todos' || vals.has(p.sku)) && (!q || norm(`${p.sku} ${p.producto} ${p.categoria}`).includes(q)));
  const poner = (sku, n) => { if (n === null) { delete series.current[sku]; anotar(); } guardar(sku, n); };
  const anotar = () => { try { localStorage.setItem(llave, JSON.stringify(series.current)); } catch { /* sigue en memoria */ } };
  const leer = async (codigo) => {
    const c = codigo.trim();
    let r = buscarCodigo(db, c);
    if (!r && ES_ETIQUETA.test(c)) { try { await db.etiqueta(c); } catch (e) { return toast(e.message, 'error'); } r = buscarCodigo(db, c); }
    if (!r) { pitido(false); return toast(ES_ETIQUETA.test(c) ? 'Esa etiqueta no es de esta sucursal. Sepárala y avisa a un administrador.' : 'Ese código no está en el Catálogo.', 'error'); }
    if (r.unidad && r.unidad.estado !== 'en_almacen') { pitido(false); return toast('Esa botella no figura en el almacén. Sepárala y avisa a un administrador.', 'error'); }
    const sku = r.p.sku; if (!ref.current.has(sku)) delete series.current[sku]; // el conteo anterior ya se revisó: empieza de cero
    const mias = series.current[sku] || [];
    if (r.unidad && mias.includes(r.unidad.serie)) { pitido(false); return toast('Esa botella ya la contaste.', 'error'); }
    if (r.unidad) { series.current[sku] = [...mias, r.unidad.serie]; anotar(); }
    const n = (ref.current.get(sku) || 0) + r.unidades; pitido(true); guardar(sku, n); toast(`${r.p.producto}: ${fmt.cant(n)}`);
  };
  return html`<div><${Cab} titulo="Contar" sub=${`${vals.size} ${vals.size === 1 ? 'producto contado' : 'productos contados'}. Se guarda solo.`} ayuda="Cuenta las botellas cerradas. Escanéalas una por una o escribe la cantidad. Si de un producto no hay ninguna, escribe 0. Un administrador revisa el conteo después." />
    <${CampoEscaneo} onCodigo=${leer} placeholder="Escanea cada botella" />
    <div class="items-filtros"><${Campo} t="Buscar"><input value=${busca} onInput=${(e) => setBusca(e.target.value)} placeholder="Producto, categoría o SKU" /><//></div>
    <${Filtro} valor=${ver} onCambio=${setVer} opciones=${[{ v: 'todos', t: 'Todos' }, { v: 'contados', t: `Contados (${vals.size})` }]} />
    <${Tabla} filas=${filas} clave=${(p) => p.sku} vacio=${ver === 'contados' ? 'Todavía no cuentas nada.' : 'Ningún producto con ese nombre.'} cols=${[{ k: 'producto', t: 'Producto', principal: true }, { k: 'categoria', t: 'Categoría' },
      { k: 'contado', t: 'Botellas', sort: false, f: (_v, p) => html`<${Celda} etiqueta=${`Botellas de ${p.producto}`} valor=${vals.get(p.sku) ?? null} onGuardar=${(n) => poner(p.sku, n)} />` }]} /></div>`;
}

const apiUsr = apiUsuarios(sb);
const RUTAS = {
  pesar: { V: PesarOp }, contar: { V: ContarOp }, usuarios: { V: () => html`<${Usuarios} api=${apiUsr} />` },
  existencias: { t: 'Existencias', i: 'caja', V: Existencias }, traspasos: { t: 'Traspasos', i: 'carrito', V: Traspasos },
  'peso-botellas': { t: 'Botellas en barra', V: PesoBotellas, peso: true }, 'peso-pesar': { t: 'Pesar botella', V: PesoPesar, peso: true },
  'peso-corte': { t: 'Pesar con reporte', V: PesoCorte, peso: true }, 'peso-alta': { t: 'Alta de botella', V: PesoAlta, peso: true },
};
const PESO = Object.keys(RUTAS).filter((r) => RUTAS[r].peso);

export function Sucursal({ sesion, ubicaciones, cocina, ruta }) {
  const [ub, setUb] = useState(() => { let v = null; try { v = Number(localStorage.getItem('cp_suc')); } catch { /* sin preferencia */ } return ubicaciones.some((u) => u.id === v) ? v : ubicaciones[0].id; });
  const [db, setDb] = useState(null), [error, setError] = useState(''), [clave, setClave] = useState(false);
  const traer = async (id) => {
    const d = await rpc('cp_suc_cargar', { p_ubicacion: id });
    // El operador no recibe la lista de etiquetas del almacén (diría cuántas hay): se pregunta una por una al escanear.
    if (d.rol === 'operador') d.etiqueta = async (serie) => { const u = await rpc('cp_suc_etiqueta', { p_ubicacion: id, p_serie: serie }); if (u && !d.unidades.some((y) => y.id === u.id)) d.unidades.push(u); return u; };
    return { ...d, sucursal: id, categorias: d.densidades.map((x) => ({ nombre: x.categoria })) }; };
  useEffect(() => { let vivo = true; enSucursal(ub); setDb(null); traer(ub).then((d) => vivo && setDb(d), (e) => vivo && setError(e.message)); return () => { vivo = false; }; }, [ub]);
  const recargar = async () => { try { const d = await traer(ub); setDb((x) => (x && x.sucursal === ub ? d : x)); } catch (e) { toast(e.message, 'error'); } };
  // Al volver a la página se traen los cambios de los demás, salvo que se esté escribiendo.
  useEffect(() => { const h = () => { if (document.visibilityState === 'visible' && !document.querySelector('.modal, input:focus')) recargar(); }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, [ub]);
  const elegir = (id) => { try { localStorage.setItem('cp_suc', String(id)); } catch { /* sin preferencia */ } setUb(id); };
  const salir = () => sb.auth.signOut();
  if (error) return html`<div class="cargando"><div>${error}<br /><br /><button class="btn" onClick=${() => location.reload()}>Reintentar</button> <button class="btn sec" onClick=${salir}>Salir</button></div></div>`;
  if (!db || db.sucursal !== ub) return html`<div class="cargando">Cargando datos…</div>`;

  // Sin la migración de roles, todos son administradores de sucursal, como antes.
  const operador = db.rol === 'operador', permitidas = operador ? ['pesar', 'contar', 'traspasos', 'peso-alta'] : [...PESO, 'existencias', 'traspasos', ...(db.rol ? ['usuarios'] : [])];
  const [base, ...resto] = ruta.split('/'), r = permitidas.includes(base) ? base : permitidas[0], R = RUTAS[r], nombre = ubicaciones.find((u) => u.id === ub).nombre;
  const props = { db, cfg: db.config, recargar, ub, sub: resto.join('/'), ir: (x) => { location.hash = '#/' + x; } };
  const tras = `Traspasos${db.traspasos.length ? ` (${db.traspasos.length})` : ''}`;
  const menu = operador ? [['pesar', 'Pesar', 'botella', r === 'pesar'], ['contar', 'Contar', 'lista_check', r === 'contar'], ['traspasos', tras, 'carrito', r === 'traspasos'], ['peso-alta', 'Alta de botella', 'subir', r === 'peso-alta']]
    : [['peso-botellas', 'Control por peso', 'botella', R.peso], ['existencias', 'Existencias', 'caja', r === 'existencias'], ['traspasos', tras, 'carrito', r === 'traspasos'], ...(db.rol ? [['usuarios', 'Usuarios', 'usuarios', r === 'usuarios']] : [])];
  const cuenta = html`${cocina ? html`<a class="btn mini sec" href="cocina/">Ir a Cocina</a>` : null}<button class="btn mini sec" onClick=${() => setClave(true)}>Mi contraseña</button><button class="btn mini sec" onClick=${salir}><${Icono} n="salir" t=${15} />Salir</button>`;
  const selector = ubicaciones.length > 1 ? html`<label class="campo sel-cocina"><span>Sucursal</span><select value=${ub} onChange=${(e) => elegir(Number(e.target.value))}>${ubicaciones.map((u) => html`<option value=${u.id} selected=${u.id === ub}>${u.nombre}</option>`)}</select></label>` : null;
  return html`<div class="app"><button class="saltar" onClick=${() => document.getElementById('contenido').focus()}>Saltar al contenido</button>
    <aside class="lateral" aria-label="Menú"><${BotonPanel} /><a class="marca" href=${'#/' + permitidas[0]}><${Logo} ancho=${188} /><small>${nombre}</small></a>${selector}
      <nav><div class="grupo">${menu.map(([k, t, i, on]) => html`<a href=${'#/' + k} class=${on ? 'on' : ''}><${Icono} n=${i} />${t}</a>`)}</div></nav>
      <${TemaSwitch} /><div class="usuario suc-usuario"><small>${sesion.user.email}</small>${cuenta}</div></aside>
    <main class="contenido" id="contenido" tabIndex="-1"><div class="suc-movil">${selector || html`<b>${nombre}</b>`}<span>${cuenta}</span></div>
      ${R.peso && !operador ? html`<${Pestanas} etiqueta="Control por peso" items=${PESO.map((k) => ({ href: '#/' + k, t: RUTAS[k].t, on: k === r }))} />` : null}
      <${R.V} ...${props} key=${r + ub} /></main>
    <nav class="barra-movil" style=${`grid-template-columns:repeat(${menu.length},1fr)`} aria-label="Accesos rápidos">${menu.map(([k, t, i, on]) => html`<a href=${'#/' + k} class=${on ? 'on' : ''}><${Icono} n=${i} t=${21} /><small>${{ 'peso-botellas': 'Peso', 'peso-alta': 'Alta' }[k] || t}</small></a>`)}</nav>
    ${clave ? html`<${MiClave} correo=${sesion.user.email} guardar=${(c) => cambiarClavePropia(sb, c)} onListo=${() => setClave(false)} onCerrar=${() => setClave(false)} />` : null}
    <${Toasts} /><${Confirmaciones} /></div>`;
}
