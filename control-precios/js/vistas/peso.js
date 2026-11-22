// Control de inventario por peso (botellas abiertas en barra): alta de la botella llena y cerrada, pesaje contra los shots
// vendidos en Wansoft, y lista de botellas con su merma. La lógica está en js/peso.js; la base recalcula todo al guardar.
import { html, useState, useMemo, fmt, Tabla, Chips, Cab, Campo, NumInput, Modal, SelProducto, Filtro, Badge, Ayuda, intentar, toast, confirmar } from '../ui.js';
import { insertar, actualizar, borrar } from '../datos.js';
import { hoyISO } from '../calc.js';
import { calcAlta, calcPesaje, baseDe, taraReferencia, densidadDe, resumenBotellas, SHOT_ML, TOLERANCIA } from '../peso.js';
import { buscarCodigo } from './inventario.js';
import { CampoUbicacion, useUbicacion, ubParaGuardar, nombreUbicacion } from './ubicacion-ui.js';
import { hayVariasUbicaciones } from '../ubicaciones.js';

const g = (v) => (typeof v === 'number' && Number.isFinite(v) ? `${fmt.num(v, Number.isInteger(v) ? 0 : 1)} g` : '');
const shots = (v) => (typeof v === 'number' && Number.isFinite(v) ? fmt.num(v, Number.isInteger(v) ? 0 : 1) : '');
const tolCfg = (cfg) => (Number.isFinite(cfg.peso_tolerancia) ? cfg.peso_tolerancia : TOLERANCIA);
const shotCfg = (cfg) => (cfg.shot_ml > 0 ? cfg.shot_ml : SHOT_ML);
const nombreBotella = (b) => `${b.producto || b.sku} · #${b.id}`;

/** Aviso cuando la base aún no tiene las tablas del control por peso. */
function SinBase({ titulo }) {
  return html`<div><${Cab} titulo=${titulo} />
    <div class="aviso ambar">Falta preparar la base para el control por peso. Hay que aplicar la actualización
      <span class="mono">migraciones/2026-11-22_control_por_peso.sql</span> en Supabase; después de eso esta pantalla queda lista.</div></div>`;
}

