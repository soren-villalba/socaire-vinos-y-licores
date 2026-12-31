// Usuarios de Barra y Cocina: una sola pantalla para los dos sistemas, y el cambio de la contraseña propia.
// Los permisos los decide la base (migraciones/2026-12-29_usuarios.sql). Las cuentas y contraseñas las crea la función
// "usuarios" de Supabase (supabase/functions/usuarios), porque necesitan una llave que nunca debe llegar a la página.
import { html, useState, useEffect, Cab, Tabla, Campo, Info, Modal, intentar, toast, confirmar } from './ui.js';

const falla = (m) => { throw new Error(m); };
export function apiUsuarios(sb) {
  const rpc = async (n, a) => {
    const { data, error } = await sb.rpc(n, a);
    if (error) falla(error.code === 'PGRST202' ? 'FALTA_BASE' : /jwt|token/i.test(error.message) ? 'Tu sesión venció. Sal y vuelve a entrar.' : /failed to fetch|network/i.test(error.message) ? 'Sin conexión: no se guardó.' : error.message);
    return data;
  };
  const cuenta = async (cuerpo) => {
    const { data, error } = await sb.functions.invoke('usuarios', { body: cuerpo });
    if (!error) return data;
    const r = error.context, x = r && typeof r.json === 'function' ? await r.json().catch(() => null) : null;
    if (x && x.error) falla(x.error);
    falla(r && r.status === 404 ? 'Falta instalar la función «usuarios» en Supabase. Mientras tanto no se pueden crear cuentas ni cambiar contraseñas desde aquí.' : 'No hubo respuesta de la función «usuarios» de Supabase. Revisa el internet o que esté instalada.');
  };
  return {
    lista: () => rpc('cp_usr_lista'),
    guardar: (p) => rpc('cp_usr_guardar', { p }),
    sudo: (correo, v) => rpc('cp_sudo_poner', { p_correo: correo, p_sudo: v }),
    crear: (correo, clave, nombre) => cuenta({ accion: 'crear', correo, clave, nombre }),
    clave: (correo, clave) => cuenta({ accion: 'clave', correo, clave }),
  };
}
export async function cambiarClavePropia(sb, clave) {
  const { error } = await sb.auth.updateUser({ password: clave, data: { cambiar_clave: false } });
  if (error) falla(/different|same/i.test(error.message) ? 'Elige una contraseña distinta a la actual.' : /reauth|recent/i.test(error.message) ? 'Por seguridad, sal, vuelve a entrar e inténtalo otra vez.' : /weak|password/i.test(error.message) ? 'Esa contraseña es muy fácil: usa una más larga.' : error.message);
}

/** Contraseña temporal fácil de dictar: sin letras ni números que se confundan. */
export function claveTemporal() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789', n = crypto.getRandomValues(new Uint32Array(12));
  return [...n].map((x) => abc[x % abc.length]).join('').replace(/(.{4})(?=.)/g, '$1-');
}

/** Contraseña propia. obligatorio: primer ingreso con una contraseña temporal. */
export function MiClave({ correo, guardar, onListo, onCerrar, onSalir }) {
  const [a, setA] = useState(''), [b, setB] = useState(''), [error, setError] = useState(''), [ocupado, setOcupado] = useState(false);
  const enviar = async (e) => {
    e.preventDefault();
    if (a.length < 8) return setError('Usa al menos 8 caracteres.');
    if (a !== b) return setError('Las dos contraseñas no son iguales.');
    setOcupado(true); setError('');
    try { await guardar(a); toast('Contraseña guardada'); onListo && onListo(); } catch (x) { setError(x.message); }
    setOcupado(false);
  };
  const forma = html`<form onSubmit=${enviar}><input type="email" autocomplete="username" value=${correo} readonly hidden />
    <${Campo} t="Contraseña nueva" nota="Al menos 8 caracteres."><input type="password" autocomplete="new-password" value=${a} onInput=${(e) => setA(e.target.value)} required /><//>
    <${Campo} t="Escríbela otra vez"><input type="password" autocomplete="new-password" value=${b} onInput=${(e) => setB(e.target.value)} required /><//>
    ${error ? html`<div class="aviso rojo">${error}</div>` : null}
    <div class="barra-accion"><button class="btn" disabled=${ocupado}>Guardar contraseña</button>${onCerrar ? html`<button type="button" class="btn sec" onClick=${onCerrar}>Cancelar</button>` : html`<button type="button" class="btn sec" onClick=${onSalir}>Salir</button>`}</div></form>`;
  return onCerrar ? html`<${Modal} titulo="Mi contraseña" onCerrar=${onCerrar} ancho="420px">${forma}<//>`
    : html`<div class="login"><div class="login-caja"><h1>Elige tu contraseña</h1><p class="sub">Entraste con una temporal. Cámbiala por una que solo tú sepas.</p>${forma}</div></div>`;
}

