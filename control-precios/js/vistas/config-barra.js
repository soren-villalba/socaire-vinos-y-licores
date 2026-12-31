// Configuración de una barra: su nombre, el shot y la tolerancia, otra barra, usuarios y bitácora. Es lo mismo que Configuración en
// Cocina. La usan el administrador de la barra (js/sucursal.js) y Control de precios (js/app.js), que elige cuál.
// Todo pasa por funciones cp_suc_* (migraciones/2026-12-31_configuracion_de_barra.sql). Lo de precios está en ajustes.js.
import { html, useState, useEffect, fmt, Cab, Tabla, Campo, Info, NumInput, Filtro, intentar, toast } from '../ui.js';
import { rpc } from '../datos.js';
import { cfgDeBarra, hayVariasUbicaciones, porCliente } from '../ubicaciones.js';
import { shotsPorBotella } from '../peso.js';
import { useUbicacion } from './ubicacion-ui.js';

function Bitacora({ ub }) {
  const [b, setB] = useState(null);
  useEffect(() => { let vivo = true; intentar(async () => { const r = await rpc('cp_suc_bitacora', { p_ubicacion: ub }); if (vivo) setB(r); }); return () => { vivo = false; }; }, [ub]);
  return html`<${Tabla} filas=${b || []} clave=${(x) => x.id} vacio=${b ? 'Sin movimientos.' : 'Cargando…'} cols=${[{ k: 'fecha', t: 'Cuándo', f: (v) => new Date(v).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) },
    { k: 'accion', t: 'Qué', principal: true }, { k: 'detalle', t: 'Detalle', sort: false, cls: 'rec-lleva' }, { k: 'correo', t: 'Quién' }]} />`;
}

function Barra({ db, ub, recargar, onNueva }) {
  const u = db.ubicaciones.find((x) => x.id === ub), cfg = cfgDeBarra(db, ub);
  const [n, setN] = useState(u.nombre), [shot, setShot] = useState(cfg.shot_ml), [tol, setTol] = useState(cfg.peso_tolerancia), [nueva, setNueva] = useState(''), [ocupado, setOcupado] = useState(false);
  const hacer = async (f, ok) => { setOcupado(true); const r = await intentar(f, ok); setOcupado(false); return r; };
  const guardar = (e) => {
    e.preventDefault();
    if (!n.trim()) return toast('Escribe el nombre.', 'error');
    if (!(shot > 0 && shot <= 500)) return toast('El tamaño del shot debe estar entre 1 y 500 ml.', 'error');
    if (!(tol !== null && tol >= 0 && tol <= 0.5)) return toast('La tolerancia debe estar entre 0% y 50%.', 'error');
    hacer(async () => { await rpc('cp_suc_config', { p_ubicacion: ub, p: { nombre: n.trim(), shot_ml: shot, peso_tolerancia: tol } }); await recargar(); }, 'Guardado');
  };
  const crear = async (e) => { e.preventDefault(); const id = await hacer(() => rpc('cp_suc_nueva', { p_ubicacion: ub, p_nombre: nueva.trim() }), 'Barra creada. Da acceso a su gente en Usuarios.'); if (id) { setNueva(''); await onNueva(id); } };
  const cliente = (db.clientes || []).find((c) => c.id === u.cliente_id);
  return html`<form class="tarjeta conf-barra" onSubmit=${guardar}>
      <${Campo} t="Nombre de la barra"><input value=${n} maxlength="80" onInput=${(e) => setN(e.target.value)} /><//>
      <div class="rejilla2"><${Campo} t="Tamaño del shot (ml)" ayuda=${shot > 0 ? `Una botella de 750 ml rinde ${shotsPorBotella(750, shot)} shots. Vale para las botellas que des de alta desde ahora.` : null}><${NumInput} value=${shot} onInput=${setShot} /><//>
        <${Campo} t="Tolerancia de peso %" ayuda=${tol >= 0 ? `Diferencia que se acepta antes de marcar merma: unos ${fmt.num(712 * tol, 0)} g en una botella de 750 ml.` : null}><${NumInput} pct value=${tol} onInput=${setTol} /><//></div>
      <div class="barra-accion"><button class="btn" disabled=${ocupado}>Guardar</button></div></form>
    <div class="tarjeta"><h3>Otra barra<${Info}>Cada barra tiene sus propias botellas, pesajes y usuarios. Los items y recetas de Wansoft son los mismos en todas las de ${cliente ? cliente.nombre : 'tu negocio'}.<//></h3>
      <form class="cli-nombre" onSubmit=${crear}><${Campo} t="Nombre"><input required maxlength="80" value=${nueva} onInput=${(e) => setNueva(e.target.value)} /><//><button class="btn sec" disabled=${ocupado}>Crear barra</button></form></div>`;
}