// ---------- Alta de botella ----------
function PesoAlta_({ db, cfg, recargar, ir }) {
  const [sku, setSku] = useState(null);
  const [unidad, setUnidad] = useState(null); // botella con código único Socaire (opcional)
  const [peso, setPeso] = useState(null);
  const [shotMl, setShotMl] = useState(shotCfg(cfg));
  const [sellada, setSellada] = useState(false);
  const [nota, setNota] = useState('');
  const [ub, setUb] = useUbicacion(db, 'peso');
  const [guardando, setGuardando] = useState(false);

  const p = db.productos.find((x) => x.sku === sku);
  const densidad = densidadDe(p, db.densidades);
  const taraRef = sku ? taraReferencia(db.botellas_peso, sku) : null;
  const r = p ? calcAlta({ ml: p.presentacion_ml, densidad, pesoLlenoG: peso, shotMl, sellada, taraRef, tolerancia: tolCfg(cfg) }) : null;

  const escanear = (codigo) => {
    const x = buscarCodigo(db, codigo);
    if (!x) return false; // no es un código: que la lista de productos atienda el Enter
    if (x.unidad) {
      if (db.botellas_peso.some((b) => b.unidad_id === x.unidad.id)) { toast('Esa botella ya está dada de alta en el control por peso.', 'error'); return true; }
      setUnidad(x.unidad);
    } else setUnidad(null);
    setSku(x.p.sku);
    return true;
  };
  const limpiar = () => { setSku(null); setUnidad(null); setPeso(null); setSellada(false); setNota(''); setShotMl(shotCfg(cfg)); };

  const guardar = async () => {
    if (!p) return toast('Elige el producto o escanea la botella.', 'error');
    if (!r.ok) return toast(r.errores[0], 'error');
    setGuardando(true);
    const fila = await intentar(() => insertar('cp_botellas_peso', [{
      sku: p.sku, producto: p.producto, categoria: p.categoria, unidad_id: unidad ? unidad.id : null, ubicacion_id: ubParaGuardar(db, ub),
      presentacion_ml: p.presentacion_ml, densidad, peso_lleno_g: peso, shot_ml: shotMl, sellada: true, nota: nota.trim() || null,
    }]), 'Botella dada de alta');
    setGuardando(false);
    if (fila) { limpiar(); await recargar(['peso', 'inventario']); }
  };

  return html`<div>
    <${Cab} titulo="Alta de botella" sub="Se pesa una sola vez, llena y cerrada, para saber cuánto pesa el vidrio."
      ayuda="La página convierte los ml de la botella a gramos con la densidad de su categoría (por ejemplo, 750 ml de tequila ≈ 712 g). Lo que marca la báscula menos ese líquido es el vidrio (tara). La tara se guarda y en cada pesaje se descuenta sola. Nunca se acepta una botella abierta: su tara saldría mal y, por salubridad, no debe entrar a la barra." />
    <div class="rejilla-res">
      <div class="tarjeta"><h3>Botella</h3>
        <${Campo} t="Producto" ayuda="Escribe el nombre, o escanea la etiqueta Socaire o el código de fábrica y presiona Enter.">
          <${SelProducto} productos=${db.productos} value=${sku} onChange=${(s) => { setSku(s); setUnidad(null); }} onCodigo=${escanear} /><//>
        ${unidad ? html`<p class="nota">Botella con código único <span class="mono">${unidad.serie}</span>: el alta y los pesajes quedan también en su historial.</p>` : null}
        ${p ? html`<dl class="resumen">
          <dt>Categoría</dt><dd>${p.categoria}</dd>
          <dt>Presentación</dt><dd>${p.presentacion_ml ? `${fmt.num(p.presentacion_ml)} ml` : 'sin dato'}</dd>
          <dt>Densidad</dt><dd>${densidad ? `${fmt.num(densidad, 2)} g/ml` : html`<button class="enlace" onClick=${() => ir('config')}>Falta: agrégala en Configuración</button>`}</dd>
          ${taraRef ? html`<dt>Vidrio de otras botellas</dt><dd>${g(taraRef)}</dd>` : null}
        </dl>` : null}
        <${CampoUbicacion} db=${db} value=${ub} onChange=${setUb} t="Barra / ubicación" />
      </div>
      <div class="tarjeta"><h3>Pesaje inicial</h3>
        <div class="rejilla2">
          <${Campo} t="Peso en báscula (g)" ayuda="Botella llena y cerrada, con tapa."><${NumInput} value=${peso} onInput=${setPeso} placeholder="ej. 1100" /><//>
          <${Campo} t="Tamaño del shot (ml)" ayuda=${`Por defecto ${fmt.num(shotCfg(cfg))} ml (Configuración). Cámbialo si esta barra usa otro jigger o receta.`}><${NumInput} value=${shotMl} onInput=${setShotMl} /><//>
        </div>
        <label class="check-linea"><input type="checkbox" checked=${sellada} onChange=${(e) => setSellada(e.target.checked)} />
          <span>Confirmo que la botella está <b>llena, cerrada y con su sello</b>. Una botella abierta no se puede dar de alta.</span></label>
        <${Campo} t="Nota (opcional)"><input value=${nota} onInput=${(e) => setNota(e.target.value)} /><//>
      </div>
      ${r && r.liquido_g !== undefined ? html`<div class="tarjeta"><h3>Resultado</h3>
        <dl class="resumen">
          <dt>Líquido</dt><dd>${g(r.liquido_g)}</dd>
          <dt>Vidrio (tara)</dt><dd><b>${g(r.tara_g)}</b></dd>
          <dt>Peso por shot</dt><dd>${g(r.gramos_shot)}</dd>
          <dt>Shots por botella</dt><dd>${r.shots}</dd>
        </dl>
      </div>` : null}
    </div>
    ${r && !r.ok && (peso || sellada) ? html`<div class="aviso rojo">${r.errores.map((e) => html`<div>${e}</div>`)}</div>` : null}
    <div class="barra-accion"><button class="btn" disabled=${guardando || !r || !r.ok} onClick=${guardar}>${guardando ? 'Guardando…' : 'Dar de alta'}</button></div>
  </div>`;
}