const VACIA = { correo: '', nombre: '', general: false, barra: [], cocinas: [] };
const ROL = { admin: 'Administrador', operador: 'Operador' };

// Con `ayuda`, el (i) va junto al texto y fuera del botón: un botón no puede llevar otro dentro.
const Interruptor = ({ v, onCambio, t, chico, ayuda }) => ayuda ? html`<div class="usr-sw"><span onClick=${() => onCambio(!v)}>${t}</span><${Info}>${ayuda}<//><${Interruptor} chico ...${{ v, onCambio, t }} /></div>` : html`<button type="button" class=${'tema-switch usr-switch' + (chico ? ' chico' : '')} role="switch" aria-checked=${v} aria-label=${chico ? t : null} title=${chico ? t : null}
  onClick=${(e) => { e.stopPropagation(); onCambio(!v); }}>${chico ? null : html`<span>${t}</span>`}<span class="pista" aria-hidden="true"><span class="perilla"></span></span></button>`;

const plano = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Busca por nombre de la tienda o del cliente. La lista sigue abierta al elegir, para agregar varias de un cliente seguidas. */
function BuscarTienda({ tiendas, etiqueta, onElegir }) {
  const [txt, setTxt] = useState(''), [abierto, setAbierto] = useState(false), [pos, setPos] = useState(0);
  const palabras = plano(txt).split(/\s+/).filter(Boolean), hay = tiendas.filter((t) => { const h = plano(`${t.nombre} ${t.cliente || ''}`); return palabras.every((w) => h.includes(w)); });
  const ops = hay.slice(0, 12), i = Math.min(pos, Math.max(0, ops.length - 1));
  const tecla = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAbierto(true); setPos((i + (e.key === 'ArrowDown' ? 1 : ops.length - 1)) % Math.max(1, ops.length)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (abierto && ops[i]) onElegir(ops[i]); } // no manda el formulario
    else if (e.key === 'Escape' && abierto) { e.stopPropagation(); setAbierto(false); }
  };
  if (!tiendas.length) return null;
  return html`<div class="usr-buscar"><span class="selprod"><input role="combobox" aria-expanded=${abierto} aria-label=${etiqueta} autocomplete="off" value=${txt} placeholder=${`${etiqueta}: busca por tienda o cliente`}
      onFocus=${() => setAbierto(true)} onClick=${() => setAbierto(true)} onBlur=${() => { setAbierto(false); setTxt(''); }} onKeyDown=${tecla} onInput=${(e) => { setTxt(e.target.value); setPos(0); setAbierto(true); }} />
    ${abierto ? html`<ul class="selprod-lista" role="listbox">${ops.length ? ops.map((t, n) => html`<li role="option" key=${t.id} aria-selected=${n === i} class=${n === i ? 'on' : ''} onMouseDown=${(e) => { e.preventDefault(); onElegir(t); }}>${t.nombre}<small>${t.cliente || ''}</small></li>`) : html`<li class="vacio">No encontré esa tienda o cliente.</li>`}
      ${hay.length > ops.length ? html`<li class="vacio">Hay ${hay.length - ops.length} más: escribe para encontrarla.</li>` : null}</ul>` : null}</span></div>`;
}

