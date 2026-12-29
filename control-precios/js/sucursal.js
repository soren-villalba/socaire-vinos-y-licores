// Barra para un encargado de sucursal: existencias y conteo, traspasos por recibir y control por peso, solo de lo suyo.
// La base le entrega sus datos ya filtrados y sin costos (cp_suc_cargar); no tiene permiso de leer ninguna tabla.
import { html, useState, useEffect, useMemo, fmt, Toasts, toast, Logo, Icono, Confirmaciones, TemaSwitch, Pestanas, Tabla, Chips, Cab, Campo, NumInput, Modal, Filtro, intentar, confirmar } from './ui.js';
import { sb, rpc, enSucursal } from './datos.js';
import { cuentaRecepcion } from './ubicaciones.js';
import { codigoLegible } from './barras.js';
import { buscarCodigo, CampoEscaneo, pitido } from './vistas/inventario.js';
import { PesoBotellas, PesoPesar, PesoAlta } from './vistas/peso.js';
import { PesoCorte } from './vistas/peso-corte.js';
import { MiClave, cambiarClavePropia } from './usuarios.js';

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
  const cancelar = async () => { if (!contados.length || (await confirmar('Se borra lo que llevas contado. La existencia no cambia.', { titulo: 'Cancelar conteo', ok: 'Borrar conteo', peligro: true }))) guardar(null); };
  return html`<div><${Cab} titulo="Existencias" sub="Botellas cerradas que hay en esta sucursal.">${contando ? null : html`<button class="btn" onClick=${() => guardar({ cont: {}, series: [] })}>Contar</button>`}<//>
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

const RUTAS = {
  existencias: { t: 'Existencias', i: 'caja', V: Existencias }, traspasos: { t: 'Traspasos', i: 'carrito', V: Traspasos },
  'peso-botellas': { t: 'Botellas en barra', V: PesoBotellas, peso: true }, 'peso-pesar': { t: 'Pesar botella', V: PesoPesar, peso: true },
  'peso-corte': { t: 'Pesar con reporte', V: PesoCorte, peso: true }, 'peso-alta': { t: 'Alta de botella', V: PesoAlta, peso: true },
};
const PESO = Object.keys(RUTAS).filter((r) => RUTAS[r].peso);

export function Sucursal({ sesion, ubicaciones, ruta }) {
  const [ub, setUb] = useState(() => { let v = null; try { v = Number(localStorage.getItem('cp_suc')); } catch { /* sin preferencia */ } return ubicaciones.some((u) => u.id === v) ? v : ubicaciones[0].id; });
  const [db, setDb] = useState(null), [error, setError] = useState(''), [clave, setClave] = useState(false);
  const traer = async (id) => { const d = await rpc('cp_suc_cargar', { p_ubicacion: id }); return { ...d, sucursal: id, categorias: d.densidades.map((x) => ({ nombre: x.categoria })) }; };
  useEffect(() => { let vivo = true; enSucursal(ub); setDb(null); traer(ub).then((d) => vivo && setDb(d), (e) => vivo && setError(e.message)); return () => { vivo = false; }; }, [ub]);
  const recargar = async () => { try { const d = await traer(ub); setDb((x) => (x && x.sucursal === ub ? d : x)); } catch (e) { toast(e.message, 'error'); } };
  const elegir = (id) => { try { localStorage.setItem('cp_suc', String(id)); } catch { /* sin preferencia */ } setUb(id); };
  const salir = () => sb.auth.signOut();
  if (error) return html`<div class="cargando"><div>${error}<br /><br /><button class="btn" onClick=${() => location.reload()}>Reintentar</button> <button class="btn sec" onClick=${salir}>Salir</button></div></div>`;
  if (!db || db.sucursal !== ub) return html`<div class="cargando">Cargando datos…</div>`;

  const [base, ...resto] = ruta.split('/'), r = RUTAS[base] ? base : 'peso-botellas', R = RUTAS[r], nombre = ubicaciones.find((u) => u.id === ub).nombre;
  const props = { db, cfg: db.config, recargar, ub, sub: resto.join('/'), ir: (x) => { location.hash = '#/' + x; } };
  const menu = [['peso-botellas', 'Control por peso', 'botella', R.peso], ['existencias', 'Existencias', 'caja', r === 'existencias'], ['traspasos', `Traspasos${db.traspasos.length ? ` (${db.traspasos.length})` : ''}`, 'carrito', r === 'traspasos']];
  const cuenta = html`<button class="btn mini sec" onClick=${() => setClave(true)}>Mi contraseña</button><button class="btn mini sec" onClick=${salir}><${Icono} n="salir" t=${15} />Salir</button>`;
  const selector = ubicaciones.length > 1 ? html`<label class="campo sel-cocina"><span>Sucursal</span><select value=${ub} onChange=${(e) => elegir(Number(e.target.value))}>${ubicaciones.map((u) => html`<option value=${u.id} selected=${u.id === ub}>${u.nombre}</option>`)}</select></label>` : null;
  return html`<div class="app"><button class="saltar" onClick=${() => document.getElementById('contenido').focus()}>Saltar al contenido</button>
    <aside class="lateral" aria-label="Menú"><a class="marca" href="#/peso-botellas"><${Logo} ancho=${188} /><small>${nombre}</small></a>${selector}
      <nav><div class="grupo">${menu.map(([k, t, i, on]) => html`<a href=${'#/' + k} class=${on ? 'on' : ''}><${Icono} n=${i} />${t}</a>`)}</div></nav>
      <${TemaSwitch} /><div class="usuario suc-usuario"><small>${sesion.user.email}</small>${cuenta}</div></aside>
    <main class="contenido" id="contenido" tabIndex="-1"><div class="suc-movil">${selector || html`<b>${nombre}</b>`}<span>${cuenta}</span></div>
      ${R.peso ? html`<${Pestanas} etiqueta="Control por peso" items=${PESO.map((k) => ({ href: '#/' + k, t: RUTAS[k].t, on: k === r }))} />` : null}
      <${R.V} ...${props} key=${r + ub} /></main>
    <nav class="barra-movil" style="grid-template-columns:repeat(3,1fr)" aria-label="Accesos rápidos">${menu.map(([k, t, i, on]) => html`<a href=${'#/' + k} class=${on ? 'on' : ''}><${Icono} n=${i} t=${21} /><small>${k === 'peso-botellas' ? 'Peso' : t}</small></a>`)}</nav>
    ${clave ? html`<${MiClave} correo=${sesion.user.email} guardar=${(c) => cambiarClavePropia(sb, c)} onListo=${() => setClave(false)} onCerrar=${() => setClave(false)} />` : null}
    <${Toasts} /><${Confirmaciones} /></div>`;
}
