// Pesar varias botellas de corrido con el reporte de ventas de Wansoft pegado. La lógica está en js/wansoft.js.
// Nada se guarda hasta "Guardar pesajes"; la base vuelve a calcular cada pesaje con las mismas fórmulas.
import { html, useState, useMemo, fmt, Chips, Cab, Campo, NumInput, Badge, SelProducto, intentar, toast } from '../ui.js';
import { insertar } from '../datos.js';
import { hoyISO, round } from '../calc.js';
import { SHOT_ML, TOLERANCIA } from '../peso.js';
import { leerReporte, sugerir, aplicarMemoria, armarGrupos } from '../wansoft.js';
import { buscarCodigo } from './inventario.js';
import { CampoUbicacion, useUbicacion } from './ubicacion-ui.js';
import { hayVariasUbicaciones, ubicacionPrincipal, ubDeBotella } from '../ubicaciones.js';

const EJEMPLO = 'Producto\tCantidad\tImporte\nSHOT DON JULIO 70\t6\t$1,080.00\nABSOLUT\t3\t$390.00';
const MEMORIA = 'cp_wansoft_nombres';
const leerMemoria = () => { try { return JSON.parse(localStorage.getItem(MEMORIA)) || {}; } catch { return {}; } };
const n1 = (v) => { const x = round(v, 1); return fmt.num(x, Number.isInteger(x) ? 0 : 1); };
const nombres = (xs) => xs.map((x) => `${x.nombre} (${n1(x.cantidad)})`).join(', ');
const ESTADO = {
  'sin-pesar': ['gris', 'Sin pesar'], incompleto: ['ambar', 'Falta pesar otra botella'], 'por-revisar': ['ambar', 'Revisa el reporte'],
  error: ['rojo', 'No cuadra el dato'], listo: ['verde', 'Listo'],
};

