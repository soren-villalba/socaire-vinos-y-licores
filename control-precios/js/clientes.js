// Clientes y sus tiendas: un solo sistema para todos (cliente → tiendas → usuarios). Solo para Control de precios.
// La misma pantalla sale en Barra y en Cocina: un cliente puede tener solo uno de los dos sistemas.
// Una tienda es una sucursal de Barra, una de Cocina o las dos con el mismo nombre. Quién entra a cada una se da en Usuarios.
// Todo pasa por las funciones cp_cli_* (migraciones/2026-12-31_clientes.sql).
import { html, useState, useEffect, Cab, Tabla, Campo, Modal, intentar, confirmar } from './ui.js';
import { EstadoCobro, FormaCobro } from './cobros.js';

const sistemas = (t) => [t.ubicacion_id && 'Barra', t.cocina_id && 'Cocina'].filter(Boolean);
const cuantas = (n) => `${n} ${n === 1 ? 'tienda' : 'tiendas'}`;

// Se propone solo el sistema en el que está la persona: cada barra y cada cocina se cobran aparte.
function AltaTienda({ onAgregar, ocupado, t, en }) {
  const [p, setP] = useState({ nombre: '', barra: en === 'barra', cocina: en === 'cocina' });
  const enviar = async (e) => { e.preventDefault(); if (await onAgregar(p)) setP({ ...p, nombre: '' }); };
  return html`<form class="cli-nueva" onSubmit=${enviar}><${Campo} t="Tienda nueva"><input value=${p.nombre} required onInput=${(e) => setP({ ...p, nombre: e.target.value })} /><//>
    <div class="cli-check">${[['barra', 'Barra'], ['cocina', 'Cocina']].map(([k, n]) => html`<label class="check"><input type="checkbox" checked=${p[k]} onChange=${(e) => setP({ ...p, [k]: e.target.checked })} /> ${n}</label>`)}</div>
    <button class="btn" disabled=${ocupado || (!p.barra && !p.cocina)}>${t}</button></form>`;
}

function Ficha({ en, usuarios, c, clientes, guardar, ocupado, onCerrar, cobros, cobrar }) {
  const [nombre, setNombre] = useState(c.nombre), cobro = cobros && cobros.find((x) => x.cliente_id === c.id);
  const mover = async (t, id) => {
    const a = clientes.find((x) => x.id === id);
    if (!(await confirmar(`${t.nombre} pasará de ${c.nombre} a ${a.nombre} con sus botellas, semanas y usuarios.${t.ubicacion_id ? ` En Barra usará los items y recetas de Wansoft de ${a.nombre}.` : ''}`, { titulo: 'Pasar a otro cliente', ok: 'Pasar tienda' }))) return;
    guardar('cp_cli_mover', { p_ubicacion: t.ubicacion_id, p_cocina: t.cocina_id, p_cliente: id }, 'Tienda cambiada de cliente');
  };
  const borrar = async () => { if (await confirmar(`Se borrará ${c.nombre}. No tiene tiendas.`, { titulo: 'Borrar cliente', ok: 'Borrar', peligro: true }) && await guardar('cp_cli_borrar', { p_id: c.id }, 'Cliente borrado')) onCerrar(); };
  return html`<${Modal} titulo=${c.nombre} onCerrar=${onCerrar} ancho="600px">
    <form class="cli-nombre" onSubmit=${(e) => { e.preventDefault(); guardar('cp_cli_guardar', { p: { id: c.id, nombre } }, 'Nombre guardado'); }}><${Campo} t="Nombre del cliente"><input value=${nombre} required onInput=${(e) => setNombre(e.target.value)} /><//>
      ${nombre.trim() !== c.nombre ? html`<button class="btn sec" disabled=${ocupado}>Guardar nombre</button>` : null}</form>
    <h3>${c.tiendas.length ? cuantas(c.tiendas.length) : 'Todavía no tiene tiendas'}</h3>
    ${c.tiendas.map((t) => html`<div class="cli-tienda" key=${`${t.ubicacion_id}-${t.cocina_id}`}><b>${t.nombre}</b><span class="tenue">${sistemas(t).join(' y ')}${t.activa ? '' : ' (desactivada)'}</span>
      ${t.principal ? html`<small class="tenue">Almacén principal</small>` : clientes.length > 1 ? html`<select aria-label=${`Pasar ${t.nombre} a otro cliente`} disabled=${ocupado} value="" onChange=${(e) => { const id = Number(e.target.value); e.target.value = ''; if (id) mover(t, id); }}><option value="">Pasar a otro cliente…</option>${clientes.filter((x) => x.id !== c.id).map((x) => html`<option value=${x.id}>${x.nombre}</option>`)}</select>` : null}</div>`)}
    <${AltaTienda} en=${en} t="Agregar tienda" ocupado=${ocupado} onAgregar=${(p) => guardar('cp_cli_tienda', { p: { ...p, cliente_id: c.id } }, `Tienda agregada. Da acceso a su gente en ${usuarios}.`)} />
    ${cobros ? html`<${FormaCobro} key=${cobro && cobro.activo} c=${cobro} ocupado=${ocupado} onPoner=${(m, f) => cobrar('cp_cobro_poner', { p_cliente: c.id, p_monto: m, p_fecha: f }, 'Aviso de pago guardado')} onQuitar=${() => cobrar('cp_cobro_quitar', { p_cliente: c.id }, 'Aviso de pago quitado')} />` : null}
    ${c.tiendas.length ? null : html`<div class="barra-accion"><button class="btn peligro" disabled=${ocupado} onClick=${borrar}>Borrar cliente</button></div>`}<//>`;
}

