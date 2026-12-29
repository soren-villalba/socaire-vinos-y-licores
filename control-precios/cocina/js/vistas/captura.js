// Lo que captura el operador: entradas y merma durante la semana, y el conteo final. Estas pantallas nunca muestran ventas, precios
// ni cuánto debería quedar (al operador la base tampoco se los entrega).
import { html, useState, useEffect, Cab, Filtro, NumInput, Campo, Tabla, intentar, toast, confirmar, fmt } from '../../../js/ui.js';
import { SelSemana, OpInsumos, EstadoSemana, cant, uni, coincide } from '../comun.js';
import { hoyISO, masDias, fechaCorta, iniciales, sumarMovimientos, avisoConteo } from '../calc.js';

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
  if (!s) return html`<${Cab} titulo="Entradas y merma" /><${SinSemana} rol=${rol} />`;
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
  return html`<${Cab} titulo="Entradas y merma" sub="Anota lo que llega y lo que se tira, el mismo día.">
      ${lista.length > 1 ? html`<${SelSemana} semanas=${lista} valor=${s.id} onCambio=${elegir} />` : html`<${EstadoSemana} s=${s} />`}<//>
    <${Filtro} valor=${tipo} onCambio=${setTipo} opciones=${[{ v: 'entrada', t: 'Entradas' }, { v: 'merma', t: 'Merma' }]} />
    ${cerrado ? html`<div class="aviso ambar">${cerrado}</div>` : html`<form class="tarjeta form-mov" key=${tipo + n} onSubmit=${guardar}>
      <${Campo} t="Insumo"><select onChange=${(e) => setM({ ...m, insumo_id: Number(e.target.value) || null })}><${OpInsumos} insumos=${db.insumos.filter((x) => x.activo)} valor=${m.insumo_id} /></select><//>
      <${Campo} t=${`Cantidad${i ? ` (${uni(i.unidad)})` : ''}`} ayuda=${i && i.unidad !== 'PZA' && m.cantidad >= 500 ? `¿Son gramos? Va en ${i.unidad === 'KG' ? 'kilos' : 'litros'}.` : ''}><${NumInput} value=${m.cantidad} onInput=${(v) => setM({ ...m, cantidad: v })} /><//>
      <${Campo} t="Fecha"><input type="date" value=${m.fecha} min=${s.lunes} max=${masDias(s.lunes, 6)} onInput=${(e) => setM({ ...m, fecha: e.target.value })} /><//>
      <${Campo} t=${tipo === 'merma' ? 'Motivo' : 'Nota (opcional)'}><input value=${m.nota} maxlength="200" placeholder=${tipo === 'merma' ? 'Caducó, se cayó, mal estado…' : 'Proveedor, factura…'} onInput=${(e) => setM({ ...m, nota: e.target.value })} /><//>
      <button class="btn" disabled=${ocupado}>${tipo === 'entrada' ? 'Guardar entrada' : 'Guardar merma'}</button>
    </form>`}
    <${Tabla} filas=${filas} clave=${(x) => x.id} vacio=${tipo === 'entrada' ? 'Todavía no hay entradas esta semana.' : 'Todavía no hay merma esta semana.'} cols=${[
      { k: 'fecha', t: 'Fecha', f: (v) => fechaCorta(v) }, { k: 'insumo_id', t: 'Insumo', principal: true, v: (x) => ins.get(x.insumo_id)?.nombre },
      { k: 'cantidad', t: 'Cantidad', cls: 'der', f: (v, x) => cant(v, ins.get(x.insumo_id)?.unidad) }, { k: 'nota', t: tipo === 'merma' ? 'Motivo' : 'Nota' }, { k: 'correo', t: 'Quién' },
      ...(cerrado ? [] : [{ k: 'x', t: '', sort: false, cls: 'der', f: (_v, x) => html`<button class="x-mini" title="Borrar" aria-label=${`Borrar ${ins.get(x.insumo_id)?.nombre}`} onClick=${() => borrar(x)}>×</button>` }])]} />`;
}

function CampoConteo({ valor, onGuardar, disabled, etiqueta }) {
  const [v, setV] = useState(valor), [estado, setEstado] = useState('');
  useEffect(() => { setV(valor); }, [valor]);
  const salir = async () => {
    if (v === valor || (v === null && valor === undefined)) return;
    if (v !== null && v < 0) { toast('La cantidad no puede ser negativa.', 'error'); return; }
    setEstado('…');
    try { await onGuardar(v); setEstado('ok'); } catch (e) { setEstado('mal'); toast(e.message, 'error'); }
  };
  if (disabled) return html`<b class="cc-fijo">${typeof valor === 'number' ? fmt.num(valor, Number.isInteger(valor) ? 0 : 3) : '—'}</b>`;
  return html`<span class=${'cc ' + (estado === 'mal' ? 'mal' : '')} onfocusout=${salir} onKeyDown=${(e) => {
    if (e.key !== 'Enter') return; e.preventDefault();
    const xs = [...document.querySelectorAll('.conteo input')]; const sig = xs[xs.indexOf(e.target) + 1]; if (sig) { sig.focus(); sig.select(); } else e.target.blur();
  }}><span class="oculto">${etiqueta}</span><${NumInput} value=${v ?? null} onInput=${setV} placeholder="0.00" />${estado === 'mal' ? html`<small class="rojo-txt">No se guardó</small>` : null}</span>`;
}

