// Barra para la gente de una sucursal. Aquí solo está el control por peso; lo de precios, compras, ventas e inventario es el
// permiso "Control de precios" (app.js), que se da aparte.
// Operador: solo pesa. Administrador: da de alta botellas, compara contra Wansoft, configura items y recetas y maneja a su gente.
// La base entrega los datos ya filtrados y sin costos (cp_suc_cargar); no tienen permiso de leer ninguna tabla. Al operador
// ni siquiera le manda pesajes ni ventas: no poner aquí nada que revele cuánto debería haber.
import { html, useState, useEffect, Toasts, toast, Logo, Icono, Confirmaciones, TemaSwitch, BotonPanel, CambioApp, MenuCuenta, Pestanas, Cab } from './ui.js';
import { sb, rpc, enSucursal } from './datos.js';
import { PesarOp, PesoPesar } from './vistas/pesar.js';
import { PesoBotellas, PesoAlta } from './vistas/peso.js';
import { PesoCorte } from './vistas/peso-corte.js';
import { PesoMermas } from './vistas/mermas.js';
import { WansoftItems, Recetas } from './vistas/wansoft.js';
import { AvisoPago } from './cobros.js';
import { ConfigBarra } from './vistas/config-barra.js';
import { Usuarios, apiUsuarios, MiClave, cambiarClavePropia } from './usuarios.js';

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
