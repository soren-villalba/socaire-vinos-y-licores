// Aplicación: inicio de sesión, carga de datos, menú y navegación.
import { html, render, useState, useEffect, useMemo, Toasts, toast, Logo, Icono, Confirmaciones, TemaSwitch, BotonPanel, CambioApp, MenuCuenta, Pestanas } from './ui.js';
import { sb, rpc, cargar, miAcceso, soySudo, enSucursal, GRUPOS } from './datos.js';
import { calcularTodo, hoyISO } from './calc.js';
import { Inicio, Tablero, ComprasDia, PreciosVenta } from './vistas/consulta.js';
import { Captura } from './vistas/captura.js';
import { Decisiones } from './vistas/decisiones.js';
import { Buscador } from './vistas/buscador.js';
import { Ventas, Compras, Catalogo, ListaPrecios } from './vistas/registros.js';
import { Cotizaciones } from './vistas/cotizaciones.js';
import { Resultados, PorProducto, Grafica } from './vistas/analisis.js';
import { Config, Datos } from './vistas/ajustes.js';
import { InvEscaneo, InvConteo, InvCodigos, InvMovimientos } from './vistas/inventario.js';
import { InvExistencias, InvRecibir, InvSurtir } from './vistas/inventario-flujo.js';
import { InvEtiquetas } from './vistas/inventario-etiquetas.js';
import { InvTraspasos } from './vistas/traspasos.js';
import { PesoBotellas, PesoAlta } from './vistas/peso.js';
import { PesoPesar } from './vistas/pesar.js';
import { PesoCorte } from './vistas/peso-corte.js';
import { PesoMermas } from './vistas/mermas.js';
import { WansoftItems, Recetas } from './vistas/wansoft.js';
import { Usuarios, apiUsuarios, MiClave, cambiarClavePropia } from './usuarios.js';
import { Sucursal } from './sucursal.js';
import { Clientes } from './clientes.js';
import { ConfigBarras } from './vistas/config-barra.js';
import { AvisoAltas } from './avisos.js';
import { Guia } from './vistas/guia.js';

const apiUsr = apiUsuarios(sb);