/** Control de precios elige la barra aquí mismo; con varios clientes van agrupadas. */
function Elegir({ db, ub, onCambio }) {
  const op = (u) => html`<option key=${u.id} value=${u.id} selected=${u.id === ub}>${u.nombre}</option>`, gs = porCliente(db.clientes, db.ubicaciones.filter((u) => u.activa !== false));
  return html`<div class="items-filtros"><${Campo} t="Barra"><select value=${ub} onChange=${(e) => onCambio(Number(e.target.value))}>${gs.length < 2 ? gs.flatMap((g) => g.tiendas.map(op)) : gs.map((g) => html`<optgroup key=${g.id} label=${g.nombre || 'Sin cliente'}>${g.tiendas.map(op)}</optgroup>`)}</select><//></div>`;
}

/** `usuarios`: la pantalla de usuarios, si va aquí. `onNueva(id)`: después de crear una barra. */
export function ConfigBarra({ db, ub, recargar, onNueva, usuarios, sub, ir }) {
  const ops = [{ v: 'barra', t: 'Barra' }, ...(usuarios ? [{ v: 'usuarios', t: 'Usuarios' }] : []), { v: 'bitacora', t: 'Bitácora' }], v = ops.some((o) => o.v === sub) ? sub : 'barra';
  const u = db.ubicaciones.find((x) => x.id === ub);
  return html`<${Filtro} valor=${v} onCambio=${(x) => ir('config/' + x)} opciones=${ops} />
    ${v === 'usuarios' ? usuarios : v === 'bitacora' ? html`<${Bitacora} key=${ub} ub=${ub} />` : html`<${Barra} key=${[ub, u.nombre, u.shot_ml, u.peso_tolerancia].join()} ...${{ db, ub, recargar, onNueva }} />`}`;
}

/** Para Control de precios: todas las barras. */
export function ConfigBarras({ db, recargar, sub, ir }) {
  const [ub, setUb] = useUbicacion(db, 'config'), lista = ((db.ubicaciones || [])[0] || {}).shot_ml !== undefined;
  const cab = html`<${Cab} titulo="Configuración" ayuda="De cada barra. Lo de precios está en Configuración de precios." />`;
  if (!lista) return html`<div>${cab}<div class="aviso ambar">Falta preparar la base para esta pantalla. Hay que ejecutar en Supabase <span class="mono">migraciones/2026-12-31_configuracion_de_barra.sql</span> y recargar. Mientras tanto, el shot y la tolerancia siguen en <a href="#/config-precios">Configuración de precios</a>.</div></div>`;
  const traer = () => recargar(['traspasos']);
  return html`<div>${cab}${hayVariasUbicaciones(db.ubicaciones) ? html`<${Elegir} db=${db} ub=${ub} onCambio=${setUb} />` : null}
    <${ConfigBarra} ...${{ db, ub, sub, ir }} recargar=${traer} onNueva=${async (id) => { await traer(); setUb(id); }} /></div>`;
}
