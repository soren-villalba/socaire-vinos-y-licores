// Administrador: revisar la semana, abrirla, cerrarla o reabrirla. Y cargar las ventas de Wansoft.
import { html, useState, useMemo, Cab, Chips, Tabla, Modal, Campo, NumInput, Filtro, MenuMas, intentar, toast, confirmar, fmt } from '../../../js/ui.js';
import { CDN } from '../../../js/config.js';
import { SelSemana, Estado, EstadoSemana, cant, signoCant, pesos, pesos0, coincide, uni, plural } from '../comun.js';
import { evaluarSemana, paraCerrar, totales, nombreSemana, lunesDe, masDias, hoyISO, vigente, agrupar, aInventario, round, avisoConteo } from '../calc.js';
import { leerPegado, leerReporte } from '../ventas.js';

export async function leerHojas(archivo) {
  const XLSX = await import(CDN.xlsx);
  const wb = XLSX.read(await archivo.arrayBuffer());
  return Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, blankrows: true })]));
}

function AbrirSemana({ db, api, recargar, elegir }) {
  const ultima = db.semanas.at(-1)?.lunes, actual = lunesDe(hoyISO());
  const sig = ultima ? masDias(ultima, 7) : actual;
  // Si la cocina dejó de capturar unas semanas, también se puede empezar en la actual.
  const op = [...new Set([sig, actual])].filter((l) => (!ultima || l > ultima) && l <= masDias(hoyISO(), 7)).sort();
  const abiertas = db.semanas.filter((s) => s.estado === 'abierta').length;
  if (!op.length || abiertas >= 2) return null;
  const abrir = (l) => intentar(async () => { const id = await api.abrirSemana(db.cocina.id, l); await recargar(); elegir(id); }, `Semana del ${nombreSemana(l)} abierta`);
  return html`${op.map((l) => html`<button class=${'btn' + (abiertas ? ' sec' : '')} onClick=${() => abrir(l)}>Abrir semana del ${nombreSemana(l)}</button>`)}`;
}

function Detalle({ f, db, api, semana, calc, recargar, onCerrar }) {
  const i = f.insumo, [ini, setIni] = useState(f.inicial), abierta = semana.estado === 'abierta';
  const partes = useMemo(() => {
    if (!abierta) return [];
    const v = agrupar(db.recetas, 'platillo_id'), nom = new Map(db.platillos.map((p) => [p.id, p.nombre]));
    return db.ventas.filter((x) => x.semana_id === semana.id).flatMap((x) => { const it = vigente(v.get(x.platillo_id), semana.lunes)?.items.find((y) => y.insumo_id === i.id);
      return it ? [{ nombre: nom.get(x.platillo_id), vendidos: x.cantidad, cada: `${fmt.num(it.cantidad, it.cantidad % 1 ? 2 : 0)} ${it.unidad}`, total: round(x.cantidad * aInventario(it.cantidad, it.unidad) / i.factor) }] : []; }).sort((a, b) => b.total - a.total);
  }, [db, f]);
  const L = ({ t, v, c }) => html`<div class=${'kv ' + (c || '')}><span>${t}</span><b>${v}</b></div>`;
  const usa = f.teorico !== null && f.existencia !== null;
  const guardar = (v) => intentar(async () => { await api.guardarConteo(db.cocina.id, semana.id, i.id, { inicial: v }); await recargar(); onCerrar(); }, 'Inicial corregido');
  return html`<${Modal} titulo=${i.nombre} onCerrar=${onCerrar} ancho="600px">
    <p>${calc ? html`<${Estado} e=${f.estado} />` : null} ${f.corregido ? html`<span class="badge ambar">Inicial corregido: el cierre anterior fue ${cant(f.cadena, i.unidad)}</span>` : null}</p>
    <${L} t="Inicial" v=${cant(f.inicial, i.unidad)} /><${L} t="+ Entradas" v=${cant(f.entrada, i.unidad)} /><${L} t="− Merma" v=${cant(f.merma, i.unidad)} />
    ${f.cocido || f.crudos ? html`<${L} t=${db.cocina.cocido_existe ? 'Cocido y crudo (cuenta como existencia)' : '− Cocido y crudo'} v=${cant((f.cocido || 0) + (f.crudos || 0), i.unidad)} />` : null}
    ${calc ? html`<${L} t="− Vendido según recetas" v=${f.venta === null ? '—' : cant(f.venta / i.factor, i.unidad)} /><${L} c="fuerte" t="Debería quedar" v=${cant(f.teorico, i.unidad)} />` : null}
    <${L} c="fuerte" t="Se contó" v=${cant(f.existencia, i.unidad)} />
    ${calc && usa ? html`<${L} c="fuerte" t="Diferencia" v=${`${signoCant(f.dif, i.unidad)}${f.pct !== null ? ` (${fmt.pct(f.pct)})` : ''}`} /><${L} t="En dinero" v=${f.costo === null ? 'Sin precio capturado' : pesos(round(Math.abs(f.dif || 0) * f.costo, 2)) + ` (a ${pesos(f.costo)} por ${uni(i.unidad)})`} />` : null}
    ${calc && partes.length ? html`<h3 class="sec-t">En qué se vendió</h3><${Tabla} filas=${partes} maxFilas=${15} cols=${[{ k: 'nombre', t: 'Platillo', principal: true }, { k: 'vendidos', t: 'Vendidos', f: 'cant' }, { k: 'cada', t: 'Cada uno', cls: 'der', sort: false }, { k: 'total', t: 'Total', cls: 'der', f: (v) => cant(v, i.unidad) }]} />` : null}
    ${abierta ? html`<details class="corregir"><summary class="enlace">Corregir el inicial</summary><div class="fila-corr"><${Campo} t=${`Inicial (${uni(i.unidad)})`}><${NumInput} value=${ini} onInput=${setIni} /><//>
      <button class="btn sec" disabled=${ini === null || ini < 0} onClick=${() => guardar(ini)}>Guardar inicial</button>${f.corregido ? html`<button class="btn sec" onClick=${() => guardar(null)}>Volver al cierre anterior</button>` : null}</div></details>` : null}
  <//>`;
}