const RUTAS = [
  { r: 'inicio', t: 'Hoy', i: 'inicio', V: Inicio },
  { r: 'captura', t: 'Captura del día', i: 'subir', V: Captura },
  { r: 'decisiones', t: 'Decisiones del día', i: 'lista_check', V: Decisiones },
  // Tablas completas: se abren desde Decisiones del día.
  { r: 'tablero', t: 'Tablero', V: Tablero, padre: 'decisiones' },
  { r: 'compras-dia', t: 'Compras del día', V: ComprasDia, padre: 'decisiones' },
  { r: 'precios', t: 'Precios de venta', V: PreciosVenta, padre: 'decisiones' },
  { r: 'ventas', t: 'Ventas', i: 'ventas', V: Ventas },
  { r: 'cotizaciones', t: 'Cotizaciones', i: 'documento', V: Cotizaciones },
  { r: 'compras', t: 'Compras', i: 'carrito', V: Compras },
  { r: 'resultados', t: 'Resultados', V: Resultados, padre: 'analisis' },
  { r: 'por-producto', t: 'Por producto', V: PorProducto, padre: 'analisis' },
  { r: 'grafica', t: 'Gráfica', V: Grafica, padre: 'analisis' },
  { r: 'catalogo', t: 'Catálogo', V: Catalogo, padre: 'productos' },
  { r: 'lista', t: 'Lista de precios', V: ListaPrecios, padre: 'productos' },
  { r: 'guia', t: 'Guía de productos', V: Guia, padre: 'productos', sudo: true },
  { r: 'inv-escanear', t: 'Escanear', V: InvEscaneo, padre: 'inventario' },
  { r: 'inv-existencias', t: 'Existencias', V: InvExistencias, padre: 'inventario' },
  { r: 'inv-recibir', t: 'Recibir', V: InvRecibir, padre: 'inventario' },
  { r: 'inv-surtir', t: 'Surtir', V: InvSurtir, padre: 'inventario' },
  { r: 'inv-traspasos', t: 'Traspasos', V: InvTraspasos, padre: 'inventario' },
  { r: 'inv-conteo', t: 'Conteo físico', V: InvConteo, padre: 'inventario' },
  { r: 'inv-codigos', t: 'Códigos', V: InvCodigos, padre: 'inventario' },
  { r: 'inv-etiquetas', t: 'Etiquetas', V: InvEtiquetas, padre: 'inventario' },
  { r: 'inv-movimientos', t: 'Movimientos', V: InvMovimientos, padre: 'inventario' },
  { r: 'peso-botellas', t: 'Botellas en barra', V: PesoBotellas, padre: 'peso' },
  { r: 'peso-pesar', t: 'Pesar botella', V: PesoPesar, padre: 'peso' },
  { r: 'peso-corte', t: 'Pesar con reporte', V: PesoCorte, padre: 'peso' },
  { r: 'peso-mermas', t: 'Mermas', V: PesoMermas, padre: 'peso' },
  { r: 'peso-alta', t: 'Alta de botella', V: PesoAlta, padre: 'peso' },
  { r: 'peso-items', t: 'Items de Wansoft', V: WansoftItems, padre: 'peso' },
  { r: 'peso-recetas', t: 'Recetas', V: Recetas, padre: 'peso' },
  { r: 'config', t: 'Configuración', i: 'ajustes', V: ConfigBarras },
  { r: 'config-precios', t: 'Configuración de precios', i: 'etiqueta', V: Config },
  { r: 'clientes', t: 'Clientes', i: 'edificio', V: ({ recargar }) => html`<${Clientes} en="barra" usuarios="Usuarios" rpc=${rpc} recargar=${() => recargar(['clientes', 'traspasos'])} />` },
  { r: 'usuarios', t: 'Usuarios', i: 'usuarios', V: () => html`<${Usuarios} api=${apiUsr} />` },
  { r: 'datos', t: 'Datos y respaldo', i: 'datos', V: Datos },
];
// Secciones con pestañas: una sola entrada en el menú.
const SECCIONES = {
  analisis: { t: 'Análisis', i: 'barras', rutas: ['resultados', 'por-producto', 'grafica'] },
  productos: { t: 'Productos', i: 'caja', rutas: ['catalogo', 'lista', 'guia'] },
  peso: { t: 'Control por peso', i: 'botella', rutas: ['peso-botellas', 'peso-pesar', 'peso-corte', 'peso-mermas', 'peso-alta', 'peso-items', 'peso-recetas'] },
  inventario: { t: 'Inventario', i: 'codigo', rutas: ['inv-existencias', 'inv-escanear', 'inv-recibir', 'inv-surtir', 'inv-traspasos', 'inv-conteo', 'inv-codigos', 'inv-etiquetas', 'inv-movimientos'] },
};
const MENU = [
  { g: 'Día', items: ['inicio', 'captura', 'decisiones'] },
  { g: 'Registros', items: ['ventas', 'cotizaciones', 'compras'] },
  { g: 'Almacén', items: ['inventario', 'peso'] },
  { g: 'Más', items: ['analisis', 'productos', 'clientes', 'usuarios', 'config', 'config-precios', 'datos'] },
];
const itemMenu = (k) => (SECCIONES[k] ? { r: k, t: SECCIONES[k].t, i: SECCIONES[k].i, href: SECCIONES[k].rutas[0] } : { ...RUTAS.find((x) => x.r === k), href: k });
const BARRA_MOVIL = ['inicio', 'decisiones', 'ventas', 'cotizaciones'];

const leerLocal = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } };
const guardarLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const DEMO = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('demo');
const rutaActual = () => (location.hash.replace('#/', '') || 'inicio');
// '#/decisiones/precios' → ruta 'decisiones', sub 'precios'
const partes = (h) => { const [r, ...resto] = h.split('/'); return [r, resto.join('/')]; };

function periodoInicial() {
  const p = leerLocal('cp_periodo', null);
  if (p && p.desde && p.hasta) return p;
  const h = hoyISO();
  const fin = new Date(Number(h.slice(0, 4)), Number(h.slice(5, 7)), 0);
  return { desde: h.slice(0, 8) + '01', hasta: `${h.slice(0, 8)}${String(fin.getDate()).padStart(2, '0')}`, gastos: 0 };
}