// ---------- Pesar botella ----------
function PesoPesar_({ db, cfg, recargar, sub, ir }) {
  const abiertas = db.botellas_peso.filter((b) => b.estado === 'En barra');
  const [id, setId] = useState(() => (abiertas.some((b) => String(b.id) === sub) ? Number(sub) : abiertas.length === 1 ? abiertas[0].id : null));
  const [peso, setPeso] = useState(null);
  const [vendidos, setVendidos] = useState(null);
  const [folio, setFolio] = useState('');
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);

  const b = abiertas.find((x) => x.id === id);
  const base = b ? baseDe(b, db.pesajes) : null;
  const r = b && peso ? calcPesaje({ botella: b, baseG: base, pesoBrutoG: peso, shotsVendidos: vendidos, tolerancia: tolCfg(cfg) }) : null;

  const escanear = (codigo) => {
    const x = buscarCodigo(db, codigo);
    const lista = x ? abiertas.filter((bb) => (x.unidad ? bb.unidad_id === x.unidad.id : bb.sku === x.p.sku)) : [];
    if (!lista.length) { toast('No hay una botella en barra con ese código.', 'error'); return; }
    setId(lista[0].id);
    if (lista.length > 1) toast(`Hay ${lista.length} botellas de ese producto en barra: revisa que sea la correcta.`);
  };

  const guardar = async () => {
    if (!b) return toast('Elige la botella.', 'error');
    if (!r || !r.ok) return toast(r ? r.errores[0] : 'Escribe lo que marca la báscula.', 'error');
    setGuardando(true);
    const ok = await intentar(() => insertar('cp_pesajes', [{ botella_id: b.id, fecha, peso_bruto_g: peso, shots_vendidos: vendidos, folio_wansoft: folio.trim() || null, nota: nota.trim() || null }]));
    setGuardando(false);
    if (!ok) return;
    const res = ok[0];
    toast(res.resultado === 'Cuadra' ? 'Pesaje guardado: cuadra' : `Pesaje guardado: ${res.resultado.toLowerCase()} de ${g(Math.abs(res.diferencia_g))}`, res.resultado === 'Merma' ? 'error' : 'ok');
    setPeso(null); setVendidos(null); setFolio(''); setNota('');
    await recargar(['peso', 'inventario']);
  };

  return html`<div>
    <${Cab} titulo="Pesar botella" sub="Compara lo que quedó en la botella contra los shots vendidos en Wansoft."
      ayuda="Teórico = lo que había en el pesaje anterior (o la botella llena) menos los shots vendidos por el peso de cada shot. Real = lo que marca la báscula menos el vidrio. Si la diferencia pasa la tolerancia de Configuración, se marca Merma (falta líquido: shots servidos de más, cortesías o ventas sin registrar) o Sobrante (sobra líquido: shots cobrados que no se sirvieron o mal capturados en Wansoft)." />
    ${!abiertas.length ? html`<div class="vacio">No hay botellas en barra. <button class="enlace" onClick=${() => ir('peso-alta')}>Da de alta una botella</button>.</div>` : html`
    <div class="rejilla-res">
      <div class="tarjeta"><h3>Botella</h3>
        <${Campo} t="Botella en barra"><select value=${id ?? ''} onChange=${(e) => setId(Number(e.target.value) || null)}>
          <option value="">Elige…</option>
          ${abiertas.map((x) => html`<option value=${x.id} selected=${x.id === id}>${nombreBotella(x)}${hayVariasUbicaciones(db.ubicaciones) ? ' · ' + nombreUbicacion(db, x.ubicacion_id) : ''}</option>`)}</select><//>
        <${Campo} t="O escanea su etiqueta"><input placeholder="Código y Enter" onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); escanear(e.target.value.trim()); e.target.value = ''; } }} /><//>
        ${b ? html`<dl class="resumen">
          <dt>Vidrio (tara)</dt><dd>${g(b.tara_g)}</dd>
          <dt>Peso por shot</dt><dd>${g(b.gramos_shot)} (${fmt.num(b.shot_ml)} ml)</dd>
          <dt>Líquido de partida</dt><dd>${g(base)} ≈ ${shots(base / b.gramos_shot)} shots</dd>
        </dl>` : null}
      </div>
      <div class="tarjeta"><h3>Pesaje</h3>
        <div class="rejilla2">
          <${Campo} t="Peso en báscula (g)" ayuda="La botella como está, con tapa o pourer si así se dio de alta."><${NumInput} value=${peso} onInput=${setPeso} /><//>
          <${Campo} t="Shots vendidos (Wansoft)" ayuda="Desde el pesaje anterior; 0 si no hubo."><${NumInput} value=${vendidos} onInput=${setVendidos} /><//>
          <${Campo} t="Corte o folio de Wansoft"><input value=${folio} onInput=${(e) => setFolio(e.target.value)} /><//>
          <${Campo} t="Fecha"><input type="date" value=${fecha} onInput=${(e) => setFecha(e.target.value)} /><//>
        </div>
        <${Campo} t="Nota (opcional)"><input value=${nota} onInput=${(e) => setNota(e.target.value)} /><//>
      </div>
      ${r && r.real_g !== undefined ? html`<div class="tarjeta"><h3>Cuadre <${Badge} v=${r.resultado} /></h3>
        <dl class="resumen">
          <dt>Teórico</dt><dd>${g(r.teorico_g)} · ${shots(r.shots_teoricos)} shots</dd>
          <dt>Real</dt><dd>${g(r.real_g)} · ${shots(r.shots_reales)} shots</dd>
          <dt>Diferencia</dt><dd class=${r.diferencia_g < 0 ? 'neg' : r.diferencia_g > 0 ? 'pos' : ''}>${r.diferencia_g > 0 ? '+' : ''}${g(r.diferencia_g)} · ${r.shots_diferencia > 0 ? '+' : ''}${shots(r.shots_diferencia)} shots</dd>
          <dt>Tolerancia</dt><dd>±${g(r.tolerancia_g)} (${fmt.pct(tolCfg(cfg), 0)})</dd>
        </dl>
      </div>` : null}
    </div>
    ${r && !r.ok ? html`<div class="aviso rojo">${r.errores.map((e) => html`<div>${e}</div>`)}</div>` : null}
    <div class="barra-accion"><button class="btn" disabled=${guardando || !b} onClick=${guardar}>${guardando ? 'Guardando…' : 'Guardar pesaje'}</button></div>`}
  </div>`;
}

