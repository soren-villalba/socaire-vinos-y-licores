// Piezas compartidas por las pantallas de cocina.
import { html, fmt, useState } from '../../js/ui.js';
import { nombreSemana, masDias, lunesDe, hoyISO, primeraEditable } from './calc.js';

export const uni = (u) => ({ KG: 'kg', LT: 'L', PZA: 'pza' }[u] || u);
export const cant = (v, u) => (typeof v === 'number' ? `${fmt.num(v, Number.isInteger(v) ? 0 : 2)}${u ? ' ' + uni(u) : ''}` : '—');
export const signoCant = (v, u) => (typeof v === 'number' ? (v > 0 ? '+' : v < 0 ? '−' : '') + cant(Math.abs(v), u) : '—');
export const pesos = (v) => (typeof v === 'number' ? fmt.money(v) : '—');
export const pesos0 = (v) => (typeof v === 'number' ? '$' + fmt.num(Math.round(v), 0) : '—');
export const plural = (n, t) => `${n} ${t}${n === 1 ? '' : 's'}`;
export const sinAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const coincide = (t, ...campos) => { const h = sinAcento(campos.join(' ')); return sinAcento(t).split(/\s+/).every((w) => h.includes(w)); };

const ESTADO = { OK: ['verde', 'En tolerancia'], FALTANTE: ['rojo', 'Faltante'], SOBRANTE: ['ambar', 'Sobrante'], 'SIN CONTROL': ['gris', 'No se controla'], 'SIN INICIAL': ['gris', 'Falta inicial'],
  'SEMANA ABIERTA': ['gris', 'Sin conteo ni venta'], 'FALTA VENTA': ['gris', 'Falta venta'], 'FALTA FINAL': ['gris', 'Falta conteo'], 'SIN RECETA': ['gris', 'Ninguna receta lo usa'] };
export const Estado = ({ e }) => html`<span class=${'badge ' + (ESTADO[e] || ['gris'])[0]}>${(ESTADO[e] || [0, e])[1]}</span>`;
export const EstadoSemana = ({ s }) => html`<span class=${'badge ' + (s.estado === 'cerrada' ? 'gris' : s.entregado_en ? 'azul' : 'verde')}>${s.estado === 'cerrada' ? 'Cerrada' : s.entregado_en ? 'Conteo entregado' : 'Abierta'}</span>`;

export function SelSemana({ semanas, valor, onCambio, t = 'Semana' }) {
  return html`<label class="campo sel-semana"><span>${t}</span><select value=${valor || ''} onChange=${(e) => onCambio(Number(e.target.value))}>
    ${[...semanas].reverse().map((s) => html`<option value=${s.id} selected=${s.id === valor}>${nombreSemana(s.lunes)}${s.estado === 'abierta' ? ' · abierta' : ''}</option>`)}</select></label>`;
}

/** Lunes desde los que puede empezar un cambio de receta o precio. Un cambio nunca se ofrece para una semana cerrada. */
export function opcionesDesde(semanas, esPrimera) {
  const cerrada = semanas.filter((s) => s.estado === 'cerrada').map((s) => s.lunes).sort().pop(), actual = lunesDe(hoyISO());
  let p = primeraEditable(semanas);
  // La primera receta o precio cubre desde la semana siguiente a la última cerrada, aunque se abra después una semana atrasada.
  if (esPrimera && cerrada && masDias(cerrada, 7) < p) return { op: [masDias(cerrada, 7), ...opcionesDesde(semanas, false).op], def: masDias(cerrada, 7) };
  const fin = masDias(p > actual ? p : actual, 21), op = [];
  for (let l = p; l <= fin; l = masDias(l, 7)) op.push(l);
  return { op, def: esPrimera || p > actual ? p : actual };
}
export function SelDesde({ op, valor, onCambio, ayuda }) {
  return html`<label class="campo"><span>Aplica desde la semana del</span><select value=${valor} onChange=${(e) => onCambio(e.target.value)}>
    ${op.map((l) => html`<option value=${l} selected=${l === valor}>${nombreSemana(l)}</option>`)}</select><small>${ayuda || 'Las semanas anteriores se quedan como estaban.'}</small></label>`;
}

export function OpInsumos({ insumos, valor }) {
  const grupos = [...new Set(insumos.map((i) => i.grupo || 'Otros'))];
  return html`<option value="" selected=${!valor}>Elige un insumo…</option>${grupos.map((g) => html`<optgroup label=${g}>${insumos.filter((i) => (i.grupo || 'Otros') === g).map((i) => html`<option value=${i.id} selected=${i.id === valor}>${i.nombre} (${uni(i.unidad)})</option>`)}</optgroup>`)}`;
}

// El switch solo cambia lo que ve el administrador en este dispositivo; no toca ningún dato ni los permisos.
const CLAVE_CALC = 'coc_ver_calculado';
export function useCalc() {
  const [v, setV] = useState(() => { try { return localStorage.getItem(CLAVE_CALC) !== 'no'; } catch { return true; } });
  return [v, (x) => { setV(x); try { localStorage.setItem(CLAVE_CALC, x ? 'si' : 'no'); } catch { /* sin almacenamiento: dura mientras la pantalla está abierta */ } }];
}
export const SwitchCalc = ({ v, onCambio }) => html`<button type="button" class="tema-switch sem-switch" role="switch" aria-checked=${v} onClick=${() => onCambio(!v)}><span>Ver lo calculado</span><span class="pista" aria-hidden="true"><span class="perilla"></span></span></button>`;