export function Conteo({ db, api, rol, semana, elegir, recargar, parchar }) {
  const s = rol === 'admin' ? semana : db.semanas.find((x) => x.id === semana?.id) || capturables(db)[0];
  const deEsta = s ? db.conteos.filter((c) => c.semana_id === s.id) : [];
  const [extras, setExtras] = useState(deEsta.some((c) => c.cocido || c.crudos)), [q, setQ] = useState(''), [ocupado, setOcupado] = useState(false);
  if (!s) return html`<${Cab} titulo="Conteo final" /><${SinSemana} rol=${rol} />`;
  const cerrado = bloqueo(s, rol), conteo = new Map(deEsta.map((c) => [c.insumo_id, c])), ini = iniciales(db, s), mov = sumarMovimientos(db, s.id);
  const activos = db.insumos.filter((i) => i.activo), hechos = activos.filter((i) => typeof conteo.get(i.id)?.final === 'number').length;
  const pideInicial = !cerrado && activos.some((i) => ini.get(i.id).cadena === null);
  const visibles = activos.filter((i) => coincide(q, i.nombre, i.grupo)), grupos = [...new Set(visibles.map((i) => i.grupo || 'Otros'))];
  const guardar = async (i, campo, v) => { 
    await api.guardarConteo(db.cocina.id, s.id, i.id, { [campo]: v });
    const es = (c) => c.semana_id === s.id && c.insumo_id === i.id;
    parchar((d) => ({ ...d, conteos: d.conteos.some(es) ? d.conteos.map((c) => (es(c) ? { ...c, [campo]: v } : c)) : [...d.conteos, { semana_id: s.id, insumo_id: i.id, inicial: null, final: null, cocido: null, crudos: null, [campo]: v }] }));
  };
  const entregar = async () => {
    if (hechos < activos.length) return toast(`Faltan ${activos.length - hechos} insumos por contar. Si no queda nada, escribe 0.`, 'error');
    if (rol !== 'admin' && !(await confirmar('Después de entregarlo ya no podrás cambiar el conteo, las entradas ni la merma de esta semana.', { titulo: 'Entregar conteo', ok: 'Entregar' }))) return;
    setOcupado(true); await intentar(async () => { await api.entregar(s.id); await recargar(); }, 'Conteo entregado'); setOcupado(false);
  };
  const semanas = rol === 'admin' ? db.semanas.slice(-4) : capturables(db);
  return html`<${Cab} titulo="Conteo final" sub="Pesa o cuenta lo que hay al cierre del domingo o el lunes antes de abrir. Se guarda solo al pasar al siguiente.">
      ${semanas.length > 1 ? html`<${SelSemana} semanas=${semanas} valor=${s.id} onCambio=${elegir} />` : html`<${EstadoSemana} s=${s} />`}<//>
    ${cerrado ? html`<div class="aviso ambar">${cerrado}</div>` : null}
    <div class="filtros-linea"><label class="campo buscar"><span>Buscar</span><input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Nombre del insumo" /></label>
      <label class="check"><input type="checkbox" checked=${extras} onChange=${(e) => setExtras(e.target.checked)} /> Hay producto cocido o crudo ya preparado</label></div>
    <div class="conteo">${grupos.map((g) => html`<section key=${g}><h3>${g}</h3>${visibles.filter((i) => (i.grupo || 'Otros') === g).map((i) => {
      const c = conteo.get(i.id) || {}, x = ini.get(i.id), av = cerrado ? null : avisoConteo({ final: c.final, inicial: x.inicial, entrada: mov.get(i.id)?.entrada, unidad: i.unidad });
      const campo = (k, t, clase = '') => html`<label class=${'cc-campo ' + clase}><small>${t}</small><${CampoConteo} etiqueta=${`${t} de ${i.nombre}`} valor=${c[k] ?? null} disabled=${!!cerrado} onGuardar=${(v) => guardar(i, k, v)} /></label>`;
      return html`<div class=${'cc-fila' + (typeof c.final === 'number' ? ' hecha' : '')} key=${i.id}><div class="cc-nom"><b>${i.nombre}</b><small>${uni(i.unidad)}</small>${av ? html`<span class="ambar-txt">${av}</span>` : null}</div>
        ${pideInicial && x.cadena === null ? campo('inicial', 'Había al empezar') : null}${extras ? [campo('cocido', 'Cocido'), campo('crudos', 'Crudo')] : null}${campo('final', 'Queda', 'final')}</div>`;
    })}</section>`)}</div>
    ${cerrado || s.entregado_en ? null : html`<div class="barra-pedido"><div><b>${hechos} de ${activos.length} contados</b><small>${hechos < activos.length ? 'Si de algo no queda nada, escribe 0.' : 'Listo para entregar.'}</small></div>
      <button class="btn" disabled=${ocupado} onClick=${entregar}>Entregar conteo</button></div>`}`;
}