/** SUDO: entra a todo y nadie se lo puede quitar (migraciones/2026-12-31_sudo.sql). Aquí solo se ve; su nombre lo cambia esa persona o el principal. */
function FichaSudo({ d, x, api, onCerrar, onGuardado, onClave, onSudo }) {
  const [nombre, setNombre] = useState(x.nombre || ''), puede = x.yo || d.principal;
  const guardar = async (e) => { e.preventDefault(); await intentar(async () => onGuardado(await api.guardar({ correo: x.correo, nombre })), 'Cambios guardados'); };
  return html`<${Modal} titulo=${x.nombre || x.correo} onCerrar=${onCerrar} ancho="560px"><form onSubmit=${guardar}>
    <div class="rejilla2"><${Campo} t="Nombre"><input value=${nombre} required disabled=${!puede} onInput=${(e) => setNombre(e.target.value)} /><//><${Campo} t="Correo"><input type="email" value=${x.correo} disabled /><//></div>
    <p>${x.yo ? 'Eres SUDO: entras' : 'Es SUDO: entra'} a todo Barra y a todas las cocinas, también a las que se agreguen después.</p>
    <p class="nota">${d.principal ? (x.yo ? 'Nadie puede quitarte el acceso ni cambiar tu contraseña.' : 'Solo tú puedes quitarle SUDO o cambiar su contraseña.') : 'Solo el SUDO principal puede cambiar esto.'}</p>
    <div class="barra-accion">${puede ? html`<button class="btn">Guardar</button>` : null}<button type="button" class="btn sec" onClick=${onCerrar}>${puede ? 'Cancelar' : 'Cerrar'}</button>
      ${d.principal && !x.yo ? html`${x.otros ? null : html`<button type="button" class="btn sec" onClick=${onClave}>Contraseña nueva</button>`}<button type="button" class="btn peligro" onClick=${onSudo}>Quitar SUDO</button>` : null}</div></form><//>`;
}

