// Inventario de cocina: sesión, menú según el tipo de usuario y navegación. Comparte estilos y piezas de interfaz con Barra (../../js/ui.js).
import { html, render, useState, useEffect, useCallback, useRef, Toasts, Logo, Icono, Confirmaciones, TemaSwitch, toast } from '../../js/ui.js';
import { Movimientos, Conteo } from './vistas/captura.js';
import { Semana, Ventas } from './vistas/semana.js';
import { Recetas, Insumos, EditorReceta } from './vistas/catalogos.js';
import { Reporte } from './vistas/reporte.js';
import { Config } from './vistas/config.js';

const RUTAS = {
  reporte: { t: 'Mayores faltantes', c: 'Reporte', i: 'barras', V: Reporte }, semana: { t: 'Semana', i: 'lista_check', V: Semana },
  movimientos: { t: 'Entradas y merma', c: 'Entradas', i: 'subir', V: Movimientos }, conteo: { t: 'Conteo final', c: 'Conteo', i: 'caja', V: Conteo },
  ventas: { t: 'Ventas de Wansoft', c: 'Ventas', i: 'ventas', V: Ventas }, recetas: { t: 'Recetas', i: 'documento', V: Recetas },
  insumos: { t: 'Insumos y precios', i: 'etiqueta', V: Insumos }, config: { t: 'Configuración', i: 'ajustes', V: Config },
};
const MENU = {
  admin: [['Control', ['reporte', 'semana']], ['Captura', ['movimientos', 'conteo', 'ventas']], ['Catálogos', ['recetas', 'insumos']], ['Más', ['config']]],
  operador: [['Captura', ['movimientos', 'conteo']]],
};
const MOVIL = { admin: ['reporte', 'semana', 'movimientos', 'conteo'], operador: ['movimientos', 'conteo'] };
const DEMO = new URLSearchParams(location.search).has('demo');
const rutaActual = () => location.hash.replace('#/', '');

function Login({ api }) {
  const [email, setEmail] = useState(''), [pass, setPass] = useState(''), [error, setError] = useState(''), [entrando, setEntrando] = useState(false);
  const entrar = async (e) => { e.preventDefault(); setEntrando(true); setError(''); try { await api.entrar(email.trim(), pass); } catch (x) { setError(x.message); } setEntrando(false); };
  return html`<div class="login"><form class="login-caja" onSubmit=${entrar}><div class="logo"><${Logo} ancho=${240} /></div>
    <h1>Inventario de cocina</h1><p class="sub">Entra con tu correo para continuar</p>
    <label class="campo"><span>Correo</span><input type="email" autocomplete="username" value=${email} onInput=${(e) => setEmail(e.target.value)} required /></label>
    <label class="campo"><span>Contraseña</span><input type="password" autocomplete="current-password" value=${pass} onInput=${(e) => setPass(e.target.value)} required /></label>
    ${error ? html`<div class="aviso rojo">${error}</div>` : null}<button class="btn ancho" disabled=${entrando}>${entrando ? 'Entrando…' : 'Entrar'}</button><${TemaSwitch} /></form></div>`;
}

