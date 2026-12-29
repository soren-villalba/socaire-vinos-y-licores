// Reporte: mayores faltantes, merma y tendencia. Lee la foto de las semanas cerradas; las abiertas se suman solo si se pide.
import { html, useState, useMemo, Cab, Chips, Tabla, Modal, Campo, Filtro, fmt } from '../../../js/ui.js';
import { Estado, cant, signoCant, pesos, pesos0, uni } from '../comun.js';
import { evaluarSemana, resumen, totales, mesDe, nombreMes, nombreSemana, fechaCorta } from '../calc.js';

const techo = (v) => { if (!(v > 0)) return 1; const m = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 4, 5, 8, 10].map((x) => x * m).find((x) => x >= v); };
function Globo({ g }) { return g ? html`<div class="globo" style=${`left:${g.x}%;top:${g.y}px`}>${g.filas.map(([v, t, c]) => html`<div>${c ? html`<i class=${c}></i>` : null}<b>${v}</b> <span>${t}</span></div>`)}</div>` : null; }

/** Barras: los mayores faltantes. medida '$' o '%'. */
function Mayores({ filas, medida, onVer }) {
  const val = (r) => (medida === '$' ? r.$faltante : r.pctFaltante), max = Math.max(...filas.map(val), 1e-9);
  return html`<div class="mayores">${filas.map((r) => html`<button class="may-fila" key=${r.insumo_id} onClick=${() => onVer(r.insumo_id)}
      title=${`${r.insumo.nombre}: faltaron ${cant(r.faltante, r.insumo.unidad)} (${fmt.pct(r.pctFaltante)} de lo que hubo)`}>
    <span class="may-nom">${r.insumo.nombre}<small>${cant(r.faltante, r.insumo.unidad)}${medida === '$' ? `, ${fmt.pct(r.pctFaltante)} de lo que hubo` : ''}</small></span>
    <span class="may-pista"><span class="may-barra" style=${`width:${Math.max(1, val(r) / max * 100)}%`}></span></span><b>${medida === '$' ? pesos0(val(r)) : fmt.pct(val(r))}</b></button>`)}</div>`;
}

/** Columnas apiladas por semana: faltante y merma en pesos. */
function Tendencia({ semanas }) {
  const [g, setG] = useState(null);
  const W = 720, H = 220, izq = 56, ab = 28, arr = 10, alto = H - ab - arr, max = techo(Math.max(...semanas.map((s) => s.$faltante + s.$merma)));
  const paso = (W - izq) / semanas.length, ancho = Math.min(24, paso * .6), y = (v) => arr + alto - v / max * alto, cada = Math.ceil(semanas.length / 9);
  const barra = (x, y0, h, clase, punta) => (h < .5 ? null : html`<path class=${clase} d=${punta ? `M${x} ${y0 + h}v${-Math.max(0, h - 4)}q0-${Math.min(4, h)} 4-${Math.min(4, h)}h${ancho - 8}q4 0 4 ${Math.min(4, h)}v${Math.max(0, h - 4)}z` : `M${x} ${y0}h${ancho}v${h}h${-ancho}z`} />`);
  return html`<div class="leyenda"><span><i class="c-falt"></i>Faltante</span><span><i class="c-merma"></i>Merma registrada</span></div>
    <div class="grafica" onMouseLeave=${() => setG(null)}><svg viewBox=${`0 0 ${W} ${H}`} role="img" aria-label="Faltante y merma en pesos por semana">
      ${[0, .5, 1].map((f) => html`<g><line class="eje" x1=${izq} x2=${W} y1=${y(max * f)} y2=${y(max * f)} /><text x=${izq - 8} y=${y(max * f) + 4} text-anchor="end">${pesos0(max * f)}</text></g>`)}
      ${semanas.map((s, k) => { const x = izq + paso * k + (paso - ancho) / 2, hf = s.$faltante / max * alto, hm = s.$merma / max * alto, sep = hf > 2 && hm > 2 ? 2 : 0;
        const ver = () => setG({ x: Math.min(80, Math.max(12, (izq + paso * (k + .5)) / W * 100)), y: 4, filas: [[nombreSemana(s.lunes), ''], [pesos0(s.$faltante), 'faltante', 'c-falt'], [pesos0(s.$merma), 'merma', 'c-merma'], [s.pctOk === null ? '—' : fmt.pct(s.pctOk, 0), 'en tolerancia']] });
        return html`<g class="col" tabIndex="0" onMouseEnter=${ver} onFocus=${ver} onBlur=${() => setG(null)}><rect class="zona" x=${izq + paso * k} y=${arr} width=${paso} height=${alto} />
          ${barra(x, y(s.$faltante), hf, 'c-falt', !(hm >= .5))}${barra(x, y(s.$faltante) - hm, hm - sep, 'c-merma', true)}
          ${k % cada === 0 ? html`<text x=${x + ancho / 2} y=${H - 8} text-anchor="middle">${fechaCorta(s.lunes)}</text>` : null}</g>`; })}</svg><${Globo} g=${g} /></div>`;
}

