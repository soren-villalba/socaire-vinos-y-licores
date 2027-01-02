// Inventario de cocina: sesión, menú según el tipo de usuario y navegación. Comparte estilos y piezas de interfaz con Barra (../../js/ui.js).
import { html, render, useState, useEffect, useCallback, useRef, Toasts, Icono, Confirmaciones, TemaSwitch, BotonPanel, CambioApp, MenuCuenta, Pestanas, toast, intentar } from '../../js/ui.js';
import { Movimientos, Captura } from './vistas/captura.js';
import { Semana, Ventas } from './vistas/semana.js';
import { Recetas, Insumos, EditorReceta } from './vistas/catalogos.js';
import { Reporte } from './vistas/reporte.js';
import { Config } from './vistas/config.js';
import { MiClave } from '../../js/usuarios.js';
import { Clientes } from '../../js/clientes.js';
import { AvisoPago } from '../../js/cobros.js';
import { AvisoAltas } from '../../js/avisos.js';

/** Cocinas del menú. Con varios clientes van agrupadas: dos clientes pueden tener una tienda con el mismo nombre. */
const Opciones = ({ cocinas, cid }) => { const op = (c) => html`<option key=${c.id} value=${c.id} selected=${c.id === cid}>${c.nombre}</option>`, cl = [...new Set(cocinas.map((c) => c.cliente || ''))].sort((a, b) => a.localeCompare(b, 'es'));
  return cl.length < 2 ? cocinas.map(op) : cl.map((k) => html`<optgroup key=${k} label=${k || 'Sin cliente'}>${cocinas.filter((c) => (c.cliente || '') === k).map(op)}</optgroup>`); };

/** Logo Univector: una imagen para fondo claro y otra para oscuro; css/cocina.css muestra la que toca. */
const LogoCocina = ({ ancho }) => ['logo', 'logo-oscuro'].map((n, i) => html`<img key=${n} class=${i ? 'logo-coc oscuro' : 'logo-coc'} src=${`img/${n}.png`} width=${ancho} height=${Math.round(ancho / 4)} alt="Univector Consultores" />`);

// Mismo armado que Barra (../../js/sucursal.js): el administrador tiene una sola entrada con pestañas; el operador, sus dos pantallas de captura.
const RUTAS = {
  reporte: { t: 'Mayores faltantes', V: Reporte }, semana: { t: 'Semana', V: Semana },
  conteo: { t: 'Captura', i: 'caja', V: Captura }, movimientos: { t: 'Entradas y merma por día', c: 'Por día', i: 'subir', V: Movimientos },
  ventas: { t: 'Ventas de Wansoft', V: Ventas }, recetas: { t: 'Recetas', V: Recetas },
  insumos: { t: 'Insumos y precios', V: Insumos }, config: { t: 'Configuración', i: 'ajustes', V: Config },
  clientes: { t: 'Clientes', i: 'edificio', V: ({ api, recargarCocinas }) => html`<${Clientes} en="cocina" usuarios="Configuración, Usuarios" rpc=${api.rpc} recargar=${() => intentar(recargarCocinas)} />` },
};
const INVENTARIO = ['reporte', 'semana', 'conteo', 'movimientos', 'ventas', 'recetas', 'insumos'], CAPTURA = ['conteo', 'movimientos'];
const NADA = { barra: false, clientes: false };
const DEMO = new URLSearchParams(location.search).has('demo');
const rutaActual = () => location.hash.replace('#/', '');

// El esqueleto está escrito en index.html para que se vea antes de que llegue este archivo; aquí se reutiliza el mismo.
const raiz = document.getElementById('app'), ESQUELETO = document.getElementById('esqueleto').innerHTML;
const Esqueleto = () => html`<div role="status" aria-label="Cargando" dangerouslySetInnerHTML=${{ __html: ESQUELETO }}></div>`;

function Login({ api }) {
  const [email, setEmail] = useState(''), [pass, setPass] = useState(''), [error, setError] = useState(''), [entrando, setEntrando] = useState(false);
  const entrar = async (e) => { e.preventDefault(); setEntrando(true); setError(''); try { await api.entrar(email.trim(), pass); } catch (x) { setError(x.message); } setEntrando(false); };
  return html`<div class="login"><form class="login-caja" onSubmit=${entrar}><div class="logo"><${LogoCocina} ancho=${240} /></div>
    <h1>Cocina</h1><p class="sub">Entra con tu correo para continuar</p>
    <label class="campo"><span>Correo</span><input type="email" autocomplete="username" value=${email} onInput=${(e) => setEmail(e.target.value)} required /></label>
    <label class="campo"><span>Contraseña</span><input type="password" autocomplete="current-password" value=${pass} onInput=${(e) => setPass(e.target.value)} required /></label>
    ${error ? html`<div class="aviso rojo">${error}</div>` : null}<button class="btn ancho" disabled=${entrando}>${entrando ? 'Entrando…' : 'Entrar'}</button><${TemaSwitch} /></form></div>`;
}

