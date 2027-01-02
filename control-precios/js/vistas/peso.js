// Control de inventario por peso (botellas abiertas en barra): alta de la botella llena y cerrada, pesaje contra los shots
// vendidos en Wansoft, y lista de botellas con su merma. La lógica está en js/peso.js; la base recalcula todo al guardar.
import { html, useState, useMemo, useRef, fmt, Tabla, Chips, Cab, Campo, Info, NumInput, Modal, SelProducto, Filtro, Badge, Ayuda, intentar, toast, confirmar } from '../ui.js';
import { insertar, actualizar, borrar, rpc } from '../datos.js';
import { hoyISO } from '../calc.js';
import { calcAlta, taraReferencia, densidadDe, resumenBotellas, SHOT_ML, TOLERANCIA,
  skuNuevo, parecidos, pareceCodigoBarras, validarProductoNuevo, PRESENTACIONES_ML } from '../peso.js';
import { buscarCodigo } from './inventario.js';
import { CampoUbicacion, useUbicacion, ubParaGuardar, nombreUbicacion } from './ubicacion-ui.js';
import { hayVariasUbicaciones, cfgDeBarra, clienteDeUbicacion, dbDeCliente } from '../ubicaciones.js';

const ES_ETIQUETA = /^(\d{16})$/;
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
// Producto en el Catálogo: se elige o se escanea. Producto que no está: se da de alta ahí mismo (nombre, categoría, ml y,
// si se escaneó, su código de barras), sin tocar existencias. Después de guardar, el producto se queda elegido para pesar
// la siguiente botella igual (captura en serie en el celular); "Otro producto" lo limpia.
function PesoAlta_({ db: todo, recargar, ir }) {
  const [ub, setUb] = useUbicacion(todo, 'peso');
  const db = useMemo(() => dbDeCliente(todo, clienteDeUbicacion(todo, ub)), [todo, ub]); // solo lo que puede usar el cliente de esta barra
  const cfg = cfgDeBarra(db, ub); // el shot y la tolerancia son de cada barra
  const [sku, setSku] = useState(null);
  const [unidad, setUnidad] = useState(null); // botella con código único Socaire (opcional)
  const [nuevo, setNuevo] = useState(null);   // { producto, categoria, ml, codigo, densidad } cuando no está en el Catálogo
  const [creado, setCreado] = useState(null); // producto recién creado, mientras llega la recarga del Catálogo
  const [peso, setPeso] = useState(null);
  const [shotMl, setShotMl] = useState(shotCfg(cfg));
  const [sellada, setSellada] = useState(false);
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [serie, setSerie] = useState(0); // botellas dadas de alta en esta captura
  const refPeso = useRef(null);

  const enCat = db.productos.find((x) => x.sku === sku) || (creado && creado.sku === sku ? creado : null);
  const catDens = (cat) => densidadDe({ categoria: cat }, db.densidades);
  const densNuevo = nuevo ? (catDens(nuevo.categoria) || nuevo.densidad) : null;
  const p = nuevo ? { sku: null, producto: nuevo.producto, categoria: nuevo.categoria, presentacion_ml: nuevo.ml } : enCat;
  const densidad = nuevo ? densNuevo : densidadDe(p, db.densidades);
  const taraRef = sku && !nuevo ? taraReferencia(db.botellas_peso, sku) : null;
  const errNuevo = nuevo ? validarProductoNuevo({ ...nuevo, densidad: densNuevo }, db.productos) : [];
  const iguales = useMemo(() => (nuevo ? parecidos({ producto: nuevo.producto, ml: nuevo.ml }, db.productos) : []), [nuevo, db.productos]);
  const r = p && (!nuevo || nuevo.ml > 0) ? calcAlta({ ml: p.presentacion_ml, densidad, pesoLlenoG: peso, shotMl, sellada, taraRef, tolerancia: tolCfg(cfg) }) : null;
  const listo = r && r.ok && !errNuevo.length;
  const porCategoria = (db.categorias || []).map((c) => c.nombre);

  const abrirNuevo = (texto = '') => {
    const cod = pareceCodigoBarras(texto) ? texto.replace(/[\s-]/g, '') : '';
    setSku(null); setUnidad(null); setCreado(null);
    setNuevo({ producto: cod ? '' : texto, categoria: porCategoria.includes('Tequila') ? 'Tequila' : porCategoria[0] || '', ml: 750, codigo: cod, densidad: null });
  };
  const setN = (k) => (v) => setNuevo((n) => ({ ...n, [k]: v }));

  const escanear = (codigo) => {
    const x = buscarCodigo(db, codigo);
    if (!x && db.sucursal && ES_ETIQUETA.test(codigo.trim())) { toast('Esa etiqueta no es de esta sucursal.', 'error'); return true; }
    if (!x) {
      if (!pareceCodigoBarras(codigo)) return false; // no es un código: que la lista de productos atienda el Enter
      abrirNuevo(codigo); toast('Ese código no está en el Catálogo: escribe el nombre para darlo de alta.');
      return true;
    }
    if (x.unidad) {
      if (db.botellas_peso.some((b) => b.unidad_id === x.unidad.id)) { toast('Esa botella ya está dada de alta en el control por peso.', 'error'); return true; }
      setUnidad(x.unidad);
    } else setUnidad(null);
    setNuevo(null); setSku(x.p.sku);
    setTimeout(() => refPeso.current && refPeso.current.querySelector('input').focus(), 50);
    return true;
  };
  const limpiarBotella = () => { setUnidad(null); setPeso(null); setSellada(false); setNota(''); };
  const otroProducto = () => { setSku(null); setNuevo(null); setCreado(null); limpiarBotella(); setShotMl(shotCfg(cfg)); };

  // Producto mínimo en el Catálogo (+ su código de barras). Regresa el producto o null si falló.
  const crearProducto = async () => {
    if (db.sucursal) return (await intentar(() => rpc('cp_suc_producto', { p_ubicacion: db.sucursal, p: { producto: nuevo.producto, categoria: nuevo.categoria, presentacion_ml: nuevo.ml, codigo: nuevo.codigo } }))) || null;
    const datos = { sku: skuNuevo(todo.productos), producto: nuevo.producto.trim(), categoria: nuevo.categoria, presentacion_ml: nuevo.ml,
      notas: 'Alta desde Control por peso (' + hoyISO() + '). Completar precio y datos en Catálogo.' };
    const fila = await intentar(() => insertar('cp_productos', [datos]));
    if (!fila) return null;
    const cod = (nuevo.codigo || '').replace(/[\s-]/g, '');
    if (cod && !(todo.codigos || []).some((c) => c.codigo === cod)) {
      await intentar(() => insertar('cp_codigos', [{ sku: datos.sku, codigo: cod, tipo: 'botella', unidades: 1 }]));
    }
    return fila[0] || datos;
  };

  const guardar = async () => {
    if (!p) return toast('Elige el producto, escanea la botella o da de alta el producto nuevo.', 'error');
    if (errNuevo.length) return toast(errNuevo[0], 'error');
    if (!r.ok) return toast(r.errores[0], 'error');
    setGuardando(true);
    let prod = enCat;
    if (nuevo) {
      prod = await crearProducto();
      if (!prod) { setGuardando(false); return; }
      setCreado(prod); setSku(prod.sku); setNuevo(null);
    }
    const fila = await intentar(() => insertar('cp_botellas_peso', [{
      sku: prod.sku, producto: prod.producto, categoria: prod.categoria, unidad_id: unidad ? unidad.id : null, ubicacion_id: ubParaGuardar(db, ub),
      presentacion_ml: prod.presentacion_ml, densidad, peso_lleno_g: peso, shot_ml: shotMl, sellada: true, nota: nota.trim() || null,
    }]), nuevo ? `Producto ${prod.sku} creado y botella dada de alta` : 'Botella dada de alta');
    setGuardando(false);
    if (nuevo || fila) await recargar(nuevo ? ['productos', 'inventario', 'peso'] : ['peso', 'inventario']);
    if (fila) {
      setSerie((n) => n + 1); limpiarBotella();
      setTimeout(() => refPeso.current && refPeso.current.querySelector('input').focus(), 50);
    }
  };

  return html`<div>
    <${Cab} titulo="Alta de botella" ayuda="Se pesa una sola vez, llena y cerrada, para saber cuánto pesa el vidrio. La página convierte los ml de la botella a gramos con la densidad de su categoría (por ejemplo, 750 ml de tequila ≈ 712 g). Lo que marca la báscula menos ese líquido es el vidrio (tara). La tara se guarda y en cada pesaje se descuenta sola. Nunca se acepta una botella abierta: su tara saldría mal y, por salubridad, no debe entrar a la barra. Si el producto no está en el Catálogo, se da de alta aquí mismo con nombre, categoría y ml; no cambia existencias." />
    ${serie ? html`<div class="aviso">Llevas <b>${serie}</b> ${serie === 1 ? 'botella' : 'botellas'} en esta captura. ${p ? html`El producto se queda elegido para la siguiente botella igual. <button class="enlace" onClick=${otroProducto}>Otro producto</button>` : null}</div>` : null}
    <div class="rejilla-res">
      <div class="tarjeta"><h3>Botella</h3>
        ${nuevo ? html`
          <p class="nota">Producto nuevo<${Info}>No está en el Catálogo. Se da de alta con lo mínimo${db.sucursal ? '' : '; el precio se completa después en Catálogo'}.<//></p>
          <${Campo} t="Nombre del producto" ayuda="Marca y variedad, por ejemplo Don Julio 70.">
            <input value=${nuevo.producto} autoFocus onInput=${(e) => setN('producto')(e.target.value)} /><//>
          ${iguales.length ? html`<div class="aviso ambar">Ya hay productos parecidos. Si es uno de estos, elígelo:${iguales.map((x) => html`<div key=${x.sku}><button class="enlace" onClick=${() => { otroProducto(); setSku(x.sku); }}>${x.producto}${x.presentacion_ml ? ` · ${fmt.num(x.presentacion_ml)} ml` : ''}</button></div>`)}</div>` : null}
          <${Campo} t="Categoría"><select value=${nuevo.categoria} onChange=${(e) => setN('categoria')(e.target.value)}>
            ${porCategoria.map((c) => html`<option value=${c} selected=${c === nuevo.categoria}>${c}</option>`)}</select><//>
          ${!catDens(nuevo.categoria) ? html`<${Campo} t="Densidad (g/ml)" ayuda="Esta categoría no tiene densidad en Configuración de precios. Destilados ≈ 0.95, vinos ≈ 0.99, licores dulces ≈ 1.1.">
            <${NumInput} value=${nuevo.densidad} onInput=${setN('densidad')} placeholder="ej. 0.95" /><//>` : null}
          <${Campo} t="Presentación (ml)"><${NumInput} value=${nuevo.ml} onInput=${setN('ml')} />
            <div class="ml-rapido">${PRESENTACIONES_ML.map((m) => html`<button type="button" class=${'btn mini sec' + (Number(nuevo.ml) === m ? ' on' : '')} onClick=${() => setN('ml')(m)}>${fmt.num(m)}</button>`)}</div><//>
          <${Campo} t="Código de barras (opcional)" ayuda="Escanéalo: así la siguiente botella igual se reconoce sola.">
            <input value=${nuevo.codigo} inputmode="numeric" onInput=${(e) => setN('codigo')(e.target.value.trim())} onKeyDown=${(e) => { if (e.key === 'Enter') e.preventDefault(); }} /><//>
          <button class="enlace" onClick=${otroProducto}>Cancelar y buscar en el Catálogo</button>
        ` : html`
          <${Campo} t="Producto" ayuda=${`Escribe el nombre, o escanea la etiqueta Socaire o el código de fábrica y presiona Enter. Si no está en el Catálogo, elige Dar de alta como producto nuevo.`}>
            <${SelProducto} productos=${db.productos} value=${sku} onChange=${(s) => { setSku(s); setUnidad(null); }} onCodigo=${escanear} onNuevo=${abrirNuevo} alEscribir /><//>
          ${!p ? html`<button class="enlace" onClick=${() => abrirNuevo('')}>El producto no está en el Catálogo</button>` : null}
          ${unidad ? html`<p class="nota">Botella con código único <span class="mono">${unidad.serie}</span>: el alta y los pesajes quedan también en su historial.</p>` : null}
        `}
        ${p ? html`<dl class="resumen">
          <dt>Categoría</dt><dd>${p.categoria}</dd>
          <dt>Presentación</dt><dd>${p.presentacion_ml ? `${fmt.num(p.presentacion_ml)} ml` : 'sin dato'}</dd>
          <dt>Densidad</dt><dd>${densidad ? `${fmt.num(densidad, 2)} g/ml` : nuevo ? 'falta' : db.sucursal ? 'Falta: avisa a quien lleva Control de precios' : html`<button class="enlace" onClick=${() => ir('config-precios')}>Falta: agrégala en Configuración de precios</button>`}</dd>
          ${taraRef ? html`<dt>Vidrio de otras botellas</dt><dd>${g(taraRef)}</dd>` : null}
        </dl>` : null}
        <${CampoUbicacion} db=${db} value=${ub} onChange=${(id) => { setUb(id); setShotMl(shotCfg(cfgDeBarra(db, id))); }} t="Barra / ubicación" />
      </div>
      <div class="tarjeta"><h3>Pesaje inicial</h3>
        <div class="rejilla2">
          <div ref=${refPeso}><${Campo} t="Peso en báscula (g)" ayuda="Botella llena y cerrada, con tapa."><${NumInput} value=${peso} onInput=${setPeso} placeholder="ej. 1100" /><//></div>
          ${db.sucursal ? null : html`<${Campo} t="Tamaño del shot (ml)" ayuda=${`Por defecto ${fmt.num(shotCfg(cfg))} ml (Configuración). Cámbialo si esta barra usa otro jigger o receta.`}><${NumInput} value=${shotMl} onInput=${setShotMl} /><//>`}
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
    ${nuevo && errNuevo.length && (peso || sellada) ? html`<div class="aviso rojo">${errNuevo.map((e) => html`<div>${e}</div>`)}</div>` : null}
    <div class="barra-accion"><button class="btn" disabled=${guardando || !listo} onClick=${guardar}>${guardando ? 'Guardando…' : nuevo ? 'Dar de alta producto y botella' : 'Dar de alta'}</button></div>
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
    <${Cab} titulo="Botellas en barra" ayuda="Lo que queda en cada botella abierta y su merma contra Wansoft.">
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
        { k: 'folio_wansoft', t: 'Reporte de Wansoft' },
      ]} />
      <${Ayuda} t="Los pesajes no se editan">Cada pesaje queda guardado tal cual, para que el historial de la merma sea confiable. Si uno salió mal, el siguiente pesaje corrige lo que queda en la botella.<//>
      <div class="barra-accion">
        ${b.estado === 'En barra' ? html`<button class="btn" onClick=${() => ir('peso-pesar/' + b.id)}>Pesar</button>
          <button class="btn sec" onClick=${terminar}>Marcar terminada</button>` : null}
        ${!b.pesajes ? html`<button class="btn peligro" onClick=${quitar}>Borrar alta</button>` : null}
      </div>
    <//>` : null}
  </div>`;
}
export const PesoAlta = (props) => (props.db.botellas_peso ? html`<${PesoAlta_} ...${props} />` : html`<${SinBase} titulo="Alta de botella" />`);
export const PesoBotellas = (props) => (props.db.botellas_peso ? html`<${PesoBotellas_} ...${props} />` : html`<${SinBase} titulo="Botellas en barra" />`);