function App({ api }) {
  const [usuario, setUsuario] = useState(undefined), [cocinas, setCocinas] = useState(null), [cid, setCid] = useState(null), [db, setDb] = useState(null), [error, setError] = useState('');
  const [ruta, setRuta] = useState(rutaActual()), [menu, setMenu] = useState(false), [sid, setSid] = useState(null), [receta, setReceta] = useState(null);

  useEffect(() => { const h = () => { setRuta(rutaActual()); setMenu(false); setReceta(null); window.scrollTo(0, 0); }; window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, []);
  useEffect(() => { api.sesion().then(setUsuario, (e) => setError(e.message)); return api.alCambiarSesion(setUsuario); }, []);
  const abrir = useCallback(async (preferida) => {
    const cs = await api.cocinas(); setCocinas(cs);
    const c = cs.find((x) => x.id === preferida) || cs[0];
    setCid(c ? c.id : null); setDb(c ? await api.cargar(c) : null);
  }, []);
  const uid = usuario && usuario.id;
  useEffect(() => { setDb(null); setCocinas(null); setError(''); setSid(null); if (uid) abrir().catch((e) => setError(e.message)); }, [uid]);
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
  if (usuario === undefined) return html`<div class="cargando">Cargando…</div>`;
  if (!usuario) return html`<${Login} api=${api} />`;
  if (cocinas && !cocinas.length) return html`<div class="login"><div class="login-caja"><h1>Sin acceso</h1><p>El usuario <b>${usuario.email}</b> no tiene acceso a ninguna cocina. Pide a un administrador que lo agregue.</p><button class="btn sec ancho" onClick=${() => api.salir()}>Salir</button></div></div>`;
  if (!db || !cocina) return html`<div class="cargando">Cargando datos…</div>`;

  const rol = cocina.rol, permitidas = MENU[rol].flatMap(([, x]) => x), r = permitidas.includes(ruta) ? ruta : permitidas[0], R = RUTAS[r];
  const ir = (x) => { location.hash = '#/' + x; };
  const semana = db.semanas.find((s) => s.id === sid) || db.semanas.find((s) => s.estado === 'abierta' && (rol === 'admin' || !s.entregado_en)) || db.semanas.at(-1) || null;
  const props = { db, api, rol, semana, elegir: setSid, recargar, parchar, recargarCocinas: () => abrir(cid), ir, abrirReceta: setReceta };
  return html`<div class="app">
    <button class="saltar" onClick=${() => document.getElementById('contenido').focus()}>Saltar al contenido</button>
    <aside class=${'lateral' + (menu ? ' abierto' : '')} aria-label="Menú">
      <a class="marca" href=${'#/' + permitidas[0]}><${Logo} ancho=${188} /><small>Inventario de cocina</small></a>
      ${cocinas.length > 1 ? html`<label class="campo sel-cocina"><span>Cocina</span><select value=${cid} onChange=${(e) => elegirCocina(Number(e.target.value))}>${cocinas.map((c) => html`<option value=${c.id} selected=${c.id === cid}>${c.nombre}</option>`)}</select></label>` : html`<div class="nom-cocina">${cocina.nombre}</div>`}
      <nav>${MENU[rol].map(([g, xs]) => html`<div class="grupo"><div class="grupo-t">${g}</div>${xs.map((k) => html`<a href=${'#/' + k} class=${k === r ? 'on' : ''} aria-current=${k === r ? 'page' : null}><${Icono} n=${RUTAS[k].i} />${RUTAS[k].t}</a>`)}</div>`)}</nav>
      <${TemaSwitch} />
      <div class="usuario"><small>${usuario.email}</small>${api.demo ? null : html`<button class="btn mini sec" onClick=${() => api.salir()}><${Icono} n="salir" t=${15} />Salir</button>`}</div>
    </aside>
    ${menu ? html`<div class="velo" onClick=${() => setMenu(false)}></div>` : null}
    <main class="contenido" id="contenido" tabIndex="-1">
      ${api.demo ? html`<div class="demo-barra"><span><b>Práctica.</b> Datos inventados; nada sale de este navegador.</span><span>Ver como ${['admin', 'operador'].map((x) => html`<button class=${'fbtn' + (rol === x ? ' on' : '')} aria-pressed=${rol === x} onClick=${async () => { api.cambiarRol(x); setSid(null); setUsuario(await api.sesion()); }}>${x === 'admin' ? 'administrador' : 'operador'}</button>`)}</span></div>` : null}
      <${R.V} ...${props} key=${r + cid} />
      ${receta !== null ? html`<${EditorReceta} key=${receta} ...${{ db, api, recargar }} id=${receta || null} onCerrar=${() => setReceta(null)} />` : null}
    </main>
    <nav class="barra-movil" style=${`grid-template-columns:repeat(${MOVIL[rol].length + 1},1fr)`} aria-label="Accesos rápidos">${MOVIL[rol].map((k) => html`<a href=${'#/' + k} class=${k === r ? 'on' : ''}><${Icono} n=${RUTAS[k].i} t=${21} /><small>${RUTAS[k].c || RUTAS[k].t}</small></a>`)}
      <button class=${menu ? 'on' : ''} onClick=${() => setMenu(!menu)}><${Icono} n="menu" t=${21} /><small>Más</small></button></nav>
    <${Toasts} /><${Confirmaciones} /></div>`;
}

const api = DEMO ? (await import('./demo.js')).abrirDemo() : (await import('./datos.js')).abrirBase();
document.getElementById('app').textContent = '';
render(html`<${App} api=${api} />`, document.getElementById('app'));
