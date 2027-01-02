// La captura de la semana en una sola tabla, y el detalle por día de entradas y merma. El operador nunca ve ventas, precios ni cuánto
// debería quedar: esas columnas son solo del administrador, y al operador la base tampoco se las entrega.
import { html, useState, useEffect, useMemo, useRef, Cab, Icono, Filtro, NumInput, Campo, Tabla, intentar, toast, confirmar, fmt } from '../../../js/ui.js';
import { SelSemana, OpInsumos, EstadoSemana, Estado, SwitchCalc, useCalc, cant, signoCant, pesos0, uni, coincide } from '../comun.js';
import { hoyISO, masDias, fechaCorta, iniciales, sumarMovimientos, nombreSemana, avisoConteo, evaluarSemana, round, leerCelda } from '../calc.js';

const bloqueo = (s, rol) => (s.estado === 'cerrada' ? 'Esta semana ya está cerrada: solo se puede consultar.'
  : rol !== 'admin' && s.entregado_en ? 'El conteo de esta semana ya se entregó. Si hay que corregir algo, pide a un administrador que te lo devuelva.' : null);
const SinSemana = ({ rol }) => html`<div class="vacio">No hay ninguna semana abierta. ${rol === 'admin' ? html`Ábrela en <a href="#/semana">Semana</a>.` : 'Pide a un administrador que abra la semana.'}</div>`;
const capturables = (db) => db.semanas.filter((s) => s.estado === 'abierta');

