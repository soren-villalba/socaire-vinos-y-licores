// Barra para la gente de una sucursal. Aquí solo está el control por peso; lo de precios, compras, ventas e inventario es el
// permiso "Control de precios" (app.js), que se da aparte.
// Operador: solo pesa. Administrador: da de alta botellas, compara contra Wansoft, configura items y recetas y maneja a su gente.
// La base entrega los datos ya filtrados y sin costos (cp_suc_cargar); no tienen permiso de leer ninguna tabla. Al operador
// ni siquiera le manda pesajes ni ventas: no poner aquí nada que revele cuánto debería haber.
import { html, useState, useEffect, useRef, Toasts, toast, Logo, Icono, Confirmaciones, TemaSwitch, BotonPanel, CambioApp, MenuCuenta, Pestanas, Tabla, Cab, intentar } from './ui.js';
import { sb, rpc, enSucursal } from './datos.js';
import { capturasDe } from './ubicaciones.js';
import { buscarCodigo, CampoEscaneo, pitido } from './vistas/inventario.js';
import { PesoBotellas, PesoPesar, PesoAlta } from './vistas/peso.js';
import { PesoCorte } from './vistas/peso-corte.js';
import { PesoMermas } from './vistas/mermas.js';
import { WansoftItems, Recetas } from './vistas/wansoft.js';
import { AvisoPago } from './cobros.js';
import { ConfigBarra } from './vistas/config-barra.js';
import { Usuarios, apiUsuarios, MiClave, cambiarClavePropia } from './usuarios.js';