function Editor({ d, x, api, onCerrar, onGuardado, onEntrega, onClave, onQuitar, onSudo }) {
  const nueva = !x;
  // En los dos sistemas: una fila por sucursal, con "No entra", Operador o Administrador.
  const filas = (lugares, tengo) => lugares.map((u) => ({ id: u.id, rol: (tengo.find((y) => y.id === u.id) || {}).rol || null }));
  const [p, setP] = useState(() => ({ ...VACIA, ...x, activo: !x || !x.barra.length || x.barra.some((y) => y.activo), barra: filas(d.ubicaciones, x ? x.barra : []), cocinas: filas(d.cocinas, x ? x.cocinas : []) }));
  const [creada, setCreada] = useState(null), [ocupado, setOcupado] = useState(false);
  const correo = p.correo.trim().toLowerCase();
  const poner = (k, id, rol) => setP({ ...p, [k]: p[k].map((c) => (c.id === id ? { id, rol } : c)) });
  const enBarra = p.barra.some((c) => c.rol);
  const guardar = async (e) => {
    e.preventDefault();
    if (nueva && d.personas.some((y) => y.correo === correo)) return toast('Esa persona ya está en la lista. Ábrela para cambiarla.', 'error');
    if (nueva && !p.general && !enBarra && !p.cocinas.some((c) => c.rol)) return toast('Elige a qué puede entrar.', 'error');
    setOcupado(true);
    await intentar(async () => {
      let clave = creada && creada.correo === correo ? creada.clave : null, existia = false;
      if (!clave && (nueva || !x.cuenta)) {
        const c = claveTemporal(), r = await api.crear(correo, c, p.nombre.trim());
        if (r.ya_existia) existia = true; else { clave = c; setCreada({ correo, clave: c }); } // si algo falla después, no se pierde
      }
      const nuevo = await api.guardar({ correo, nombre: p.nombre, cocinas: p.cocinas, ...(d.general ? { general: p.general } : {}), barra: p.barra.map((c) => ({ ...c, activo: p.activo })) });
      onGuardado(nuevo);
      if (clave) onEntrega({ correo, clave }); else toast(existia ? 'Acceso guardado. Ya tenía cuenta: entra con su contraseña de siempre.' : 'Cambios guardados');
    });
    setOcupado(false);
  };
  const boton = (on, t, f, off) => html`<button type="button" class=${'fbtn' + (on ? ' on' : '')} aria-pressed=${on} disabled=${off} onClick=${f}>${t}</button>`;
  // Pocas tiendas: todas a la vista. Con varios clientes o muchas tiendas: solo las que tiene, y un buscador para agregar más.
  const buscar = (d.clientes || []).length > 1, cliente = (c) => (buscar ? ((d.clientes || []).find((k) => k.id === c.cliente_id) || {}).nombre : null);
  const fila = (k, c, yo, opciones) => { const r = p[k].find((y) => y.id === c.id).rol, fijo = yo && r === 'admin';
    return html`<div class="usr-coc" key=${c.id}><span>${c.nombre}${cliente(c) ? html`<small class="tenue">${cliente(c)}</small>` : null}</span><div class="filtro">${opciones.map(([v, t]) => boton(r === v, t, () => poner(k, c.id, v), fijo && v !== 'admin'))}
      ${opciones.length < 3 ? html`<button type="button" class="x" disabled=${fijo} aria-label=${`Quitar ${c.nombre}`} title="Quitar" onClick=${() => poner(k, c.id, null)}>×</button>` : null}</div></div>`; };
  const ROLES = [['operador', 'Operador'], ['admin', 'Administrador']];
  const lugares = (k, xs, yo) => { if (!buscar && xs.length <= 8) return xs.map((c) => fila(k, c, yo, [[null, 'No entra'], ...ROLES]));
    const rol = (c) => p[k].find((y) => y.id === c.id).rol, suyas = xs.filter(rol);
    return html`${suyas.length ? suyas.map((c) => fila(k, c, yo, ROLES)) : html`<p class="nota">No entra a ninguna.</p>`}
      <${BuscarTienda} tiendas=${xs.filter((c) => !rol(c)).map((c) => ({ ...c, cliente: cliente(c) }))} etiqueta=${k === 'barra' ? 'Agregar barra' : 'Agregar cocina'} onElegir=${(c) => poner(k, c.id, 'operador')} />`; };
  return html`<${Modal} titulo=${nueva ? 'Nueva persona' : x.nombre || x.correo} onCerrar=${onCerrar} ancho="560px"><form class="usr-forma" onSubmit=${guardar}>
    <div class="rejilla2"><${Campo} t="Nombre"><input value=${p.nombre || ''} required onInput=${(e) => setP({ ...p, nombre: e.target.value })} /><//>
      <${Campo} t="Correo"><input type="email" value=${p.correo} required disabled=${!nueva} onInput=${(e) => setP({ ...p, correo: e.target.value })} /><//></div>
    ${d.general || d.ubicaciones.length ? html`<fieldset class="usr-sis"><legend>Barra<${Info}>El operador solo pesa botellas: no ve mermas ni cuánto debería haber. El administrador da de alta las botellas, compara contra Wansoft y maneja a su gente. Ninguno de los dos ve precios.<//></legend>
      ${lugares('barra', d.ubicaciones, p.yo && !p.general)}
      ${enBarra && !p.yo && !p.general ? html`<${Interruptor} v=${p.activo} onCambio=${(v) => setP({ ...p, activo: v })} t="Puede entrar a Barra" />` : null}
      ${d.general ? html`${p.yo ? html`<p class="nota">Tienes Control de precios. Solo te lo puede quitar otra persona que también lo tenga.</p>` : html`<${Interruptor} v=${p.general} onCambio=${(v) => setP({ ...p, general: v })} t="Control de precios"
        ayuda="Abre toda Barra, en todas las sucursales: costos, precios, compras, ventas, clientes, inventario y usuarios. Dáselo solo a quien deba ver todo." />`}` : null}</fieldset>` : null}
    ${d.cocinas.length ? html`<fieldset class="usr-sis"><legend>Cocina<${Info}>El operador solo captura: no ve ventas, recetas, precios ni cuánto debería quedar.<//></legend>${lugares('cocinas', d.cocinas, p.yo)}</fieldset>` : null}
    <div class="barra-accion"><button class="btn" disabled=${ocupado}>${ocupado ? 'Guardando…' : nueva ? 'Dar de alta' : 'Guardar'}</button><button type="button" class="btn sec" onClick=${onCerrar}>Cancelar</button>
      ${x && !x.yo ? html`${x.cuenta && !x.otros ? html`<button type="button" class="btn sec" onClick=${onClave}>Contraseña nueva</button>` : null}${d.principal && x.cuenta ? html`<button type="button" class="btn sec" onClick=${onSudo}>Hacer SUDO</button>` : null}<button type="button" class="btn peligro" onClick=${onQuitar}>Quitar acceso</button>` : null}</div>
    ${x && x.otros ? html`<p class="nota">También entra a algo que tú no administras; por eso su contraseña solo la puede cambiar quien administre todo.</p>` : null}</form><//>`;
}