export function Movimientos({ db, api, rol, semana, elegir, recargar }) {
  const lista = capturables(db);
  const s = lista.find((x) => x.id === semana?.id) || lista[0];
  const [tipo, setTipo] = useState('entrada');
  const enSemana = (f) => (s && f >= s.lunes && f <= masDias(s.lunes, 6) ? f : s ? (f < s.lunes ? s.lunes : masDias(s.lunes, 6)) : f);
  const vacio = () => ({ insumo_id: null, cantidad: null, fecha: enSemana(hoyISO()), nota: '' });
  const [m, setM] = useState(vacio);
  const [n, setN] = useState(0), [ocupado, setOcupado] = useState(false);
  useEffect(() => { setM((x) => ({ ...x, fecha: enSemana(x.fecha) })); }, [s && s.id]);
  if (!s) return html`<${Cab} titulo="Entradas y merma por día" /><${SinSemana} rol=${rol} />`;
  const cerrado = bloqueo(s, rol), ins = new Map(db.insumos.map((i) => [i.id, i])), i = ins.get(m.insumo_id);
  const filas = db.movimientos.filter((x) => x.semana_id === s.id && x.tipo === tipo).sort((a, b) => (a.fecha === b.fecha ? b.id - a.id : a.fecha < b.fecha ? 1 : -1));
  const guardar = async (e) => {
    e.preventDefault();
    if (!i) return toast('Elige el insumo.', 'error');
    if (!(m.cantidad > 0)) return toast('Escribe la cantidad.', 'error');
    if (tipo === 'merma' && !m.nota.trim()) return toast('Escribe el motivo de la merma.', 'error');
    setOcupado(true);
    await intentar(async () => {
      await api.guardarMovimiento(db.cocina.id, { semana_id: s.id, insumo_id: i.id, tipo, cantidad: m.cantidad, fecha: m.fecha, nota: m.nota.trim() || null });
      setM({ ...vacio(), fecha: m.fecha }); setN(n + 1); await recargar();
    }, `${tipo === 'entrada' ? 'Entrada' : 'Merma'} guardada: ${i.nombre}, ${cant(m.cantidad, i.unidad)}`);
    setOcupado(false);
  };
  const borrar = async (x) => {
    if (!(await confirmar(`Se borra ${ins.get(x.insumo_id)?.nombre}, ${cant(x.cantidad, ins.get(x.insumo_id)?.unidad)} del ${fechaCorta(x.fecha)}. Queda anotado en la bitácora.`, { titulo: 'Borrar registro', ok: 'Borrar', peligro: true }))) return;
    await intentar(async () => { await api.borrarMovimiento(x.id); await recargar(); }, 'Borrado');
  };
  return html`<${Cab} titulo="Entradas y merma por día" sub=${lista.length > 1 ? null : `Semana del ${nombreSemana(s.lunes)}.`} ayuda="Cada registro con su fecha y su nota. Lo que anotas aquí se suma en Captura.">
      ${lista.length > 1 ? html`<${SelSemana} semanas=${lista} valor=${s.id} onCambio=${elegir} />` : html`<${EstadoSemana} s=${s} />`}<//>
    <${Filtro} valor=${tipo} onCambio=${setTipo} opciones=${[{ v: 'entrada', t: 'Entradas' }, { v: 'merma', t: 'Merma' }]} />
    ${cerrado ? html`<div class="aviso ambar">${cerrado}</div>` : html`<form class="tarjeta form-mov" key=${tipo + n} onSubmit=${guardar}>
      <${Campo} t="Insumo"><select onChange=${(e) => setM({ ...m, insumo_id: Number(e.target.value) || null })}><${OpInsumos} insumos=${db.insumos.filter((x) => x.activo)} valor=${m.insumo_id} /></select><//>
      <${Campo} t=${`Cantidad${i ? ` (${uni(i.unidad)})` : ''}`} nota=${i && i.unidad !== 'PZA' && m.cantidad >= 500 ? `¿Son gramos? Va en ${i.unidad === 'KG' ? 'kilos' : 'litros'}.` : ''}><${NumInput} value=${m.cantidad} onInput=${(v) => setM({ ...m, cantidad: v })} /><//>
      <${Campo} t="Fecha"><input type="date" value=${m.fecha} min=${s.lunes} max=${masDias(s.lunes, 6)} onInput=${(e) => setM({ ...m, fecha: e.target.value })} /><//>
      <${Campo} t=${tipo === 'merma' ? 'Motivo' : 'Nota (opcional)'}><input value=${m.nota} maxlength="200" placeholder=${tipo === 'merma' ? 'Caducó, se cayó, mal estado…' : 'Proveedor, factura…'} onInput=${(e) => setM({ ...m, nota: e.target.value })} /><//>
      <button class="btn" disabled=${ocupado}>${tipo === 'entrada' ? 'Guardar entrada' : 'Guardar merma'}</button>
    </form>`}
    <${Tabla} filas=${filas} clave=${(x) => x.id} vacio=${tipo === 'entrada' ? 'Todavía no hay entradas esta semana.' : 'Todavía no hay merma esta semana.'} cols=${[
      { k: 'fecha', t: 'Fecha', f: (v) => fechaCorta(v) }, { k: 'insumo_id', t: 'Insumo', principal: true, v: (x) => ins.get(x.insumo_id)?.nombre },
      { k: 'cantidad', t: 'Cantidad', cls: 'der', f: (v, x) => cant(v, ins.get(x.insumo_id)?.unidad) }, { k: 'nota', t: tipo === 'merma' ? 'Motivo' : 'Nota' }, { k: 'correo', t: 'Quién' },
      ...(cerrado ? [] : [{ k: 'x', t: '', sort: false, cls: 'der', f: (_v, x) => html`<button class="x-mini" title="Borrar" aria-label=${`Borrar ${ins.get(x.insumo_id)?.nombre}`} onClick=${() => borrar(x)}>×</button>` }])]} />`;
}