export function Reporte({ db, ir, elegir }) {
  const [abiertas, setAbiertas] = useState(false), [per, setPer] = useState(null), [med, setMed] = useState(null), [ver, setVer] = useState(null);
  const todas = useMemo(() => db.semanas.filter((s) => s.estado === 'cerrada' || abiertas).map((s) => ({ s, mes: mesDe(s.lunes), filas: evaluarSemana(db, s).filas })), [db, abiertas]);
  const meses = [...new Set(todas.map((x) => x.mes))].sort().reverse(), p = per || 'ult4';
  if (!todas.length) return html`<${Cab} titulo="Mayores faltantes" /><div class="vacio">El reporte aparece al cerrar la primera semana. ${db.semanas.length ? html`<button class="enlace" onClick=${() => setAbiertas(true)}>Ver un avance con la semana abierta</button>` : html`<a href="#/semana">Abrir una semana</a>`}</div>`;
  const elegidas = p === 'todo' ? todas : p.startsWith('ult') ? todas.slice(-Number(p.slice(3))) : todas.filter((x) => x.mes === p);
  const filas = elegidas.flatMap((x) => x.filas), t = totales(filas), r = resumen(filas);
  const medida = med || (t.$faltante > 0 ? '$' : '%'), orden = medida === '$' ? r : [...r].sort((a, b) => b.pctFaltante - a.pctFaltante);
  const mayores = orden.filter((x) => (medida === '$' ? x.$faltante : x.faltante) > 0).slice(0, 10);
  const tend = todas.slice(-12).map((x) => ({ lunes: x.s.lunes, ...totales(x.filas) })), hayPesos = tend.some((x) => x.$faltante || x.$merma);
  const sinPrecio = filas.length && !filas.some((f) => f.costo !== null), i = ver && r.find((x) => x.insumo_id === ver);
  return html`<${Cab} titulo="Mayores faltantes" sub="Dónde se está perdiendo producto y cuánto cuesta." ayuda="Faltante es lo que debía quedar según las ventas y no estaba al contar. Se suman también las diferencias pequeñas que están dentro de la tolerancia. Merma es lo que se registró como tirado. Se valúan al precio de compra vigente en cada semana." />
    <div class="filtros-linea"><${Campo} t="Periodo"><select value=${p} onChange=${(e) => setPer(e.target.value)}>${[['ult1', 'Última semana'], ['ult4', 'Últimas 4 semanas'], ['ult12', 'Últimas 12 semanas'], ...meses.map((m) => [m, nombreMes(m)]), ['todo', 'Todo']].map(([v, x]) => html`<option value=${v} selected=${v === p}>${x}</option>`)}</select><//>
      <label class="check"><input type="checkbox" checked=${abiertas} onChange=${(e) => setAbiertas(e.target.checked)} /> Incluir semanas abiertas</label></div>
    ${sinPrecio ? html`<div class="aviso ambar">En este periodo ningún insumo tenía precio, por eso no hay montos en pesos. <a href="#/insumos">Capturar precios</a>: contarán a partir de la siguiente semana que se cierre.</div>` : null}
    <${Chips} items=${[{ v: pesos0(t.$faltante), t: 'faltante', c: t.$faltante ? 'rojo' : '' }, { v: pesos0(t.$merma), t: 'merma registrada' }, { v: pesos0(t.$sobrante), t: 'sobrante' }, { v: t.pctOk === null ? '—' : fmt.pct(t.pctOk, 0), t: 'conteos en tolerancia' },
      ...(t.sinPrecio && !sinPrecio ? [{ v: t.sinPrecio, t: 'insumos sin precio', c: 'ambar', onClick: () => ir('insumos') }] : [])]} />
    <div class="tarjeta"><div class="tit-linea"><h3>Los que más faltan</h3><${Filtro} valor=${medida} onCambio=${setMed} opciones=${[{ v: '$', t: 'En dinero' }, { v: '%', t: 'En porcentaje' }]} /></div>
      ${mayores.length ? html`<${Mayores} filas=${mayores} medida=${medida} onVer=${setVer} />` : html`<div class="vacio">${medida === '$' ? 'Sin faltantes con precio en este periodo.' : 'Sin faltantes en este periodo.'}</div>`}</div>
    ${hayPesos && tend.length > 1 ? html`<div class="tarjeta"><h3>Por semana, en pesos (últimas ${tend.length})</h3><${Tendencia} semanas=${tend} /></div>` : null}
    <h3 class="sec-t">Todos los insumos</h3>
    <${Tabla} filas=${orden} clave=${(x) => x.insumo_id} onFila=${(x) => setVer(x.insumo_id)} cols=${[{ k: 'n', t: 'Insumo', principal: true, v: (x) => x.insumo.nombre }, { k: 'u', t: 'Unidad', v: (x) => uni(x.insumo.unidad) },
      { k: 'faltante', t: 'Faltante', cls: 'der', f: (v) => cant(v) }, { k: 'pctFaltante', t: '% faltante', cls: 'der', f: (v) => fmt.pct(v) }, { k: '$faltante', t: '$ faltante', cls: 'der fuerte', f: (v, x) => (x.sinPrecio && !v ? '—' : pesos(v)) },
      { k: 'sobrante', t: 'Sobrante', cls: 'der', f: (v) => cant(v) }, { k: 'merma', t: 'Merma', cls: 'der', f: (v) => cant(v) }, { k: '$merma', t: '$ merma', cls: 'der', f: (v, x) => (x.sinPrecio && !v ? '—' : pesos(v)) },
      { k: 'fuera', t: 'Semanas fuera de tolerancia', cls: 'der', f: (v, x) => (x.evaluadas ? `${v} de ${x.evaluadas}` : 'No se controla') }]} />
    ${i ? html`<${Modal} titulo=${i.insumo.nombre} ancho="640px" onCerrar=${() => setVer(null)}><${Tabla} filas=${elegidas.flatMap((x) => x.filas.filter((f) => f.insumo_id === ver).map((f) => ({ ...f, s: x.s }))).reverse()} onFila=${(f) => { elegir(f.s.id); ir('semana'); }} cols=${[
      { k: 'l', t: 'Semana', principal: true, v: (f) => f.s.lunes, f: (v) => nombreSemana(v) }, { k: 'teorico', t: 'Debería', cls: 'der', f: (v) => cant(v) }, { k: 'existencia', t: 'Contado', cls: 'der', f: (v) => cant(v) }, { k: 'dif', t: 'Diferencia', cls: 'der fuerte', f: (v) => signoCant(v) },
      { k: 'merma', t: 'Merma', cls: 'der', f: (v) => cant(v) }, { k: 'estado', t: 'Estado', f: (v) => html`<${Estado} e=${v} />` }]} /><//>` : null}`;
}