/** La contraseña temporal se enseña una sola vez, para pasársela a la persona. */
function Entrega({ x, onCerrar }) {
  const texto = `Correo: ${x.correo}\nContraseña temporal: ${x.clave}`;
  const copiar = async () => { try { await navigator.clipboard.writeText(texto); toast('Copiado'); } catch { toast('No se pudo copiar: selecciónalo a mano.', 'error'); } };
  return html`<${Modal} titulo="Pásale estos datos" onCerrar=${onCerrar} ancho="440px"><p class="nota">Al entrar, la página le pide elegir su propia contraseña. Esta temporal no se vuelve a mostrar.</p>
    <dl class="resumen"><dt>Correo</dt><dd>${x.correo}</dd><dt>Contraseña temporal</dt><dd class="mono usr-clave">${x.clave}</dd></dl>
    <div class="barra-accion"><button class="btn" onClick=${copiar}>Copiar</button><button class="btn sec" onClick=${onCerrar}>Listo</button></div><//>`;
}

export function Usuarios({ api, titulo = true }) {
  const [d, setD] = useState(null), [falta, setFalta] = useState(''), [editar, setEditar] = useState(null), [entrega, setEntrega] = useState(null);
  useEffect(() => { api.lista().then((r) => (r.general === undefined ? setFalta('FALTA_BASE') : setD(r)), (e) => setFalta(e.message)); }, []);
  const cab = titulo ? html`<${Cab} titulo="Usuarios" ayuda="Quién entra a Barra y a Cocina, y qué puede ver.">${d ? html`<button class="btn" onClick=${() => setEditar({})}>Nueva persona</button>` : null}<//>`
    : d ? html`<div class="barra-accion usr-alta"><button class="btn" onClick=${() => setEditar({})}>Nueva persona</button></div>` : null;
  if (falta) return html`<div>${cab}<div class="aviso ambar">${falta === 'FALTA_BASE' ? html`Falta preparar la base para esta pantalla. Hay que ejecutar en Supabase <span class="mono">migraciones/2026-12-29_usuarios.sql</span> luego <span class="mono">2026-12-29_usuarios_barra_roles.sql</span> y al final <span class="mono">2026-12-29_usuarios_tres_permisos.sql</span>, y recargar.` : falta}</div></div>`;
  if (!d) return html`<div>${cab}<div class="vacio">Cargando…</div></div>`;
  const nom = (xs, id) => (xs.find((y) => y.id === id) || {}).nombre;
  const lista = (xs, ys) => ys.map((c) => (nom(xs, c.id) ? `${nom(xs, c.id)}: ${ROL[c.rol].toLowerCase()}` : null)).filter(Boolean).join(', ');
  const enBarra = (x) => (x.sudo ? 'SUDO, entra a todo' : x.general ? 'Control de precios, todas las sucursales' : lista(d.ubicaciones, x.barra)), activo = (x) => x.barra.some((c) => c.activo);
  const enCocina = (x) => (x.sudo ? 'SUDO, entra a todo' : lista(d.cocinas, x.cocinas));
  const hayBarra = d.general || d.ubicaciones.length > 0;
  const activar = (x, v) => intentar(async () => setD(await api.guardar({ correo: x.correo, barra: x.barra.map((c) => ({ ...c, activo: v })) })), v ? 'Ya puede entrar a Barra' : 'Ya no puede entrar a Barra');
  const clave = async (x) => {
    if (!(await confirmar(`${x.nombre || x.correo} ya no podrá usar su contraseña actual. Te doy una temporal para que se la pases.`, { titulo: 'Contraseña nueva', ok: 'Crear contraseña' }))) return;
    await intentar(async () => { const c = claveTemporal(); await api.clave(x.correo, c); setEditar(null); setEntrega({ correo: x.correo, clave: c }); });
  };
  const sudo = async (x) => {
    const n = x.nombre || x.correo, v = !x.sudo;
    if (!(await confirmar(v ? `${n} entrará a todo: precios, clientes, usuarios y todas las tiendas de Barra y Cocina. Nadie más que tú podrá quitárselo.` : `${n} dejará de estar protegido. Conserva Control de precios y sus cocinas hasta que se los quites.`, { titulo: v ? 'Hacer SUDO' : 'Quitar SUDO', ok: v ? 'Hacer SUDO' : 'Quitar SUDO', peligro: !v }))) return;
    await intentar(async () => { setD(await api.sudo(x.correo, v)); setEditar(null); }, v ? 'Ya es SUDO' : 'Ya no es SUDO');
  };
  const quitar = async (x) => {
    if (!(await confirmar(`${x.nombre || x.correo} ya no podrá entrar a ${[(x.general || x.barra.length > 0) && 'Barra', x.cocinas.length > 0 && 'Cocina'].filter(Boolean).join(' ni a ')}. Lo que capturó se conserva.`, { titulo: 'Quitar acceso', ok: 'Quitar', peligro: true }))) return;
    await intentar(async () => { setD(await api.guardar({ correo: x.correo, nombre: x.nombre, ...(d.general ? { general: false } : {}), barra: x.barra.map((c) => ({ id: c.id, rol: null })), cocinas: x.cocinas.map((c) => ({ id: c.id, rol: null })) })); setEditar(null); }, 'Acceso quitado');
  };
  const Ficha = editar && editar.sudo ? FichaSudo : Editor;
  const cols = [{ k: 'nombre', t: 'Persona', principal: true, v: (x) => x.nombre || x.correo, f: (v, x) => html`${v}${x.yo ? html` <small class="tenue">(tú)</small>` : null}` }, { k: 'correo', t: 'Correo' },
    ...(hayBarra ? [{ k: 'barra', t: 'Barra', v: enBarra, f: (v, x) => (!x.general && !x.sudo && x.barra.length && !x.yo ? html`<span class="usr-barra"><${Interruptor} chico v=${activo(x)} onCambio=${(n) => activar(x, n)} t=${`${activo(x) ? 'Desactivar' : 'Activar'} Barra para ${x.nombre || x.correo}`} /><span class=${activo(x) ? '' : 'tenue'}>${v}${activo(x) ? '' : ' (desactivado)'}</span></span>` : v) }] : []), ...(d.cocinas.length ? [{ k: 'cocinas', t: 'Cocina', v: enCocina }] : []),
    { k: 'cuenta', t: 'Cuenta', f: (v) => (v ? 'Lista' : html`<span class="badge ambar">Sin crear</span>`) }];
  return html`<div>${cab}<${Tabla} cols=${cols} filas=${d.personas} clave=${(x) => x.correo} onFila=${setEditar} />
    ${editar ? html`<${Ficha} key=${editar.correo || 'nueva'} d=${d} x=${editar.correo ? editar : null} api=${api} onCerrar=${() => setEditar(null)} onGuardado=${(n) => { setD(n); setEditar(null); }} onEntrega=${setEntrega} onClave=${() => clave(editar)} onQuitar=${() => quitar(editar)} onSudo=${() => sudo(editar)} />` : null}
    ${entrega ? html`<${Entrega} x=${entrega} onCerrar=${() => setEntrega(null)} />` : null}</div>`;
}