const texto = (v) => (typeof v === 'number' ? String(round(v)) : '');
function Celda({ valor, ph, col, etiqueta, acumula, fijo, onGuardar, clase = '' }) {
  const [txt, setTxt] = useState(texto(valor)), [estado, setEstado] = useState('');
  // Lo guardado, si hay algo escrito sin guardar, y la fila de guardados: si se corrige rápido la misma celda, van en orden.
  const guardado = useRef(valor), sucio = useRef(false), cola = useRef(Promise.resolve());
  useEffect(() => { if (sucio.current) return; guardado.current = valor; setTxt(texto(valor)); setEstado(''); }, [valor]);
  const salir = (e) => {
    if (!sucio.current && estado !== 'mal') return;
    const t = e.target.value; sucio.current = false;
    cola.current = cola.current.then(async () => {
      const v = leerCelda(t, guardado.current, acumula);
      if (Number.isNaN(v)) { setEstado('mal'); toast(`Revisa ${etiqueta}: escribe solo números.`, 'error'); return; }
      const igual = acumula ? (v || 0) === (guardado.current || 0) : v === guardado.current;
      try { if (!igual) { await onGuardar(v, guardado.current); guardado.current = acumula && !v ? null : v; } }
      catch (x) { setEstado('mal'); toast(`${etiqueta}: ${x.message}`, 'error'); return; }
      if (!sucio.current) { setTxt(texto(guardado.current)); setEstado(igual ? '' : 'ok'); }
    });
    Captura.pendientes.add(cola.current); const p = cola.current; p.finally(() => Captura.pendientes.delete(p));
  };
  const tecla = (e) => {
    const paso = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!paso) return; e.preventDefault();
    const xs = [...document.querySelectorAll(`.rejilla input[data-c="${col}"]`)], sig = xs[xs.indexOf(e.target) + paso]; if (sig) sig.focus(); else if (e.key === 'Enter') e.target.blur();
  };
  if (fijo) return html`<span class=${'celda fija ' + clase}>${texto(valor) || ph || '—'}</span>`;
  return html`<span class=${`celda ${clase} ${estado}`}><input type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" data-c=${col} aria-label=${etiqueta} aria-invalid=${estado === 'mal'} title=${estado === 'mal' ? 'No se guardó' : null} value=${txt} placeholder=${ph}
    onFocus=${(e) => e.target.select()} onInput=${(e) => { sucio.current = true; setTxt(e.target.value); }} onBlur=${salir} onKeyDown=${tecla} /></span>`;
}