function App({ api }) {
  const [usuario, setUsuario] = useState(undefined), [cocinas, setCocinas] = useState(null), [cid, setCid] = useState(null), [db, setDb] = useState(null), [error, setError] = useState('');
  const [ruta, setRuta] = useState(rutaActual()), [sid, setSid] = useState(null), [receta, setReceta] = useState(null), [clave, setClave] = useState(false), [acceso, setAcceso] = useState(NADA);

  useEffect(() => { const h = () => { setRuta(rutaActual()); setReceta(null); window.scrollTo(0, 0); }; window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, []);
  useEffect(() => { api.sesion().then(setUsuario, (e) => setError(e.message)); return api.alCambiarSesion(setUsuario); }, []);
  const abrir = useCallback(async (preferida) => {
    const { cocinas: cs, datos } = await api.abrir(preferida);
    setCocinas(cs); setCid(datos ? datos.cocina.id : null); setDb(datos);
  }, []);
  const uid = usuario && usuario.id;
  useEffect(() => { setDb(null); setCocinas(null); setError(''); setSid(null); if (uid) abrir().catch((e) => setError(e.message)); }, [uid]);
  // Se recuerda la última respuesta en este equipo para que el menú no se recorra al llegar; la base manda.
  useEffect(() => {
    const leer = () => { try { const v = JSON.parse(localStorage.getItem('cp_en_barra')); return v && v.uid === uid ? v : NADA; } catch { return NADA; } };
    setAcceso(uid && !api.demo ? leer() : NADA);
    if (uid) api.enBarra().then((v) => { setAcceso(v); try { if (v.barra) localStorage.setItem('cp_en_barra', JSON.stringify({ uid, ...v })); else localStorage.removeItem('cp_en_barra'); } catch { /* sin preferencia */ } }, () => {});
  }, [uid]);
  const cocina = cocinas && cocinas.find((c) => c.id === cid);
  // Si la recarga falla, se queda lo que había en pantalla y se avisa.
  // Si hay varias recargas a la vez solo cuenta la última, y se repite si algo se guardó mientras llegaba: nunca se pinta un dato viejo.
  const turno = useRef(0), guardados = useRef(0);
  const recargar = async () => {
    const mio = ++turno.current;
    try {
      let d, v;
      do { v = guardados.current; d = await api.cargar(cocina); if (mio !== turno.current) return; } while (v !== guardados.current);
      setDb(d);
    } catch (e) { toast(e.message, 'error'); }
  };
  const parchar = (f) => { guardados.current++; setDb(f); };
  const elegirCocina = (id) => { setSid(null); setDb(null); abrir(id).catch((e) => setError(e.message)); };
  // Al volver a la pestaña se traen los cambios de los demás.
  useEffect(() => { const h = () => { if (document.visibilityState === 'visible' && cocina && !document.querySelector('.modal')) recargar(); }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, [cocina]);

  if (error) return html`<div class="cargando"><div>${error}<br /><br /><button class="btn" onClick=${() => location.reload()}>Reintentar</button> <button class="btn sec" onClick=${() => api.salir().then(() => location.reload())}>Salir</button></div></div>`;
  if (usuario === undefined) return html`<${Esqueleto} />`;
  if (!usuario) return html`<${Login} api=${api} />`;
  if (cocinas && !cocinas.length) return html`<div class="login"><div class="login-caja"><h1>Sin acceso</h1><p>El usuario <b>${usuario.email}</b> no tiene acceso a ninguna cocina. Pide a un administrador que lo agregue.</p>${acceso.barra ? html`<p><a href="../">Ir a Barra</a></p>` : null}<button class="btn sec ancho" onClick=${() => api.salir()}>Salir</button></div></div>`;
  if (usuario.user_metadata && usuario.user_metadata.cambiar_clave) return html`<${MiClave} correo=${usuario.email} guardar=${api.cambiarClave} onSalir=${() => api.salir()} />`;
  if (!db || !cocina) return html`<${Esqueleto} />`;

  // Clientes no depende de la cocina elegida: lo ve quien tiene Control de precios o SUDO, igual que en Barra.
  const rol = cocina.rol, admin = rol === 'admin', permitidas = [...(admin ? INVENTARIO : CAPTURA), ...(acceso.clientes ? ['clientes'] : []), ...(admin ? ['config'] : [])];
  const [base, ...resto] = ruta.split('/'), r = permitidas.includes(base) ? base : permitidas[0], R = RUTAS[r], enInventario = admin && INVENTARIO.includes(r);
  const menu = [...(admin ? [[INVENTARIO[0], 'Inventario', 'caja', enInventario]] : []), ...permitidas.filter((k) => !admin || !INVENTARIO.includes(k)).map((k) => [k, RUTAS[k].t, RUTAS[k].i, k === r])];
  const ir = (x) => { location.hash = '#/' + x; };
  const semana = db.semanas.find((s) => s.id === sid) || db.semanas.find((s) => s.estado === 'abierta' && (rol === 'admin' || !s.entregado_en)) || db.semanas.at(-1) || null;
  const props = { db, api, rol, semana, elegir: setSid, recargar, parchar, recargarCocinas: () => abrir(cid), ir, sub: resto.join('/'), abrirReceta: setReceta };
  const cuenta = html`<${MenuCuenta} correo=${usuario.email} onClave=${api.demo ? null : () => setClave(true)} onSalir=${api.demo ? null : () => api.salir()} />`, cambio = acceso.barra ? html`<${CambioApp} en="cocina" />` : null;
  const selector = cocinas.length > 1 ? html`<label class="campo sel-cocina"><span>Cocina</span><select value=${cid} onChange=${(e) => elegirCocina(Number(e.target.value))}><${Opciones} cocinas=${cocinas} cid=${cid} /></select></label>` : null;
  return html`<div class="app">
    <button class="saltar" onClick=${() => document.getElementById('contenido').focus()}>Saltar al contenido</button>
    <aside class="lateral" aria-label="Menú"><${BotonPanel} /><a class="marca" href=${'#/' + permitidas[0]}><${LogoCocina} ancho=${188} /><small>${cocina.nombre}</small></a>${cambio}${selector}
      <nav><div class="grupo">${menu.map(([k, t, i, on]) => html`<a href=${'#/' + k} class=${on ? 'on' : ''} aria-current=${on ? 'page' : null}><${Icono} n=${i} />${t}</a>`)}</div></nav>
      <${TemaSwitch} />${cuenta}</aside>
    <main class="contenido" id="contenido" tabIndex="-1"><div class="suc-movil">${selector || html`<b>${cocina.nombre}</b>`}${cuenta}${cambio}</div>
      ${api.demo ? html`<div class="demo-barra"><span><b>Práctica.</b> Datos inventados; nada sale de este navegador.</span><span>Ver como ${['admin', 'operador'].map((x) => html`<button class=${'fbtn' + (rol === x ? ' on' : '')} aria-pressed=${rol === x} onClick=${async () => { api.cambiarRol(x); setSid(null); setUsuario(await api.sesion()); }}>${x === 'admin' ? 'administrador' : 'operador'}</button>`)}</span></div>` : null}
      ${enInventario ? html`<${Pestanas} etiqueta="Inventario de cocina" items=${INVENTARIO.map((k) => ({ href: '#/' + k, t: RUTAS[k].t, on: k === r }))} />` : null}
      <${R.V} ...${props} key=${r + cid} />
      ${receta !== null ? html`<${EditorReceta} key=${receta} ...${{ db, api, recargar }} id=${receta || null} onCerrar=${() => setReceta(null)} />` : null}
    </main>
    <nav class="barra-movil" style=${`grid-template-columns:repeat(${menu.length},1fr)`} aria-label="Accesos rápidos">${menu.map(([k, t, i, on]) => html`<a href=${'#/' + k} class=${on ? 'on' : ''} aria-current=${on ? 'page' : null}><${Icono} n=${i} t=${21} /><small>${RUTAS[k].c || t}</small></a>`)}</nav>
    ${clave ? html`<${MiClave} correo=${usuario.email} guardar=${api.cambiarClave} onListo=${() => setClave(false)} onCerrar=${() => setClave(false)} />` : null}
    <${AvisoPago} usuario=${usuario} leer=${api.avisoPago} />
    <${AvisoAltas} usuario=${uid} leer=${api.avisosAltas} vistas=${api.avisosVistos} clientes="#/clientes" />
    <${Toasts} /><${Confirmaciones} /></div>`;
}

const api = DEMO ? (await import('./demo.js')).abrirDemo() : (await import('./datos.js')).abrirBase();
raiz.dataset.listo = '1'; raiz.textContent = '';
render(html`<${App} api=${api} />`, raiz);