function PesoCorte_({ db, cfg, recargar, ir }) {
  const [texto, setTexto] = useState('');
  const [reporte, setReporte] = useState(null); // null = aún no leído
  const [memoria, setMemoria] = useState(leerMemoria);
  const [pesos, setPesos] = useState({});
  const [guardadas, setGuardadas] = useState([]); // botellas ya guardadas con este reporte: no se vuelven a contar
  const [folio, setFolio] = useState('');
  const [fecha, setFecha] = useState(hoyISO());
  const [ub, setUb] = useUbicacion(db, 'peso');
  const [guardando, setGuardando] = useState(false);

  const shotMl = cfg.shot_ml > 0 ? cfg.shot_ml : SHOT_ML;
  const tolerancia = Number.isFinite(cfg.peso_tolerancia) ? cfg.peso_tolerancia : TOLERANCIA;
  const botellas = useMemo(() => {
    const principal = (ubicacionPrincipal(db.ubicaciones) || {}).id;
    const varias = hayVariasUbicaciones(db.ubicaciones);
    return db.botellas_peso.filter((b) => b.estado === 'En barra' && (!varias || ubDeBotella(b, principal) === ub))
      .sort((a, b) => String(a.producto || a.sku).localeCompare(String(b.producto || b.sku), 'es') || a.id - b.id);
  }, [db.botellas_peso, db.ubicaciones, ub]);
  const skus = useMemo(() => [...new Set(botellas.map((b) => b.sku))], [botellas]);
  // Productos para elegir a mano: solo los que tienen botella en barra
  const enBarra = useMemo(() => skus.map((s) => db.productos.find((p) => p.sku === s) || { sku: s, producto: (botellas.find((b) => b.sku === s) || {}).producto || s }), [skus, db.productos]);
  // Una botella puede seguir en barra aunque su producto ya no esté en el Catálogo
  const catalogo = useMemo(() => [...db.productos, ...enBarra.filter((p) => !db.productos.some((x) => x.sku === p.sku))], [db.productos, enBarra]);

  const sugeridas = useMemo(() => (reporte ? sugerir(reporte.lineas, catalogo, skus, shotMl) : []), [reporte, catalogo, skus, shotMl]);
  const lineas = useMemo(() => aplicarMemoria(sugeridas, memoria, skus), [sugeridas, memoria, skus]);
  const grupos = useMemo(() => armarGrupos({ botellas: botellas.filter((b) => !guardadas.includes(b.id)), pesajes: db.pesajes, lineas, pesos, tolerancia }),
    [botellas, guardadas, db.pesajes, lineas, pesos, tolerancia]);

  const porRevisar = lineas.filter((l) => l.contar === null);
  const cuentan = lineas.filter((l) => l.contar === true);
  const fuera = lineas.filter((l) => l.contar === false && l.motivo === 'fuera');
  const ajenas = lineas.filter((l) => l.contar === false && l.motivo !== 'fuera');
  const listos = grupos.filter((x) => x.estado === 'listo');
  const filasListas = listos.flatMap((x) => x.filas);
  const conMerma = filasListas.filter((f) => f.r.resultado === 'Merma').length;
  const anteriores = [...new Set(grupos.filter((x) => x.estado !== 'sin-pesar').flatMap((x) => x.filas).map((f) => ultimaFecha(db, f.botella)))].sort();
  const repetido = folio.trim() && filasListas.some((f) => db.pesajes.some((p) => p.botella_id === f.botella.id && p.folio_wansoft === folio.trim()));

  const decidir = (clave, cambios) => {
    const l = lineas.find((x) => x.clave === clave);
    const m = { ...memoria, [clave]: { sku: l.sku, contar: l.contar, ml: l.ml, ...cambios } };
    setMemoria(m);
    try { localStorage.setItem(MEMORIA, JSON.stringify(m)); } catch {}
  };
  const leer = () => {
    const r = leerReporte(texto, catalogo);
    if (!r.lineas.length) return toast('No encontré productos con cantidad en ese texto. Copia las columnas de producto y cantidad del reporte.', 'error');
    setReporte(r); setGuardadas([]);
  };
  const escanear = (codigo) => {
    const x = buscarCodigo(db, codigo);
    const b = x ? botellas.filter((y) => !guardadas.includes(y.id)).filter((y) => (x.unidad ? y.unidad_id === x.unidad.id : y.sku === x.p.sku)) : [];
    if (!b.length) return toast('No hay una botella por pesar con ese código.', 'error');
    const destino = b.find((y) => !pesos[y.id]) || b[0];
    if (b.length > 1) toast(`Hay ${b.length} botellas de ese producto: revisa que sea la #${destino.id}.`);
    setTimeout(() => { const el = document.querySelector(`#peso-b${destino.id} input`); if (el) { el.focus(); el.select(); } }, 50);
  };
  const guardar = async () => {
    setGuardando(true);
    const filas = listos.flatMap((x) => x.filas.map((f) => ({
      botella_id: f.botella.id, fecha, peso_bruto_g: f.peso, shots_vendidos: f.shots, folio_wansoft: folio.trim() || null,
      nota: x.filas.length > 1 ? `Reporte de Wansoft: ${n1(x.shots)} shots repartidos entre ${x.filas.length} botellas` : 'Reporte de Wansoft',
    })));
    // Una sola inserción: si la base rechaza una botella, no se guarda ninguna.
    const ok = await intentar(() => insertar('cp_pesajes', filas));
    if (ok) {
      const mermas = ok.filter((p) => p.resultado === 'Merma').length;
      toast(`${ok.length} ${ok.length === 1 ? 'pesaje guardado' : 'pesajes guardados'}${mermas ? `, ${mermas} con merma` : ''}`, mermas ? 'error' : 'ok');
      const ids = ok.map((p) => p.botella_id);
      setGuardadas((g) => [...g, ...ids]);
      setPesos((p) => Object.fromEntries(Object.entries(p).filter(([id]) => !ids.includes(Number(id)))));
      await recargar(['peso', 'inventario']);
    }
    setGuardando(false);
  };

  const cab = html`<${Cab} titulo="Pesar con reporte" sub="Pega las ventas de Wansoft y pesa las botellas de corrido."
    ayuda="El reporte debe cubrir desde el pesaje anterior hasta ahora y ser solo de esta barra. La página busca en él los productos que tienen botella en barra y suma sus shots. Si hay varias botellas del mismo producto, hay que pesarlas todas: Wansoft no dice de cuál salió cada shot, así que se reparten según lo que bajó cada una. Lo que decidas de un nombre se recuerda en este equipo para el siguiente corte." />`;
  if (!db.botellas_peso.some((b) => b.estado === 'En barra')) return html`<div>${cab}<div class="vacio">No hay botellas en barra. <button class="enlace" onClick=${() => ir('peso-alta')}>Da de alta una botella</button>.</div></div>`;

  return html`<div>${cab}
    <div class="tarjeta"><h3>1. Reporte de Wansoft</h3>
      <div class="rejilla2">
        <${Campo} t="Corte o folio de Wansoft"><input value=${folio} onInput=${(e) => setFolio(e.target.value)} /><//>
        <${Campo} t="Fecha"><input type="date" value=${fecha} onInput=${(e) => setFecha(e.target.value)} /><//>
        <${CampoUbicacion} db=${db} value=${ub} onChange=${setUb} t="Barra / ubicación" />
      </div>
      ${!reporte ? html`
        <${Campo} t="Ventas por producto" ayuda="Copia las filas desde Excel, con sus encabezados, y pégalas aquí. Los totales y la comida se ignoran.">
          <textarea class="pegar-texto" rows="7" value=${texto} onInput=${(e) => setTexto(e.target.value)} placeholder=${EJEMPLO}></textarea><//>
        <div class="barra-accion"><button class="btn" disabled=${!texto.trim()} onClick=${leer}>Leer reporte</button></div>`
      : html`<div class="corte-leido">
        <${Chips} items=${[{ v: cuentan.length, t: 'nombres que cuentan' }, { v: porRevisar.length, t: 'por revisar', c: porRevisar.length ? 'ambar' : '' }, { v: fuera.length, t: 'vendidos sin botella en barra' }]} />
        ${!reporte.conEncabezado ? html`<div class="aviso ambar">El texto no trae encabezados de producto y cantidad: tomé como cantidad el número junto al nombre. Revisa que los shots sean correctos.</div>` : null}
        ${porRevisar.length ? html`<div class="pegar-lista">${porRevisar.map((l) => html`<${Renglon} key=${l.clave} l=${l} enBarra=${enBarra} shotMl=${shotDe(botellas, l.sku, shotMl)} decidir=${decidir} />`)}</div>` : null}
        ${cuentan.length ? html`<details class="corte-det"><summary>Lo que se cuenta (${cuentan.length})</summary>
          ${cuentan.map((l) => html`<div class="corte-linea" key=${l.clave}><span>${l.nombre} <small class="tenue">→ ${(enBarra.find((p) => p.sku === l.sku) || {}).producto}</small></span>
            <span>${n1(l.cantidad)}${l.ml ? ` × ${n1(l.ml)} ml` : ''}</span><button class="enlace" onClick=${() => decidir(l.clave, { contar: null })}>Cambiar</button></div>`)}</details>` : null}
        ${fuera.length ? html`<details class="corte-det"><summary>Vendidos sin botella en barra (${fuera.length})</summary><p class="nota">${nombres(fuera)}. Si se sirvieron de una botella abierta, falta darla de alta.</p></details>` : null}
        ${ajenas.length || reporte.sinCantidad.length ? html`<details class="corte-det"><summary>Lo que no se cuenta (${ajenas.length + reporte.sinCantidad.length})</summary>
          ${ajenas.map((l) => html`<div class="corte-linea" key=${l.clave}><span>${l.nombre}</span><span>${n1(l.cantidad)}</span><button class="enlace" onClick=${() => decidir(l.clave, { contar: null })}>Contar</button></div>`)}
          ${reporte.sinCantidad.length ? html`<p class="nota">Sin cantidad: ${reporte.sinCantidad.join(', ')}</p>` : null}</details>` : null}
        <div class="barra-accion"><button class="btn sec" onClick=${() => setReporte(null)}>Cambiar el reporte</button></div></div>`}
    </div>

    <div class="tarjeta"><h3>2. Peso de cada botella</h3>
      <${Campo} t="Escanea una etiqueta para ir a su botella (opcional)"><input placeholder="Código y Enter" onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); escanear(e.target.value.trim()); e.target.value = ''; } }} /><//>
      ${anteriores.length > 1 ? html`<div class="aviso ambar">Estas botellas no se pesaron por última vez el mismo día (${anteriores.map(fmt.fecha).join(', ')}). El reporte solo sirve para las que se pesaron cuando empieza su periodo.</div>` : null}
      ${!grupos.length ? html`<div class="vacio">${guardadas.length ? 'Ya se guardaron todas las botellas de esta barra.' : 'No hay botellas en esta barra.'}</div>` : null}
      ${grupos.map((x) => html`<div class="corte-grupo" key=${x.sku}>
        <div class="corte-tit"><b>${x.producto}</b>${reporte ? html`<span class="tenue">${x.ml ? `${n1(x.shots)} shots en el reporte` : 'No aparece en el reporte: 0 shots'}</span>` : null}
          ${reporte ? html`<span class=${'badge ' + ESTADO[x.estado][0]}>${ESTADO[x.estado][1]}</span>` : null}</div>
        ${x.filas.map((f) => html`<div class="corte-bot" id=${'peso-b' + f.botella.id} key=${f.botella.id}>
          <span class="tenue">#${f.botella.id} · ${db.pesajes.some((p) => p.botella_id === f.botella.id) ? 'último pesaje' : 'alta'} ${fmt.fecha(ultimaFecha(db, f.botella))} · tenía ${n1(f.base / f.botella.gramos_shot)} shots</span>
          <${Campo} t="Peso en báscula (g)"><${NumInput} value=${f.peso} onInput=${(v) => setPesos((p) => ({ ...p, [f.botella.id]: v }))} /><//>
          <span class="corte-res">${reporte && f.r && f.r.resultado ? html`<${Badge} v=${f.r.resultado} /> <small class=${f.r.diferencia_g < 0 ? 'neg' : f.r.diferencia_g > 0 ? 'pos' : ''}>${f.r.diferencia_g > 0 ? '+' : ''}${n1(f.r.shots_diferencia)} shots</small>` : null}</span>
        </div>`)}
        ${reporte && x.errores.length ? html`<div class="aviso rojo">${x.errores.map((e) => html`<div>${e}</div>`)}</div>` : null}
      </div>`)}
    </div>
    ${repetido ? html`<div class="aviso ambar">Alguna de estas botellas ya tiene un pesaje con el corte ${folio.trim()}. Si lo guardas otra vez, sus shots se cuentan dos veces.</div>` : null}
    <div class="barra-accion"><button class="btn" disabled=${guardando || !reporte || !listos.length} onClick=${guardar}>${guardando ? 'Guardando…' : `Guardar pesajes (${filasListas.length})`}</button>
      ${conMerma ? html`<span class="corte-merma neg">${conMerma} con merma</span>` : null}</div>
  </div>`;
}