export function Captura({ db, api, rol, semana, elegir, recargar, parchar }) {
  const lista = capturables(db), s = lista.find((x) => x.id === semana?.id) || lista[0], admin = rol === 'admin';
  const [grupo, setGrupo] = useState(null), [q, setQ] = useState(''), [ocupado, setOcupado] = useState(false), [ver, setVer] = useCalc(), calc = admin && ver;
  const ev = useMemo(() => (calc && s ? new Map(evaluarSemana(db, s).filas.map((f) => [f.insumo_id, f])) : null), [db, s, calc]);
  const faltan = useRef(0);
  if (!s) return html`<${Cab} titulo="Captura" /><${SinSemana} rol=${rol} />`;
  const cerrado = bloqueo(s, rol), conteo = new Map(db.conteos.filter((c) => c.semana_id === s.id).map((c) => [c.insumo_id, c])), ini = iniciales(db, s), mov = sumarMovimientos(db, s.id);
  const contado = (i) => typeof conteo.get(i.id)?.final === 'number', de = (i) => i.grupo || 'Otros';
  const activos = db.insumos.filter((i) => i.activo), hechos = activos.filter(contado).length, grupos = [...new Set(activos.map(de))];
  faltan.current = activos.length - hechos;
  const g = grupos.includes(grupo) ? grupo : null, visibles = activos.filter((i) => (!g || de(i) === g) && coincide(q, i.nombre, i.grupo));
  const hoy = hoyISO(), fin = masDias(s.lunes, 6), fecha = hoy < s.lunes ? s.lunes : hoy > fin ? fin : hoy;
  const contar = async (i, campo, v) => {
    await api.guardarConteo(db.cocina.id, s.id, i.id, { [campo]: v });
    const es = (c) => c.semana_id === s.id && c.insumo_id === i.id;
    parchar((d) => ({ ...d, conteos: d.conteos.some(es) ? d.conteos.map((c) => (es(c) ? { ...c, [campo]: v } : c)) : [...d.conteos, { semana_id: s.id, insumo_id: i.id, inicial: null, final: null, cocido: null, crudos: null, [campo]: v }] }));
  };
  const mover = async (i, tipo, v, antes) => {
    try { await api.fijarTotal(db.cocina.id, { semana_id: s.id, insumo_id: i.id, tipo, total: v || 0, antes: antes || 0, fecha }); } catch (e) { recargar(); throw e; }
    // Se ve de inmediato con un solo registro; la recarga trae el detalle real.
    parchar((d) => ({ ...d, movimientos: [...d.movimientos.filter((m) => m.semana_id !== s.id || m.insumo_id !== i.id || m.tipo !== tipo), ...(v ? [{ id: 0, semana_id: s.id, insumo_id: i.id, tipo, cantidad: v, fecha, nota: null, correo: '' }] : [])] }));
    recargar();
  };
  const entregar = async () => {
    setOcupado(true);
    await Promise.all([...Captura.pendientes]); await new Promise((r) => setTimeout(r, 50)); // lo último que se escribió
    const mal = document.querySelector('.rejilla .celda.mal input');
    if (mal) { toast('Hay una cantidad que no se guardó. Corrígela antes de entregar.', 'error'); mal.focus(); }
    else if (faltan.current) toast(`Faltan ${faltan.current} insumos por contar en Final. Si no queda nada, escribe 0.`, 'error');
    else if (admin || (await confirmar('Después de entregarlo ya no podrás cambiar el conteo, las entradas ni la merma de esta semana.', { titulo: 'Entregar conteo', ok: 'Entregar' }))) await intentar(async () => { await api.entregar(s.id); await recargar(); }, 'Conteo entregado');
    setOcupado(false);
  };
  const cols = [['inicial', 'Inicial'], ['entrada', 'Entrada'], ['merma', 'Merma'], ['cocido', 'Cocido'], ['crudos', 'Crudo'], ['final', 'Final']], nCols = cols.length + 1 + (calc ? 4 : 0);
  const fila = (i) => {
    const c = conteo.get(i.id) || {}, x = ini.get(i.id), m = mov.get(i.id) || {}, f = ev && ev.get(i.id);
    const av = cerrado ? null : i.unidad !== 'PZA' && (m.entrada >= 500 || m.merma >= 500) ? `¿Lo escribiste en gramos? Va en ${i.unidad === 'KG' ? 'kilos' : 'litros'}.` : avisoConteo({ final: c.final, inicial: x.inicial, entrada: m.entrada, unidad: i.unidad });
    const celda = (k, t) => {
      const p = { col: k, etiqueta: `${t} de ${i.nombre}`, fijo: !!cerrado };
      // El inicial es el cierre anterior: se ve en gris y solo un administrador puede escribir otro encima.
      if (k === 'inicial') return html`<${Celda} ...${p} valor=${x.manual} ph=${texto(x.cadena)} clase=${x.corregido ? 'corregida' : ''} fijo=${p.fijo || (!admin && x.cadena !== null)} onGuardar=${(v) => contar(i, k, v)} />`;
      if (k === 'entrada' || k === 'merma') return html`<${Celda} ...${p} valor=${m[k] || null} ph="0" acumula onGuardar=${(v, a) => mover(i, k, v, a)} />`;
      return html`<${Celda} ...${p} valor=${c[k] ?? null} clase=${k === 'final' ? 'final' : ''} onGuardar=${(v) => contar(i, k, v)} />`;
    };
    const color = f && f.estado === 'FALTANTE' ? ' neg' : '', $ = f && (f.estado === 'FALTANTE' ? f.$faltante : f.estado === 'SOBRANTE' ? f.$sobrante : null);
    return html`<tr key=${`${s.id}-${i.id}`} class=${contado(i) ? 'hecha' : ''}><th scope="row"><b>${i.nombre}</b> <small>${uni(i.unidad)}</small>${f ? html`<div><${Estado} e=${f.estado} /></div>` : null}${av ? html`<div class="ambar-txt">${av}</div>` : null}</th>
      ${cols.map(([k, t]) => html`<td key=${k} data-l=${t} class=${'c-' + k}>${celda(k, t)}</td>`)}
      ${f ? html`<td class="calc pri" data-l="Vendido">${cant(f.venta === null ? null : f.venta / i.factor)}</td><td class=${'calc fuerte' + color} data-l="Dif.">${signoCant(f.dif)}</td><td class=${'calc' + color} data-l="% dif.">${f.pct === null ? '—' : fmt.pct(f.pct)}</td><td class=${'calc' + color} data-l="$">${pesos0($)}</td>` : null}</tr>`;
  };
  const gs = [...new Set(visibles.map(de))];
  return html`<${Cab} titulo="Captura" sub=${lista.length > 1 ? null : `Semana del ${nombreSemana(s.lunes)}.`} ayuda="Elige una celda, escribe y sigue con la de abajo. Se guarda solo. Enter o las flechas pasan al siguiente insumo; Tab, a la siguiente columna. Entrada y Merma son el total de la semana: si llegó más, escribe el nuevo total o +8 para sumar 8. Para poner fecha o motivo usa Entradas y merma por día. El inicial es el conteo final de la semana anterior.">
      ${lista.length > 1 ? html`<${SelSemana} semanas=${lista} valor=${s.id} onCambio=${elegir} />` : html`<${EstadoSemana} s=${s} />`}<//>
    ${cerrado ? html`<div class="aviso ambar">${cerrado}</div>` : null}
    <label class="escaner"><span class="escaner-ico"><${Icono} n="buscar" t=${20} /></span><input type="search" aria-label="Buscar insumo" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Buscar insumo" /></label>
    ${grupos.length > 1 ? html`<${Filtro} valor=${g} onCambio=${setGrupo} opciones=${[{ v: null, t: `Todos ${hechos}/${activos.length}` }, ...grupos.map((x) => { const y = activos.filter((i) => de(i) === x); return { v: x, t: `${x} ${y.filter(contado).length}/${y.length}` }; })]} />` : null}
    ${admin ? html`<div class="sem-barra der"><${SwitchCalc} v=${ver} onCambio=${setVer} /></div>` : null}
    ${visibles.length ? html`<div class="tabla-wrap rejilla-wrap"><table class=${'rejilla' + (calc ? ' con-calc' : '')}><thead><tr><th scope="col">Insumo</th>${cols.map(([, t]) => html`<th scope="col">${t}</th>`)}${calc ? ['Vendido', 'Dif.', '% dif.', '$'].map((t, k) => html`<th scope="col" class=${k ? '' : 'pri'}>${t}</th>`) : null}</tr></thead>
      ${gs.map((x) => html`<tbody key=${x}>${!g && gs.length > 1 ? html`<tr class="sep"><th colspan=${nCols} scope="rowgroup">${x}</th></tr>` : null}${visibles.filter((i) => de(i) === x).map(fila)}</tbody>`)}</table></div>` : html`<div class="vacio">Ningún insumo con ese nombre.</div>`}
    ${cerrado || s.entregado_en ? null : html`<div class="barra-pedido"><div><b>${hechos} de ${activos.length} contados</b><small>${hechos < activos.length ? 'Si de algo no queda nada, escribe 0 en Final.' : 'Listo para entregar.'}</small></div>
      <button class="btn" disabled=${ocupado} onClick=${entregar}>Entregar conteo</button></div>`}`;
}
Captura.pendientes = new Set();