// ---------- Botellas en barra ----------
function PesoBotellas_({ db, recargar, ir }) {
  const [ver, setVer] = useState('En barra');
  const [abierta, setAbierta] = useState(null);
  const filas = useMemo(() => resumenBotellas(db.botellas_peso, db.pesajes), [db.botellas_peso, db.pesajes]);
  const vista = filas.filter((x) => ver === 'Todas' || x.estado === ver);
  const enBarra = filas.filter((x) => x.estado === 'En barra');
  const conMerma = enBarra.filter((x) => x.resultado === 'Merma').length;
  const mermaShots = filas.reduce((a, x) => a + (x.merma_shots || 0), 0);
  const varias = hayVariasUbicaciones(db.ubicaciones);
  const cols = [
    { k: 'producto', t: 'Botella', principal: true, v: (x) => nombreBotella(x) },
    ...(varias ? [{ k: 'ubicacion_id', t: 'Ubicación', v: (x) => nombreUbicacion(db, x.ubicacion_id) }] : []),
    { k: 'fecha_alta', t: 'Alta', f: 'fecha' },
    { k: 'queda_g', t: 'Queda', f: (v, x) => `${g(v)} · ${shots(x.shots_quedan)} shots` },
    { k: 'queda_pct', t: '% lleno', f: 'pct' },
    { k: 'ultimo', t: 'Último pesaje', v: (x) => (x.ultimo ? x.ultimo.fecha : null), f: 'fecha' },
    { k: 'resultado', t: 'Resultado', f: (v) => (v ? html`<${Badge} v=${v} />` : 'Sin pesar') },
    { k: 'merma_shots', t: 'Merma (shots)', f: (v) => (v ? shots(v) : '') },
  ];
  const b = abierta ? filas.find((x) => x.id === abierta) : null;
  const pesajes = b ? (db.pesajes || []).filter((p) => p.botella_id === b.id).sort((x, y) => y.id - x.id) : [];

  const terminar = async () => {
    const ok = await intentar(() => actualizar('cp_botellas_peso', { id: b.id }, { estado: 'Terminada', fecha_fin: hoyISO() }), 'Botella marcada como terminada');
    if (ok) { setAbierta(null); await recargar(['peso']); }
  };
  const quitar = async () => {
    if (!(await confirmar(`¿Borrar el alta de ${nombreBotella(b)}? Solo se puede porque aún no tiene pesajes.`, { titulo: 'Borrar alta', ok: 'Borrar', peligro: true }))) return;
    const ok = await intentar(async () => { await borrar('cp_botellas_peso', { id: b.id }); return true; }, 'Alta borrada');
    if (ok) { setAbierta(null); await recargar(['peso']); }
  };

  return html`<div>
    <${Cab} titulo="Botellas en barra" sub="Lo que queda en cada botella abierta y su merma contra Wansoft.">
      <button class="btn" onClick=${() => ir('peso-pesar')}>Pesar botella</button><//>
    <${Chips} items=${[
      { v: enBarra.length, t: 'en barra', onClick: () => setVer('En barra') },
      { v: conMerma, t: 'con merma en el último pesaje', c: conMerma ? 'rojo' : '' },
      { v: shots(Math.abs(mermaShots)) || '0', t: 'shots de merma acumulada' },
    ]} />
    <${Filtro} valor=${ver} onCambio=${setVer} opciones=${[{ v: 'En barra', t: 'En barra' }, { v: 'Terminada', t: 'Terminadas' }, { v: 'Todas', t: 'Todas' }]} />
    <${Tabla} cols=${cols} filas=${vista} clave=${(x) => x.id} onFila=${(x) => setAbierta(x.id)} vacio=${ver === 'En barra' ? 'No hay botellas en barra. Da de alta una en la pestaña Alta de botella.' : 'Sin botellas.'} />
    ${b ? html`<${Modal} titulo=${nombreBotella(b)} onCerrar=${() => setAbierta(null)}>
      <dl class="resumen">
        <dt>Estado</dt><dd><${Badge} v=${b.estado} /></dd>
        <dt>Alta</dt><dd>${fmt.fecha(b.fecha_alta)} · ${g(b.peso_lleno_g)} lleno, densidad ${fmt.num(b.densidad, 2)}</dd>
        <dt>Vidrio (tara)</dt><dd>${g(b.tara_g)}</dd>
        <dt>Shot</dt><dd>${fmt.num(b.shot_ml)} ml = ${g(b.gramos_shot)} · ${b.shots} por botella</dd>
        <dt>Queda</dt><dd>${g(b.queda_g)} · ${shots(b.shots_quedan)} shots</dd>
      </dl>
      <h3>Pesajes</h3>
      <${Tabla} filas=${pesajes} clave=${(p) => p.id} vacio="Aún no se ha pesado." cols=${[
        { k: 'fecha', t: 'Fecha', f: 'fecha', principal: true },
        { k: 'shots_vendidos', t: 'Shots Wansoft', f: 'cant' },
        { k: 'teorico_g', t: 'Teórico', f: g },
        { k: 'real_g', t: 'Real', f: g },
        { k: 'diferencia_g', t: 'Diferencia', f: g },
        { k: 'resultado', t: 'Resultado', f: (v) => html`<${Badge} v=${v} />` },
        { k: 'folio_wansoft', t: 'Corte Wansoft' },
      ]} />
      <${Ayuda} t="Los pesajes no se editan">Cada pesaje queda guardado tal cual, para que el historial de la merma sea confiable. Si uno salió mal, anota uno nuevo con la nota de la corrección.<//>
      <div class="barra-accion">
        ${b.estado === 'En barra' ? html`<button class="btn" onClick=${() => ir('peso-pesar/' + b.id)}>Pesar</button>
          <button class="btn sec" onClick=${terminar}>Marcar terminada</button>` : null}
        ${!b.pesajes ? html`<button class="btn peligro" onClick=${quitar}>Borrar alta</button>` : null}
      </div>
    <//>` : null}
  </div>`;
}
export const PesoAlta = (props) => (props.db.botellas_peso ? html`<${PesoAlta_} ...${props} />` : html`<${SinBase} titulo="Alta de botella" />`);
export const PesoPesar = (props) => (props.db.botellas_peso ? html`<${PesoPesar_} ...${props} />` : html`<${SinBase} titulo="Pesar botella" />`);
export const PesoBotellas = (props) => (props.db.botellas_peso ? html`<${PesoBotellas_} ...${props} />` : html`<${SinBase} titulo="Botellas en barra" />`);