function Login() {
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const [entrando, setEntrando] = useState(false);
  const entrar = async (e) => {
    e.preventDefault();
    setEntrando(true); setError('');
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pass });
    setEntrando(false);
    if (error) setError(/invalid/i.test(error.message) ? 'Correo o contraseña incorrectos.' : error.message);
  };
  return html`<div class="login"><form class="login-caja" onSubmit=${entrar}>
    <div class="logo"><${Logo} ancho=${240} /></div>
    <h1>Barra</h1><p class="sub">Entra con tu correo para continuar</p>
    <label class="campo"><span>Correo</span><input type="email" autocomplete="username" value=${email} onInput=${(e) => setEmail(e.target.value)} required /></label>
    <label class="campo"><span>Contraseña</span><input type="password" autocomplete="current-password" value=${pass} onInput=${(e) => setPass(e.target.value)} required /></label>
    ${error ? html`<div class="aviso rojo">${error}</div>` : null}
    <button class="btn ancho" disabled=${entrando}>${entrando ? 'Entrando…' : 'Entrar'}</button>
    <${TemaSwitch} />
  </form></div>`;
}

function App() {
  const [sesion, setSesion] = useState(undefined);
  const [acceso, setAcceso] = useState(null);
  const [db, setDb] = useState(null);
  const [sudo, setSudo] = useState(DEMO);
  const [error, setError] = useState('');
  const [ruta, setRuta] = useState(rutaActual());
  const [menu, setMenu] = useState(false);
  const [clave, setClave] = useState(false);
  const [accion, setAccion] = useState(null); // atajo para otra pantalla: { tipo: 'vender'|'cotizar', sku?, venta? }
  const [periodo, setPeriodoS] = useState(periodoInicial);
  const setPeriodo = (p) => { setPeriodoS(p); guardarLocal('cp_periodo', p); };

  useEffect(() => {
    const h = () => { setRuta(rutaActual()); setMenu(false); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);

  useEffect(() => {
    if (DEMO) {
      // Solo en esta computadora (localhost): datos de prueba sin entrar a la base. No guarda nada.
      setSesion({ user: { id: 'demo', email: 'demo (sin guardar)' } });
      setAcceso({ dueno: true, ubicaciones: [] });
      fetch('/__demo.json').then((r) => r.json()).then(setDb).catch((e) => setError(e.message));
      return;
    }
    sb.auth.getSession().then(({ data }) => setSesion(data.session));
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSesion(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (DEMO) return;
    if (!sesion) { setDb(null); setAcceso(null); setSudo(false); setError(''); enSucursal(null); return; }
    (async () => {
      try {
        const a = await miAcceso();
        setAcceso(a);
        if (a.dueno) { soySudo().then(setSudo, () => {}); setDb(await cargar()); }
      } catch (e) { setError(e.message); }
    })();
  }, [sesion && sesion.user.id]);

  const recargar = async (grupos) => {
    if (DEMO) return toast('Modo demo: no se guardan cambios');
    const tablas = grupos ? [...new Set(grupos.flatMap((g) => GRUPOS[g] || []))] : undefined;
    try { setDb(await cargar(tablas, db || {})); } catch (e) { toast(e.message, 'error'); }
  };

  const calc = useMemo(() => (db ? calcularTodo(db, periodo) : null), [db, periodo]);
  const ir = (r) => { location.hash = '#/' + r; };
  const hacer = (tipo, datos = {}) => { setAccion({ tipo, ...datos }); ir(tipo === 'vender' ? 'ventas' : 'cotizaciones'); };

  if (sesion === undefined) return html`<div class="cargando">Cargando…</div>`;
  if (!sesion) return html`<${Login} />`;
  const meta = sesion.user.user_metadata || {}, guardarClave = (c) => cambiarClavePropia(sb, c);
  if (acceso && (acceso.dueno || acceso.ubicaciones.length) && meta.cambiar_clave) return html`<${MiClave} correo=${sesion.user.email} guardar=${guardarClave} onSalir=${() => sb.auth.signOut()} />`;
  if (acceso && !acceso.dueno && acceso.ubicaciones.length) return html`<${Sucursal} sesion=${sesion} ubicaciones=${acceso.ubicaciones} cocina=${acceso.cocina} ruta=${ruta} onAcceso=${async () => setAcceso(await miAcceso())} />`;
  if (acceso && !acceso.dueno) return html`<div class="login"><div class="login-caja">
    <h1>Sin acceso</h1><p>El usuario <b>${sesion.user.email}</b> no tiene acceso a Barra. Pide a un administrador que lo agregue.</p>
    ${acceso.cocina === false ? null : html`<p><a href="cocina/">Ir a Inventario de cocina</a></p>`}
    <button class="btn sec ancho" onClick=${() => sb.auth.signOut()}>Salir</button></div></div>`;
  if (error) return html`<div class="cargando">No se pudieron leer los datos: ${error}<br /><button class="btn" onClick=${() => location.reload()}>Reintentar</button></div>`;
  if (!db || !calc) return html`<div class="cargando">Cargando datos…</div>`;

  const [rBase, sub] = partes(ruta);
  const R = RUTAS.find((x) => x.r === rBase) || RUTAS[0];
  const enMenu = R.padre || R.r;
  const seccion = SECCIONES[R.padre];
  const props = { db, calc, cfg: db.config, sudo, recargar, ir, periodo, setPeriodo, sub, accion, hacer, limpiarAccion: () => setAccion(null) };
  return html`<div class="app">
    <button class="saltar" onClick=${() => document.getElementById('contenido').focus()}>Saltar al contenido</button>
    <aside class=${'lateral' + (menu ? ' abierto' : '')} aria-label="Menú"><${BotonPanel} />
      <a class="marca" href="#/inicio"><${Logo} ancho=${188} /><small>Control de precios</small></a>
      ${acceso && acceso.cocina ? html`<${CambioApp} en="barra" />` : null}
      <nav>${MENU.map(({ g, items }) => html`<div class="grupo"><div class="grupo-t">${g}</div>
        ${items.map(itemMenu).map((x) => html`<a href=${'#/' + x.href} class=${x.r === enMenu ? 'on' : ''}><${Icono} n=${x.i} />${x.t}</a>`)}</div>`)}</nav>
      <${TemaSwitch} />
      <${MenuCuenta} correo=${sesion.user.email} onClave=${() => setClave(true)} onSalir=${() => sb.auth.signOut()} />
    </aside>
    ${menu ? html`<div class="velo" onClick=${() => setMenu(false)}></div>` : null}
    <main class="contenido" id="contenido" tabIndex="-1"><${Buscador} db=${db} calc=${calc} recargar=${recargar} hacer=${hacer} />
      ${seccion ? html`<${Pestanas} etiqueta=${seccion.t} items=${seccion.rutas.filter((r) => sudo || !RUTAS.find((x) => x.r === r).sudo).map((r) => ({ href: '#/' + r, t: RUTAS.find((x) => x.r === r).t, on: r === R.r }))} />` : null}
      <${R.V} ...${props} key=${R.r} /></main>
    <nav class="barra-movil" aria-label="Accesos rápidos">
      ${BARRA_MOVIL.map((r) => { const x = itemMenu(r); return html`<a href=${'#/' + x.href} class=${enMenu === r ? 'on' : ''}><${Icono} n=${x.i} t=${21} /><small>${x.t.split(' ')[0]}</small></a>`; })}
      <button class=${menu ? 'on' : ''} onClick=${() => setMenu(!menu)}><${Icono} n="menu" t=${21} /><small>Más</small></button>
    </nav>
    ${clave ? html`<${MiClave} correo=${sesion.user.email} guardar=${guardarClave} onListo=${() => setClave(false)} onCerrar=${() => setClave(false)} />` : null}
    ${DEMO ? null : html`<${AvisoAltas} usuario=${sesion.user.id} leer=${() => rpc('cp_avisos_altas')} vistas=${(id) => rpc('cp_avisos_vistos', { p_hasta: id })} clientes="#/clientes" />`}
    <${Toasts} />
    <${Confirmaciones} />
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));