// ---------- Captura del operador ----------
// Cada número se guarda al salir de la celda. Un administrador lo compara después.
function useCapturas(db, ub, tipo) {
  const [vals, setVals] = useState(() => new Map([...capturasDe(db, tipo)].map(([k, c]) => [k, Number(c.valor)]))), ref = useRef(vals);
  const cola = useRef(Promise.resolve());
  useEffect(() => { const m = new Map([...capturasDe(db, tipo)].map(([k, c]) => [k, Number(c.valor)])); ref.current = m; setVals(m); }, [db.capturas]);
  const poner = (k, v) => { const m = new Map(ref.current); if (v === null) m.delete(k); else m.set(k, v); ref.current = m; setVals(m); };
  const guardar = (k, v) => {
    const antes = ref.current.has(k) ? ref.current.get(k) : null; if (v === antes) return;
    poner(k, v);
    cola.current = cola.current.then(async () => {
      const r = await intentar(async () => { await rpc('cp_suc_capturar', { p_ubicacion: ub, p_tipo: tipo, p_clave: k, p_valor: v }); return true; });
      if (r) { const i = db.capturas.findIndex((c) => c.tipo === tipo && c.clave === k); if (i >= 0) db.capturas.splice(i, 1); if (v !== null) db.capturas.push({ tipo, clave: k, valor: v }); } // para cuando vuelva a esta pantalla
      if (!r && ref.current.get(k) === (v === null ? undefined : v)) poner(k, antes); // no se guardó: vuelve a lo que hay en la base
    });
  };
  return [vals, guardar, ref];
}
function Celda({ valor, onGuardar, etiqueta, id }) {
  const [t, setT] = useState(valor ?? '');
  const visto = useRef(valor);
  useEffect(() => { if (visto.current !== valor) { visto.current = valor; setT(valor ?? ''); } }, [valor]);
  const salir = (e) => {
    const x = e.target.value.replace(/[,\s]/g, ''), n = x === '' ? null : Number(x);
    if (n !== null && !(n >= 0)) { setT(valor ?? ''); return toast('Escribe solo números.', 'error'); }
    onGuardar(n);
  };
  const tecla = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const xs = [...document.querySelectorAll('.cap-celda input')], s = xs[xs.indexOf(e.target) + 1]; if (s) { s.focus(); s.select(); } else e.target.blur(); };
  return html`<span class="cap-celda" id=${id}><input inputmode="decimal" aria-label=${etiqueta} value=${t} onInput=${(e) => setT(e.target.value)} onBlur=${salir} onKeyDown=${tecla} /></span>`;
}
function PesarOp({ db, ub }) {
  const [vals, guardar] = useCapturas(db, ub, 'peso');
  const leer = (codigo) => {
    const x = buscarCodigo(db, codigo), b = x && db.botellas_peso.filter((y) => (x.unidad ? y.unidad_id === x.unidad.id : y.sku === x.p.sku));
    if (!b || !b.length) { pitido(false); return toast('No hay una botella en barra con ese código.', 'error'); }
    pitido(true); const d = b.find((y) => !vals.has(String(y.id))) || b[0];
    if (b.length > 1) toast(`Hay ${b.length} botellas iguales: revisa que sea la #${d.id}.`);
    setTimeout(() => { const el = document.querySelector(`#cap-${d.id} input`); if (el) { el.focus(); el.select(); } }, 50);
  };
  const listas = db.botellas_peso.filter((b) => vals.has(String(b.id))).length;
  return html`<div><${Cab} titulo="Pesar" sub=${`${listas} de ${db.botellas_peso.length} botellas pesadas.`} ayuda="Se guarda solo. Pon cada botella abierta en la báscula, como está, y escribe lo que marca en gramos. Si te equivocas, corrige el número. Un administrador revisa los pesos después." />
    ${db.botellas_peso.length ? html`<${CampoEscaneo} onCodigo=${leer} placeholder="Escanea la botella para ir a su peso" />` : null}
    <${Tabla} filas=${db.botellas_peso} clave=${(b) => b.id} vacio="Todavía no hay botellas en barra. Un administrador las da de alta." cols=${[{ k: 'producto', t: 'Botella', principal: true, v: (b) => `${b.producto || b.sku} · #${b.id}` },
      { k: 'peso', t: 'Peso en báscula (g)', sort: false, f: (_v, b) => html`<${Celda} id=${'cap-' + b.id} etiqueta=${`Peso de ${b.producto || b.sku} #${b.id}`} valor=${vals.get(String(b.id)) ?? null} onGuardar=${(n) => guardar(String(b.id), n)} />` }]} /></div>`;
}

const apiUsr = apiUsuarios(sb);
const RUTAS = {
  pesar: { V: PesarOp }, usuarios: { V: () => html`<${Usuarios} api=${apiUsr} />` },
  config: { V: (p) => html`<div><${Cab} titulo="Configuración" /><${ConfigBarra} ...${p} usuarios=${html`<${Usuarios} api=${apiUsr} titulo=${false} />`} /></div>` },
  'peso-botellas': { t: 'Botellas en barra', V: PesoBotellas, peso: true }, 'peso-pesar': { t: 'Pesar botella', V: PesoPesar, peso: true },
  'peso-corte': { t: 'Pesar con reporte', V: PesoCorte, peso: true }, 'peso-mermas': { t: 'Mermas', V: PesoMermas, peso: true }, 'peso-alta': { t: 'Alta de botella', V: PesoAlta, peso: true },
  'peso-items': { t: 'Items de Wansoft', V: WansoftItems, peso: true }, 'peso-recetas': { t: 'Recetas', V: Recetas, peso: true },
};
const PESO = Object.keys(RUTAS).filter((r) => RUTAS[r].peso);

export function Sucursal({ sesion, ubicaciones, cocina, ruta, onAcceso }) {
  const [ub, setUb] = useState(() => { let v = null; try { v = Number(localStorage.getItem('cp_suc')); } catch { /* sin preferencia */ } return ubicaciones.some((u) => u.id === v) ? v : ubicaciones[0].id; });
  const [db, setDb] = useState(null), [error, setError] = useState(''), [clave, setClave] = useState(false);
  const traer = async (id) => {
    const d = await rpc('cp_suc_cargar', { p_ubicacion: id });
    return { ...d, sucursal: id, categorias: (d.densidades || []).map((x) => ({ nombre: x.categoria })) };
  };
  useEffect(() => { let vivo = true; enSucursal(ub); setDb(null); traer(ub).then((d) => vivo && setDb(d), (e) => vivo && setError(e.message)); return () => { vivo = false; }; }, [ub]);
  const recargar = async () => { try { const d = await traer(ub); setDb((x) => (x && x.sucursal === ub ? d : x)); } catch (e) { toast(e.message, 'error'); } };
  // Al volver a la página se traen los cambios de los demás, salvo que se esté escribiendo.
  useEffect(() => { const h = () => { if (document.visibilityState === 'visible' && !document.querySelector('.modal, input:focus')) recargar(); }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, [ub]);
  const elegir = (id) => { try { localStorage.setItem('cp_suc', String(id)); } catch { /* sin preferencia */ } setUb(id); };
  const salir = () => sb.auth.signOut();
  if (error) return html`<div class="cargando"><div>${error}<br /><br /><button class="btn" onClick=${() => location.reload()}>Reintentar</button> <button class="btn sec" onClick=${salir}>Salir</button></div></div>`;
  if (!db || db.sucursal !== ub) return html`<div class="cargando">Cargando datos…</div>`;

  // Sin la migración de roles, todos son administradores de sucursal, como antes.
  const operador = db.rol === 'operador', permitidas = operador ? ['pesar'] : [...PESO, ...(db.configura ? ['config'] : db.rol ? ['usuarios'] : [])]; // sin la migración de configuración, solo Usuarios
  const [base, ...resto] = (ruta === 'usuarios' && db.configura ? 'config/usuarios' : ruta).split('/'), r = permitidas.includes(base) ? base : permitidas[0], R = RUTAS[r], nombre = ubicaciones.find((u) => u.id === ub).nombre;
  const guardada = async () => { await onAcceso(); await recargar(); }; // el nombre de la barra también está en el menú
  const props = { db, cfg: db.config, recargar, ub, ubicaciones, sub: resto.join('/'), ir: (x) => { location.hash = '#/' + x; } };
  const menu = operador ? [['pesar', 'Pesar', 'botella', true]]
    : [['peso-botellas', 'Control por peso', 'botella', R.peso], ...(db.configura ? [['config', 'Configuración', 'ajustes', r === 'config']] : db.rol ? [['usuarios', 'Usuarios', 'usuarios', r === 'usuarios']] : [])];
  const cuenta = html`<${MenuCuenta} correo=${sesion.user.email} onClave=${() => setClave(true)} onSalir=${salir} />`, cambio = cocina ? html`<${CambioApp} en="barra" />` : null;
  const selector = ubicaciones.length > 1 ? html`<label class="campo sel-cocina"><span>Sucursal</span><select value=${ub} onChange=${(e) => elegir(Number(e.target.value))}>${ubicaciones.map((u) => html`<option value=${u.id} selected=${u.id === ub}>${u.nombre}</option>`)}</select></label>` : null;
  return html`<div class="app"><button class="saltar" onClick=${() => document.getElementById('contenido').focus()}>Saltar al contenido</button>
    <aside class="lateral" aria-label="Menú"><${BotonPanel} /><a class="marca" href=${'#/' + permitidas[0]}><${Logo} ancho=${188} /><small>${nombre}</small></a>${cambio}${selector}
      <nav><div class="grupo">${menu.map(([k, t, i, on]) => html`<a href=${'#/' + k} class=${on ? 'on' : ''}><${Icono} n=${i} />${t}</a>`)}</div></nav>
      <${TemaSwitch} />${cuenta}</aside>
    <main class="contenido" id="contenido" tabIndex="-1"><div class="suc-movil">${selector || html`<b>${nombre}</b>`}${cuenta}${cambio}</div>
      ${R.peso && !operador ? html`<${Pestanas} etiqueta="Control por peso" items=${PESO.map((k) => ({ href: '#/' + k, t: RUTAS[k].t, on: k === r }))} />` : null}
      <${R.V} ...${props} ...${r === 'config' ? { recargar: guardada } : {}} key=${r + ub} /></main>
    <nav class="barra-movil" style=${`grid-template-columns:repeat(${menu.length},1fr)`} aria-label="Accesos rápidos">${menu.map(([k, t, i, on]) => html`<a href=${'#/' + k} class=${on ? 'on' : ''}><${Icono} n=${i} t=${21} /><small>${{ 'peso-botellas': 'Peso' }[k] || t}</small></a>`)}</nav>
    ${clave ? html`<${MiClave} correo=${sesion.user.email} guardar=${(c) => cambiarClavePropia(sb, c)} onListo=${() => setClave(false)} onCerrar=${() => setClave(false)} />` : null}
    <${AvisoPago} usuario=${sesion.user} leer=${() => rpc('cp_aviso_pago')} />
    <${Toasts} /><${Confirmaciones} /></div>`;
}
