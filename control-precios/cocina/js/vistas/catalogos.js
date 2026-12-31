// Recetas (con costo y vigencia) e insumos (con precio).
import { html, useState, useMemo, Cab, Tabla, Modal, Campo, NumInput, Filtro, intentar, toast, fmt } from '../../../js/ui.js';
import { SelDesde, OpInsumos, opcionesDesde, cant, pesos, coincide, uni } from '../comun.js';
import { agrupar, vigente, costear, lunesDe, hoyISO, nombreSemana } from '../calc.js';
import { clavePlatillo } from '../ventas.js';

export function EditorReceta({ db, api, id, recargar, onCerrar }) {
  const p = db.platillos.find((x) => x.id === id) || { nombre: '', precio_venta: null };
  const versiones = (id ? db.recetas.filter((r) => r.platillo_id === id) : []).sort((a, b) => (a.desde < b.desde ? 1 : -1));
  const { op, def } = opcionesDesde(db.semanas, !versiones.length);
  const [desde, setDesde] = useState(versiones[0]?.desde > def ? versiones[0].desde : def), [nombre, setNombre] = useState(p.nombre), [precio, setPrecio] = useState(p.precio_venta), [ocupado, setOcupado] = useState(false);
  const ultima = versiones[0]; // se edita sobre la versión más nueva, aunque aún no empiece
  const [items, setItems] = useState((ultima?.items.length ? ultima.items : [{ insumo_id: null, cantidad: null, unidad: 'g' }]).map(({ insumo_id, cantidad, unidad }) => ({ insumo_id, cantidad, unidad })));
  const ins = new Map(db.insumos.map((i) => [i.id, i])), llenos = items.filter((i) => i.insumo_id);
  const c = costear(llenos, db.precios, db.insumos, desde);
  const poner = (k, x) => setItems(items.map((i, n) => (n === k ? { ...i, ...x } : i)));
  const guardar = async (lista) => {
    if (!nombre.trim()) return toast('Escribe el nombre del platillo como sale en Wansoft.', 'error');
    if (lista.some((i) => !(i.cantidad > 0))) return toast('Falta la cantidad de algún insumo.', 'error');
    if (new Set(lista.map((i) => i.insumo_id)).size < lista.length) return toast('Un insumo está repetido. Déjalo en un solo renglón.', 'error');
    if (versiones.some((v) => v.desde > desde)) return toast('Ya hay una versión que empieza después. Elige esa fecha o una posterior.', 'error');
    setOcupado(true);
    const ok = await intentar(async () => {
      const pid = id || (await api.crearPlatillo(db.cocina.id, { clave: clavePlatillo(nombre), nombre: nombre.trim().toUpperCase(), precio_venta: precio }));
      if (id && precio !== p.precio_venta) await api.guardarPlatillo(id, { precio_venta: precio });
      const igual = ultima && JSON.stringify(ultima.items.map((i) => [i.insumo_id, i.cantidad, i.unidad]).sort()) === JSON.stringify(lista.map((i) => [i.insumo_id, i.cantidad, i.unidad]).sort());
      if (!igual) await api.guardarRecetas(db.cocina.id, desde, [{ platillo_id: pid, items: lista }]);
      await recargar(); return true;
    }, 'Receta guardada');
    setOcupado(false); if (ok) onCerrar();
  };
  const texto = (v) => v.items.map((i) => `${ins.get(i.insumo_id)?.nombre} ${fmt.num(i.cantidad, i.cantidad % 1 ? 2 : 0)} ${i.unidad}`).join(', ') || 'No lleva insumos de inventario';
  return html`<${Modal} titulo=${id ? p.nombre : 'Platillo nuevo'} onCerrar=${onCerrar} ancho="720px"><div class="form">
    ${id ? null : html`<${Campo} t="Nombre, igual que en Wansoft"><input value=${nombre} onInput=${(e) => setNombre(e.target.value)} /><//>`}
    <div class="receta">${items.map((i, k) => { const x = c.partes.find((y) => y.insumo_id && y.insumo_id === i.insumo_id); const n = ins.get(i.insumo_id); return html`<div class="rec-fila" key=${k}>
      <${Campo} t="Insumo"><select onChange=${(e) => { const z = ins.get(Number(e.target.value)); poner(k, { insumo_id: z?.id || null, unidad: z ? { KG: 'g', LT: 'ml', PZA: 'pza' }[z.unidad] : i.unidad }); }}><${OpInsumos} insumos=${db.insumos.filter((y) => y.activo || y.id === i.insumo_id)} valor=${i.insumo_id} /></select><//>
      <${Campo} t="Cantidad"><${NumInput} value=${i.cantidad} onInput=${(v) => poner(k, { cantidad: v })} /><//>
      <${Campo} t="Medida"><select value=${i.unidad} onChange=${(e) => poner(k, { unidad: e.target.value })}>${['g', 'ml', 'pza'].map((u) => html`<option value=${u} selected=${u === i.unidad}>${u}</option>`)}</select><//>
      <div class="rec-costo"><small>Costo</small><b>${x ? pesos(x.costo) : '—'}</b></div>
      <button type="button" class="x-mini" aria-label="Quitar insumo" title="Quitar" onClick=${() => setItems(items.filter((_y, m) => m !== k))}>×</button>
      ${n && ((n.unidad === 'PZA') !== (i.unidad === 'pza')) ? html`<small class="ambar-txt rec-nota">${n.nombre} se cuenta en ${uni(n.unidad)}. ${i.unidad === 'pza' ? `Cada pieza de la receta descuenta 1 ${uni(n.unidad)}.` : 'Se descuenta como si cada unidad fuera un kilo.'} Confirma que así lo cuentan.</small>` : null}</div>`; })}
      <button type="button" class="enlace" onClick=${() => setItems([...items, { insumo_id: null, cantidad: null, unidad: 'g' }])}>Agregar insumo</button></div>
    <div class="rejilla2"><${Campo} t="Precio de venta sin IVA (opcional)"><${NumInput} value=${precio} onInput=${setPrecio} /><//>
      <div><div class="kv fuerte"><span>Costo del platillo</span><b>${pesos(c.costo)}</b></div><div class="kv"><span>Costo sobre venta</span><b>${precio > 0 && !c.faltan.length && llenos.length ? fmt.pct(c.costo / precio) : '—'}</b></div></div></div>
    ${c.faltan.length ? html`<div class="aviso ambar">Costo incompleto: falta precio o cantidad de ${c.faltan.join(', ')}.</div>` : null}
    <${SelDesde} op=${op} valor=${desde} onCambio=${setDesde} />
    <div class="barra-accion"><button class="btn" disabled=${ocupado || !llenos.length} onClick=${() => guardar(llenos)}>Guardar receta</button><button class="btn sec" disabled=${ocupado} onClick=${() => guardar([])}>No lleva insumos de inventario</button></div>
    ${versiones.length ? html`<div><h3>Versiones</h3>${versiones.map((v) => html`<div class="kv"><span>Desde la semana del ${nombreSemana(v.desde)}</span><b class="rec-ver">${texto(v)}</b></div>`)}</div>` : null}
  </div><//>`;
}