function Cerrar({ db, api, semana, ev, recargar, onCerrar }) {
  const [ocupado, setOcupado] = useState(false);
  const de = (e) => ev.filas.filter((f) => f.estado === e), nombres = (x) => x.slice(0, 5).map((f) => f.insumo.nombre).join(', ') + (x.length > 5 ? ` y ${x.length - 5} más` : '');
  const raros = ev.filas.filter((f) => avisoConteo({ final: f.final, inicial: f.inicial, entrada: f.entrada, unidad: f.insumo.unidad }));
  const falta = [
    !semana.entregado_en && 'El operador todavía no entrega el conteo.', !ev.ventasCapturadas && 'No se han cargado las ventas de Wansoft.',
    de('SIN INICIAL').length && `Sin inicial: ${nombres(de('SIN INICIAL'))}.`, (de('FALTA FINAL').length || de('SEMANA ABIERTA').length) && `Sin conteo final: ${nombres([...de('FALTA FINAL'), ...de('SEMANA ABIERTA')])}.`,
    ev.sinReceta.length && `${plural(ev.sinReceta.length, 'platillo')} sin receta: lo vendido no se descuenta (${ev.sinReceta.slice(0, 3).map((x) => x.platillo.nombre).join(', ')}${ev.sinReceta.length > 3 ? '…' : ''}).`,
    raros.length && `Hay más de lo que entró: ${nombres(raros)}.`].filter(Boolean);
  const cerrar = async () => { setOcupado(true); const r = await intentar(async () => { await api.cerrar(semana.id, paraCerrar(ev.filas)); return true; }, 'Semana cerrada'); await recargar(); setOcupado(false); if (r) onCerrar(); };
  return html`<${Modal} titulo=${`Cerrar semana del ${nombreSemana(semana.lunes)}`} onCerrar=${onCerrar}>
    ${falta.length ? html`<div class="aviso ambar"><b>Antes de cerrar, revisa:</b><ul>${falta.map((x) => html`<li>${x}</li>`)}</ul></div>` : html`<div class="aviso verde">Está completa: conteo, ventas y recetas.</div>`}
    <p>Al cerrar se guardan los resultados tal como están, con las recetas y los precios de esta semana. Los cambios posteriores no la modifican. El conteo final será el inicial de la siguiente.</p>
    <div class="barra-accion"><button class="btn" disabled=${ocupado} onClick=${cerrar}>${falta.length ? 'Cerrar de todos modos' : 'Cerrar semana'}</button><button class="btn sec" data-foco onClick=${onCerrar}>Cancelar</button></div><//>`;
}
function Reabrir({ api, semana, recargar, onCerrar }) {
  const [motivo, setMotivo] = useState('');
  const ok = (e) => { e.preventDefault(); intentar(async () => { await api.reabrir(semana.id, motivo); await recargar(); onCerrar(); }, 'Semana reabierta'); };
  return html`<${Modal} titulo=${`Reabrir semana del ${nombreSemana(semana.lunes)}`} onCerrar=${onCerrar}><form class="form" onSubmit=${ok}>
    <p class="nota">Se vuelve a calcular con las recetas y los precios que tenía esa semana. Los resultados anteriores quedan en la bitácora.</p>
    <${Campo} t="Motivo"><input value=${motivo} required maxlength="200" onInput=${(e) => setMotivo(e.target.value)} /><//>
    <div class="barra-accion"><button class="btn">Reabrir</button><button type="button" class="btn sec" onClick=${onCerrar}>Cancelar</button></div></form><//>`;
}