const shotDe = (botellas, sku, def) => Number((botellas.find((b) => b.sku === sku) || {}).shot_ml) || def;
const ultimaFecha = (db, b) => {
  const ps = db.pesajes.filter((p) => p.botella_id === b.id);
  return ps.length ? ps.reduce((a, p) => (p.id > a.id ? p : a)).fecha : b.fecha_alta;
};

/** Un nombre del reporte que la persona debe decidir: de qué botella sale y cuántos ml lleva cada venta. */
function Renglon({ l, enBarra, shotMl, decidir }) {
  const [sku, setSku] = useState(l.sku);
  const [ml, setMl] = useState(l.ml);
  const contar = () => {
    if (!enBarra.some((p) => p.sku === sku)) return toast('Elige de qué botella en barra sale.', 'error');
    if (ml !== null && !(ml > 0)) return toast('Los ml por venta deben ser mayores a 0.', 'error');
    decidir(l.clave, { sku, contar: true, ml });
  };
  return html`<div class="pegar-fila">
    <div class="pf-orig"><b>${l.nombre}</b> <small>Cantidad: ${n1(l.cantidad)}${l.motivo === 'botella' ? ' · parece una botella completa, no un shot' : ''}</small></div>
    <div class="corte-datos">
      <${SelProducto} productos=${enBarra} value=${sku} onChange=${setSku} placeholder="¿De qué botella sale?" />
      <${Campo} t="ml por venta"><${NumInput} value=${ml} onInput=${setMl} placeholder=${n1(shotMl)} /><//>
      <button class="btn mini sec" onClick=${contar}>Contar</button>
      <button class="btn mini sec" onClick=${() => decidir(l.clave, { contar: false })}>No contar</button>
    </div>
  </div>`;
}

export const PesoCorte = (props) => (props.db.botellas_peso ? html`<${PesoCorte_} ...${props} />`
  : html`<div><${Cab} titulo="Pesar con reporte" /><div class="aviso ambar">Falta preparar la base para el control por peso (migración <span class="mono">2026-11-22_control_por_peso.sql</span>).</div></div>`);