export function Recetas({ db, abrirReceta }) {
  const [q, setQ] = useState(''), [f, setF] = useState('receta');
  const lunes = lunesDe(hoyISO());
  const filas = useMemo(() => {
    const v = agrupar(db.recetas, 'platillo_id'), precios = agrupar(db.precios, 'insumo_id');
    return db.platillos.map((p) => { const xs = v.get(p.id), r = vigente(xs, lunes) || (xs || []).slice().sort((a, b) => (a.desde < b.desde ? -1 : 1))[0], c = r ? costear(r.items, precios, db.insumos, lunes) : null, completo = c && r.items.length && !c.faltan.length;
      return { ...p, e: !r ? 'pend' : r.items.length ? 'receta' : 'no', lleva: r ? c.partes.map((x) => `${x.insumo?.nombre} ${fmt.num(x.cantidad, x.cantidad % 1 ? 2 : 0)} ${x.unidad}`).join(', ') : '', costo: completo ? c.costo : null, pct: completo && p.precio_venta > 0 ? c.costo / p.precio_venta : null, prox: (xs || []).some((x) => x.desde > lunes) }; });
  }, [db]);
  const n = (e) => filas.filter((x) => x.e === e).length, vis = filas.filter((x) => x.e === f && coincide(q, x.nombre, x.lleva));
  return html`<${Cab} titulo="Recetas" sub="Cuánto lleva cada platillo y cuánto cuesta con los precios de hoy." ayuda="Cada cambio de receta empieza en la semana que elijas y las anteriores conservan la receta que tenían. Una semana cerrada nunca cambia.">
      <button class="btn" onClick=${() => abrirReceta(0)}>Platillo nuevo</button><//>
    <div class="filtros-linea"><label class="campo buscar"><span>Buscar</span><input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Platillo o insumo" /></label></div>
    <${Filtro} valor=${f} onCambio=${setF} opciones=${[{ v: 'receta', t: `Con receta (${n('receta')})` }, { v: 'pend', t: `Por decidir (${n('pend')})` }, { v: 'no', t: `Sin inventario (${n('no')})` }]} />
    <${Tabla} filas=${vis} clave=${(x) => x.id} maxFilas=${100} onFila=${(x) => abrirReceta(x.id)} vacio=${db.platillos.length ? 'Ningún platillo aquí.' : 'Los platillos aparecen solos al cargar las ventas de Wansoft.'} cols=${[
      { k: 'nombre', t: 'Platillo', principal: true }, ...(f === 'receta' ? [{ k: 'lleva', t: 'Lleva', cls: 'rec-lleva', f: (v, x) => html`<span>${v}${x.prox ? html` <span class="badge azul">Cambia pronto</span>` : null}</span>` }, { k: 'costo', t: 'Costo', cls: 'der', f: (v) => (v === null ? html`<span class="tenue">Falta precio</span>` : pesos(v)) },
        { k: 'precio_venta', t: 'Venta sin IVA', cls: 'der', f: (v) => pesos(v) }, { k: 'pct', t: 'Costo sobre venta', cls: 'der', f: (v) => (v === null ? '—' : fmt.pct(v)) }] : [])]} />`;
}