// El switch solo cambia lo que se muestra en este dispositivo; no toca ningún dato ni los permisos.
const CLAVE_CALC = 'coc_ver_calculado';
const leerCalc = () => { try { return localStorage.getItem(CLAVE_CALC) !== 'no'; } catch { return true; } };

export function Semana({ db, api, semana: s, elegir, recargar, ir }) {
  const [ver, setVer] = useState(null), [modal, setModal] = useState(null), [f, setF] = useState('todos'), [calc, setCalc] = useState(leerCalc);
  const ev = useMemo(() => (s ? evaluarSemana(db, s) : null), [db, s]);
  if (!s) return html`<${Cab} titulo="Semana" sub="Una semana va de lunes a domingo." /><div class="tarjeta"><p>Todavía no hay semanas. ${db.insumos.length ? 'Abre la primera: el operador contará lo que hay al empezar.' : html`Primero da de alta tus <a href="#/insumos">insumos</a>, o <a href="#/config">importa el Excel de cocina</a>.`}</p>
    ${db.insumos.length ? html`<${AbrirSemana} ...${{ db, api, recargar, elegir }} />` : null}</div>`;
  const t = totales(ev.filas), abierta = s.estado === 'abierta', contados = ev.filas.filter((x) => x.final !== null).length;
  const es = (x, v) => (v === 'pend' ? !['OK', 'FALTANTE', 'SOBRANTE', 'SIN CONTROL'].includes(x.estado) : x.estado === v);
  const opciones = [['FALTANTE', 'Faltantes'], ['SOBRANTE', 'Sobrantes'], ['OK', 'En tolerancia'], ['pend', 'Incompletos']].map(([v, tt]) => ({ v, n: ev.filas.filter((x) => es(x, v)).length, tt })).filter((o) => o.n || o.v === f).map((o) => ({ v: o.v, t: `${o.tt} (${o.n})` }));
  const filas = ev.filas.filter((x) => !calc || f === 'todos' || es(x, f));
  const cambiarCalc = () => { const v = !calc; setCalc(v); setF('todos'); try { localStorage.setItem(CLAVE_CALC, v ? 'si' : 'no'); } catch { /* sin almacenamiento: dura mientras la pantalla está abierta */ } };
  const dinero = (x) => (x.estado === 'FALTANTE' ? x.$faltante : x.estado === 'SOBRANTE' ? x.$sobrante : null);
  const col = (k, tt, c) => ({ k, t: tt, cls: 'der ' + (c || ''), f: (v) => cant(v) });
  const fila = ver && ev.filas.find((x) => x.insumo_id === ver);
  const paso = (n, t1, listo, txt, r) => html`<button class=${'paso' + (listo ? '' : ' alerta')} onClick=${() => ir(r)}><span class="n">${n}</span><span class="t">${t1}</span><span class="c">${txt}</span><span class="ir">›</span></button>`;
  return html`<${Cab} titulo="Semana" sub="Lo que debería quedar según las ventas contra lo que se contó." ayuda="Debería quedar = inicial + entradas − merma − lo vendido según las recetas. La diferencia se compara con lo que hubo en la semana (inicial + entradas); si pasa de la tolerancia del insumo es faltante o sobrante.">
      <${SelSemana} semanas=${db.semanas} valor=${s.id} onCambio=${elegir} /><${AbrirSemana} ...${{ db, api, recargar, elegir }} /><//>
    <div class="ficha-badges"><${EstadoSemana} s=${s} />${s.origen === 'excel' ? html`<span class="badge gris">Importada del Excel</span>` : null}
      ${s.entregado_por ? html`<small class="tenue">Conteo de ${s.entregado_por}</small>` : null}</div>
    ${abierta ? html`<div class="pasos">
      ${paso(1, 'Entradas y merma', true, `${db.movimientos.filter((m) => m.semana_id === s.id).length} registros`, 'movimientos')}
      ${paso(2, 'Conteo final', !!s.entregado_en, s.entregado_en ? 'Entregado' : `${contados} de ${ev.filas.length} contados`, 'conteo')}
      ${paso(3, 'Ventas de Wansoft', ev.ventasCapturadas && !ev.sinReceta.length, !ev.ventasCapturadas ? 'Sin cargar' : ev.sinReceta.length ? `${plural(ev.sinReceta.length, 'platillo')} por decidir` : 'Completas', 'ventas')}</div>
      <div class="barra-accion"><button class="btn" onClick=${() => setModal('cerrar')}>Cerrar semana…</button>
        ${s.entregado_en ? html`<button class="btn sec" onClick=${() => intentar(async () => { await api.devolver(s.id); await recargar(); }, 'El operador ya puede corregir')}>Devolver conteo al operador</button>` : null}</div>` : null}
    ${calc ? html`<div class="sem-chips"><${Chips} items=${[{ v: pesos0(t.$faltante), t: t.sinPrecio ? `faltante (${t.sinPrecio} sin precio)` : 'faltante', c: t.$faltante ? 'rojo' : '' }, { v: pesos0(t.$merma), t: 'merma' }, { v: t.pctOk === null ? '—' : fmt.pct(t.pctOk, 0), t: 'en tolerancia' }]} /></div>` : null}
    <div class="sem-barra">${calc ? html`<${Filtro} valor=${f} onCambio=${setF} opciones=${[{ v: 'todos', t: 'Todos' }, ...opciones]} />` : html`<span class="nota">Solo lo capturado.</span>`}
      <button type="button" class="tema-switch sem-switch" role="switch" aria-checked=${calc} onClick=${cambiarCalc}><span>Ver lo calculado</span><span class="pista" aria-hidden="true"><span class="perilla"></span></span></button></div>
    <div class=${'tabla-sem' + (calc ? ' calc' : '')}><${Tabla} key=${calc} filas=${filas} clave=${(x) => x.insumo_id} onFila=${(x) => setVer(x.insumo_id)} vacio="Ningún insumo con ese filtro." cols=${[
      { k: 'n', t: 'Insumo', principal: true, v: (x) => x.insumo.nombre, f: (v, x) => html`<span>${v} <small>${uni(x.insumo.unidad)}</small></span>` },
      col('inicial', 'Inicial', 'base'), col('entrada', 'Entradas', 'base'), col('merma', 'Merma', 'base'),
      ...(calc ? [col('venta', 'Vendido', 'base'), col('teorico', 'Debería')] : []), col('existencia', 'Contado'),
      ...(calc ? [{ k: 'dif', t: 'Diferencia', cls: 'der fuerte', color: (x) => (x.estado === 'FALTANTE' ? 'neg' : ''), f: (v, x) => html`<span>${signoCant(v)}${x.pct === null ? null : html`<small>${fmt.pct(x.pct)}</small>`}</span>` },
        { k: '$', t: 'Resultado', cls: 'der res', v: dinero, f: (v, x) => html`<span>${x.estado === 'OK' ? html`<small>En tolerancia</small>` : html`<${Estado} e=${x.estado} />`}${v === null ? null : html`<small>${pesos0(v)}</small>`}</span>` }] : [])]} /></div>
    ${!abierta && s.origen !== 'excel' && !db.semanas.some((x) => x.estado === 'cerrada' && x.lunes > s.lunes) ? html`<div class="barra-accion"><button class="btn sec" onClick=${() => setModal('reabrir')}>Reabrir semana…</button></div>` : null}
    ${fila ? html`<${Detalle} key=${ver} f=${fila} ...${{ db, api, semana: s, calc, recargar }} onCerrar=${() => setVer(null)} />` : null}
    ${modal === 'cerrar' ? html`<${Cerrar} ...${{ db, api, semana: s, ev, recargar }} onCerrar=${() => setModal(null)} />` : modal === 'reabrir' ? html`<${Reabrir} ...${{ api, semana: s, recargar }} onCerrar=${() => setModal(null)} />` : null}`;
}