/** `en`: 'barra' o 'cocina'. `rpc(nombre, args)`: la conexión de cada sistema. `recargar()`: trae las tiendas que cambiaron. `usuarios`: dónde se da acceso. */
export function Clientes({ en, rpc, recargar, usuarios }) {
  const [xs, setXs] = useState(null), [falta, setFalta] = useState(''), [ver, setVer] = useState(null), [nuevo, setNuevo] = useState(false), [nombre, setNombre] = useState(''), [ocupado, setOcupado] = useState(false);
  const [cobros, setCobros] = useState(null); // null = no es SUDO, o la base sin 2026-12-31_aviso_de_pago.sql: esa parte no se muestra
  useEffect(() => { rpc('cp_cli_lista').then(setXs, (e) => setFalta(e.message)); rpc('cp_cobro_lista').then(setCobros, () => {}); }, []);
  const cobrar = async (fn, args, ok) => { setOcupado(true); const r = await intentar(() => rpc(fn, args), ok); if (r) setCobros(r); setOcupado(false); };
  const guardar = async (fn, args, ok) => {
    setOcupado(true);
    const r = await intentar(() => rpc(fn, args), ok);
    if (r) { setXs(r.clientes || r); await recargar(); }
    setOcupado(false);
    return r;
  };
  const crear = async (e) => { e.preventDefault(); const r = await guardar('cp_cli_guardar', { p: { nombre } }, 'Cliente creado'); if (r) { setNuevo(false); setNombre(''); setVer(r.id); } };
  const cab = html`<${Cab} titulo="Clientes" sub="Cada cliente con sus tiendas." ayuda=${`Cada persona entra solo a las tiendas que le des en ${usuarios}, así que un cliente no ve nada de otro. Los items y recetas de Wansoft de Barra son de cada cliente; el catálogo de botellas, sin precios, es común.`}>${xs ? html`<button class="btn" onClick=${() => setNuevo(true)}>Nuevo cliente</button>` : null}<//>`;
  if (falta) return html`<div>${cab}<div class="aviso ambar">${/actualización/.test(falta) ? html`Falta preparar la base para los clientes. Hay que ejecutar en Supabase <span class="mono">migraciones/2026-12-31_clientes.sql</span> y recargar.` : falta}</div></div>`;
  if (!xs) return html`<div>${cab}<div class="vacio">Cargando…</div></div>`;
  const c = xs.find((x) => x.id === ver);
  const lista = (k) => (x) => x.tiendas.filter((t) => t[k]).length;
  return html`<div>${cab}<${Tabla} filas=${xs} clave=${(x) => x.id} onFila=${(x) => setVer(x.id)} vacio="Todavía no hay clientes." cols=${[{ k: 'nombre', t: 'Cliente', principal: true }, { k: 'tiendas', t: 'Tiendas', v: (x) => x.tiendas.map((t) => t.nombre).join(', '), f: (v) => v || html`<span class="tenue">Sin tiendas</span>` },
      { k: 'barra', t: 'En Barra', v: lista('ubicacion_id'), f: 'cant' }, { k: 'cocina', t: 'En Cocina', v: lista('cocina_id'), f: 'cant' },
      ...(cobros ? [{ k: 'cobro', t: 'Aviso de pago', v: (x) => { const y = cobros.find((z) => z.cliente_id === x.id && z.activo); return y ? y.fecha_corte : null; }, f: (_v, x) => html`<${EstadoCobro} c=${cobros.find((z) => z.cliente_id === x.id)} />` }] : [])]} />
    ${nuevo ? html`<${Modal} titulo="Nuevo cliente" onCerrar=${() => setNuevo(false)} ancho="440px"><form onSubmit=${crear}><${Campo} t="Nombre del cliente"><input value=${nombre} required onInput=${(e) => setNombre(e.target.value)} /><//>
      <div class="barra-accion"><button class="btn" disabled=${ocupado}>Crear y agregar tiendas</button><button type="button" class="btn sec" onClick=${() => setNuevo(false)}>Cancelar</button></div></form><//>` : null}
    ${c ? html`<${Ficha} key=${c.id} ...${{ en, usuarios, c, clientes: xs, guardar, ocupado, cobros, cobrar }} onCerrar=${() => setVer(null)} />` : null}</div>`;
}