function EditorInsumo({ db, api, insumo, recargar, onCerrar }) {
  const nuevo = !insumo.id, historia = db.precios.filter((p) => p.insumo_id === insumo.id).sort((a, b) => (a.desde < b.desde ? 1 : -1));
  const { op, def } = opcionesDesde(db.semanas, !historia.length);
  const [i, setI] = useState(insumo), [costo, setCosto] = useState(historia[0]?.costo ?? null), [desde, setDesde] = useState(historia[0]?.desde > def ? historia[0].desde : def), [ocupado, setOcupado] = useState(false);
  const p = (x) => setI({ ...i, ...x }), cambioPrecio = costo !== null && costo !== (historia[0]?.costo ?? null);
  const guardar = async (e) => {
    e.preventDefault();
    if (!i.nombre.trim()) return toast('Escribe el nombre.', 'error');
    if (!(i.factor > 0) || i.tolerancia === null || i.tolerancia < 0 || i.tolerancia > 1) return toast('Revisa la tolerancia y el factor.', 'error');
    if (costo !== null && costo < 0) return toast('El precio no puede ser negativo.', 'error');
    if (cambioPrecio && historia.some((x) => x.desde > desde)) return toast('Ya hay un precio que empieza después. Elige esa fecha o una posterior.', 'error');
    setOcupado(true);
    const ok = await intentar(async () => {
      const id = await api.guardarInsumo(db.cocina.id, { ...(nuevo ? {} : { id: i.id }), nombre: i.nombre.trim(), grupo: (i.grupo || '').trim() || null, unidad: i.unidad, controlar: i.controlar, factor: i.factor, tolerancia: i.tolerancia, activo: i.activo, orden: i.orden });
      if (cambioPrecio) await api.guardarPrecio(db.cocina.id, id, desde, costo);
      await recargar(); return true;
    }, 'Insumo guardado');
    setOcupado(false); if (ok) onCerrar();
  };
  return html`<${Modal} titulo=${nuevo ? 'Insumo nuevo' : insumo.nombre} onCerrar=${onCerrar}><form class="form" onSubmit=${guardar}>
    <${Campo} t="Nombre"><input value=${i.nombre} onInput=${(e) => p({ nombre: e.target.value })} /><//>
    <div class="rejilla2"><${Campo} t="Grupo"><input list="grupos-insumo" value=${i.grupo || ''} onInput=${(e) => p({ grupo: e.target.value })} /><datalist id="grupos-insumo">${[...new Set(db.insumos.map((x) => x.grupo).filter(Boolean))].map((g) => html`<option value=${g} />`)}</datalist><//>
      <${Campo} t="Se cuenta en"><select value=${i.unidad} onChange=${(e) => p({ unidad: e.target.value })}>${[['KG', 'Kilos'], ['LT', 'Litros'], ['PZA', 'Piezas']].map(([v, t]) => html`<option value=${v} selected=${v === i.unidad}>${t}</option>`)}</select><//></div>
    <div class="rejilla2"><${Campo} t=${`Precio de compra por ${uni(i.unidad)}`}><${NumInput} value=${costo} onInput=${setCosto} /><//><${Campo} t="Tolerancia (%)" ayuda="Sobre inicial + entradas"><${NumInput} pct value=${i.tolerancia} onInput=${(v) => p({ tolerancia: v })} /><//></div>
    ${cambioPrecio ? html`<${SelDesde} op=${op} valor=${desde} onCambio=${setDesde} ayuda="Las semanas anteriores conservan el precio que tenían." />` : null}
    <label class="check"><input type="checkbox" checked=${i.controlar} onChange=${(e) => p({ controlar: e.target.checked })} /> Comparar contra las ventas (si no, solo se cuenta)</label>
    ${nuevo ? null : html`<label class="check"><input type="checkbox" checked=${i.activo} onChange=${(e) => p({ activo: e.target.checked })} /> En uso (si lo quitas, deja de pedirse en el conteo)</label>`}
    <details><summary class="enlace">Avanzado</summary><${Campo} t="Unidades de receta por unidad de inventario" ayuda="Déjalo en 1. Ejemplo: si cuentas costales de 25 kg en piezas y la receta va en gramos, escribe 25."><${NumInput} value=${i.factor} onInput=${(v) => p({ factor: v })} /><//></details>
    <div class="barra-accion"><button class="btn" disabled=${ocupado}>Guardar</button><button type="button" class="btn sec" onClick=${onCerrar}>Cancelar</button></div>
    ${historia.length ? html`<div><h3>Precios</h3>${historia.map((x) => html`<div class="kv"><span>Desde la semana del ${nombreSemana(x.desde)}</span><b>${pesos(x.costo)}</b></div>`)}</div>` : null}</form><//>`;
}