export function Ventas({ db, api, semana, elegir, recargar, abrirReceta }) {
  const lista = db.semanas.filter((x) => x.estado === 'abierta'), s = lista.find((x) => x.id === semana?.id) || lista[0];
  const [txt, setTxt] = useState(''), [rep, setRep] = useState(null), [q, setQ] = useState(''), [f, setF] = useState('todos'), [sel, setSel] = useState(new Set()), [ocupado, setOcupado] = useState(false);
  const [cargar, setCargar] = useState(false);
  if (!s) return html`<${Cab} titulo="Ventas de Wansoft" /><div class="vacio">No hay ninguna semana abierta. Ábrela en <a href="#/semana">Semana</a>.</div>`;
  const versiones = agrupar(db.recetas, 'platillo_id'), plat = new Map(db.platillos.map((p) => [p.id, p]));
  const filas = db.ventas.filter((v) => v.semana_id === s.id).map((v) => { const r = vigente(versiones.get(v.platillo_id), s.lunes); return { ...v, p: plat.get(v.platillo_id), r, e: !r ? 'pend' : r.items.length ? 'receta' : 'no' }; }).sort((a, b) => b.cantidad - a.cantidad);
  const pend = filas.filter((x) => x.e === 'pend').length, visibles = filas.filter((x) => (f === 'todos' || x.e === f) && coincide(q, x.p.nombre, x.p.grupo));
  const leer = async (archivo) => { setOcupado(true); await intentar(async () => { const r = leerReporte(Object.values(await leerHojas(archivo))); if (!r) throw new Error('No reconocí ese Excel. Prueba copiando la tabla de platillos y pegándola abajo.'); setRep(r); }); setOcupado(false); };
  const revisar = () => { const r = leerPegado(txt); if (!r.items.length) return toast('No encontré platillos con cantidad. Copia las columnas Platillo, Tamaño y Cantidad.', 'error'); setRep(r); };
  const conocidos = new Set(db.platillos.map((p) => p.clave)), nuevos = rep ? rep.items.filter((x) => !conocidos.has(x.clave)) : [];
  const otra = rep && rep.desde && (rep.desde !== s.lunes || rep.hasta !== masDias(s.lunes, 6));
  const guardar = async () => {
    if (filas.length && !(await confirmar('Esta semana ya tiene ventas cargadas. Se reemplazan por las de este reporte.', { titulo: 'Reemplazar ventas', ok: 'Reemplazar' }))) return;
    setOcupado(true); await intentar(async () => { await api.guardarVentas(s.id, rep.items); await recargar(); setRep(null); setTxt(''); setCargar(false); setF('todos'); }, 'Ventas guardadas'); setOcupado(false);
  };
  const sinInv = () => intentar(async () => { await api.guardarRecetas(db.cocina.id, s.lunes, [...sel].map((platillo_id) => ({ platillo_id, items: [] }))); setSel(new Set()); await recargar(); }, 'Marcados: no llevan insumos de inventario');
  const alternar = (id) => { const n = new Set(sel); if (!n.delete(id)) n.add(id); setSel(n); };
  const deSel = visibles.filter((x) => x.e === 'pend');
  return html`<${Cab} titulo="Ventas de Wansoft" sub="Los platillos vendidos en la semana. Con sus recetas se calcula cuánto debería quedar." ayuda="El mismo platillo vendido por varios canales (CO., DE., TG., RP., UE.) se suma solo. Los modificadores con receta también descuentan. Los operadores no ven esta pantalla ni estos datos.">
      <${SelSemana} semanas=${lista} valor=${s.id} onCambio=${(x) => { elegir(x); setRep(null); setSel(new Set()); }} />${filas.length && !cargar ? html`<button class="btn sec" onClick=${() => setCargar(true)}>Volver a cargar</button>` : null}<//>
    ${rep ? html`<div class="tarjeta"><h3>${rep.items.length} platillos leídos</h3>
      ${otra ? html`<div class="aviso rojo">El reporte es del ${rep.desde} al ${rep.hasta}, no de esta semana (${nombreSemana(s.lunes)}).</div>` : null}
      ${rep.sucursal ? html`<p class="nota">Sucursal: ${rep.sucursal}</p>` : null}${rep.ignoradas ? html`<p class="nota">${rep.ignoradas} renglones sin platillo o cantidad se ignoraron.</p>` : null}
      <p>${nuevos.length ? `${nuevos.length} no tienen receta todavía: ${nuevos.slice(0, 6).map((x) => x.nombre).join(', ')}${nuevos.length > 6 ? '…' : ''}` : 'Todos los platillos ya se conocen.'}</p>
      <div class="barra-accion"><button class="btn" disabled=${ocupado || otra} onClick=${guardar}>Guardar ventas de la semana</button><button class="btn sec" onClick=${() => setRep(null)}>Cancelar</button></div></div>`
    : !filas.length || cargar ? html`<div class="tarjeta">
      <label class=${'subir' + (ocupado ? ' ocupado' : '')}>Subir el Excel de Wansoft<input type="file" accept=".xlsx,.xls" onChange=${(e) => { const a = e.target.files[0]; e.target.value = ''; if (a) leer(a); }} /></label>
      <${Campo} t="O pega aquí la tabla: Platillo, Tamaño, Cantidad (y debajo, la de modificadores)"><textarea class="pegar-texto" rows="6" value=${txt} onInput=${(e) => setTxt(e.target.value)}></textarea><//>
      <div class="barra-accion"><button class="btn" disabled=${!txt.trim()} onClick=${revisar}>Revisar lo pegado</button>${cargar ? html`<button class="btn sec" onClick=${() => setCargar(false)}>Cancelar</button>` : null}</div></div>` : null}
    ${filas.length && !rep && !cargar ? html`${pend ? html`<div class="aviso ambar">${plural(pend, 'platillo')} por decidir. Pon la receta o marca que no lleva insumos de inventario. Mientras tanto, lo vendido no se descuenta.</div>` : null}
      <div class="filtros-linea"><label class="campo buscar"><span>Buscar</span><input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Platillo" /></label></div>
      <${Filtro} valor=${f} onCambio=${setF} opciones=${[{ v: 'todos', t: `Todos (${filas.length})` }, { v: 'pend', t: `Por decidir (${pend})` }, { v: 'receta', t: 'Con receta' }, { v: 'no', t: 'Sin inventario' }]} />
      ${deSel.length ? html`<div class="barra-accion"><button class="btn sec" onClick=${() => setSel(sel.size ? new Set() : new Set(deSel.map((x) => x.platillo_id)))}>${sel.size ? 'Quitar selección' : 'Seleccionar los que están por decidir'}</button>
        ${sel.size ? html`<button class="btn" onClick=${sinInv}>Marcar ${plural(sel.size, 'platillo')} sin inventario</button>` : null}</div>` : null}
      <${Tabla} filas=${visibles} clave=${(x) => x.platillo_id} maxFilas=${100} vacio="Ningún platillo con ese filtro." cols=${[
        { k: 's', t: '', sort: false, f: (_v, x) => (x.e === 'pend' ? html`<input type="checkbox" aria-label=${`Seleccionar ${x.p.nombre}`} checked=${sel.has(x.platillo_id)} onChange=${() => alternar(x.platillo_id)} />` : '') },
        { k: 'n', t: 'Platillo', principal: true, v: (x) => x.p.nombre }, { k: 'cantidad', t: 'Vendidos', f: 'cant' },
        { k: 'e', t: 'Receta', f: (v) => html`<span class=${'badge ' + (v === 'pend' ? 'ambar' : v === 'receta' ? 'verde' : 'gris')}>${v === 'pend' ? 'Por decidir' : v === 'receta' ? 'Con receta' : 'Sin inventario'}</span>` },
        { k: 'x', t: '', sort: false, cls: 'der', f: (_v, x) => html`<button class="btn mini sec" onClick=${() => abrirReceta(x.platillo_id)}>${x.e === 'pend' ? 'Poner receta' : 'Ver receta'}</button>` }]} />` : null}`;
}