export function Insumos({ db, api, recargar }) {
  const [ed, setEd] = useState(null), [q, setQ] = useState(''), [f, setF] = useState('uso');
  const lunes = lunesDe(hoyISO()), precios = agrupar(db.precios, 'insumo_id');
  const filas = db.insumos.map((i) => ({ ...i, costo: (vigente(precios.get(i.id), lunes) || (precios.get(i.id) || [])[0])?.costo ?? null }));
  const sin = filas.filter((i) => i.activo && i.costo === null).length;
  const vis = filas.filter((i) => coincide(q, i.nombre, i.grupo) && (f === 'uso' ? i.activo : f === 'sin' ? i.activo && i.costo === null : !i.activo));
  const nuevo = { nombre: '', grupo: '', unidad: 'KG', controlar: true, factor: 1, tolerancia: 0.03, activo: true, orden: Math.max(0, ...db.insumos.map((i) => i.orden)) + 1 };
  return html`<${Cab} titulo="Insumos y precios" sub="Lo que se cuenta cada semana. El precio sirve para costear recetas, merma y faltantes."><button class="btn" onClick=${() => setEd(nuevo)}>Insumo nuevo</button><//>
    <div class="filtros-linea"><label class="campo buscar"><span>Buscar</span><input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} /></label></div>
    <${Filtro} valor=${f} onCambio=${setF} opciones=${[{ v: 'uso', t: 'En uso' }, { v: 'sin', t: `Sin precio (${sin})` }, { v: 'fuera', t: 'Fuera de uso' }]} />
    <${Tabla} filas=${vis} clave=${(i) => i.id} onFila=${setEd} vacio="Ningún insumo aquí." cols=${[{ k: 'nombre', t: 'Insumo', principal: true }, { k: 'grupo', t: 'Grupo' }, { k: 'unidad', t: 'Se cuenta en', f: (v) => uni(v) },
      { k: 'costo', t: 'Precio', cls: 'der', f: (v) => (v === null ? html`<span class="tenue">Sin precio</span>` : pesos(v)) }, { k: 'tolerancia', t: 'Tolerancia', cls: 'der', f: (v) => fmt.pct(v) }, { k: 'controlar', t: 'Control', f: (v) => (v ? 'Contra ventas' : 'Solo se cuenta') }]} />
    ${ed ? html`<${EditorInsumo} key=${ed.id || 'n'} ...${{ db, api, recargar }} insumo=${ed} onCerrar=${() => setEd(null)} />` : null}`;
}
