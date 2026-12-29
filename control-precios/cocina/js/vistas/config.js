// Administrador: cocina, usuarios, importación del Excel y bitácora.
import { html, useState, useEffect, Cab, Tabla, Campo, Filtro, intentar, toast, confirmar } from '../../../js/ui.js';
import { nombreSemana } from '../calc.js';
import { leerExcelCocina } from '../importar.js';
import { leerHojas } from './semana.js';

function Usuarios({ db, api, recargar }) {
  const vacio = { correo: '', nombre: '', rol: 'operador' }, [a, setA] = useState(vacio);
  const guardar = (e) => { e.preventDefault(); intentar(async () => { await api.guardarAcceso(db.cocina.id, { correo: a.correo.trim().toLowerCase(), nombre: a.nombre.trim() || null, rol: a.rol }); setA(vacio); await recargar(); }, 'Acceso guardado'); };
  const quitar = async (x) => { if (await confirmar(`${x.correo} ya no podrá entrar a esta cocina.`, { titulo: 'Quitar acceso', ok: 'Quitar', peligro: true })) intentar(async () => { await api.borrarAcceso(db.cocina.id, x.correo); await recargar(); }, 'Acceso quitado'); };
  return html`<div class="tarjeta"><h3>Usuarios</h3><p class="nota"><b>Operador:</b> anota entradas, merma y el conteo final. No ve ventas, recetas, precios ni cuánto debería quedar. <b>Administrador:</b> ve y configura todo.</p>
    <form class="form-mov" onSubmit=${guardar}><${Campo} t="Correo"><input type="email" required value=${a.correo} onInput=${(e) => setA({ ...a, correo: e.target.value })} /><//><${Campo} t="Nombre"><input value=${a.nombre} onInput=${(e) => setA({ ...a, nombre: e.target.value })} /><//>
      <${Campo} t="Tipo"><select value=${a.rol} onChange=${(e) => setA({ ...a, rol: e.target.value })}><option value="operador">Operador</option><option value="admin">Administrador</option></select><//><button class="btn">Dar acceso</button></form>
    <p class="nota">Su cuenta y contraseña se crean en Supabase, en Authentication → Users → Add user, con el mismo correo.</p>
    <${Tabla} filas=${db.accesos} clave=${(x) => x.correo} cols=${[{ k: 'correo', t: 'Correo', principal: true }, { k: 'nombre', t: 'Nombre' }, { k: 'rol', t: 'Tipo', f: (v) => (v === 'admin' ? 'Administrador' : 'Operador') },
      { k: 'x', t: '', sort: false, cls: 'der', f: (_v, x) => html`<button class="x-mini" title="Quitar acceso" aria-label=${`Quitar acceso a ${x.correo}`} onClick=${() => quitar(x)}>×</button>` }]} /></div>`;
}

function Importar({ db, api, recargar, ir }) {
  const [r, setR] = useState(null), [ocupado, setOcupado] = useState(false), puede = api.demo || !db.semanas.length;
  const leer = async (a) => { setOcupado(true); await intentar(async () => setR(leerExcelCocina(await leerHojas(a)))); setOcupado(false); };
  const ok = async () => { setOcupado(true); const { avisos, meses, ...p } = r; const bien = await intentar(async () => { await api.importar(db.cocina.id, p); await recargar(); return true; }, 'Excel importado'); setOcupado(false); if (bien) { setR(null); ir('reporte'); } };
  return html`<div class="tarjeta"><h3>Importar el Excel de cocina</h3><p class="nota">Trae insumos, recetas y todas las semanas ya capturadas del formato semanal de cocina. El archivo se lee en este equipo.</p>
    ${!puede ? html`<div class="aviso gris">Esta cocina ya tiene semanas. El Excel solo se importa en una cocina nueva.</div>` : r ? html`<div>
      <p><b>${r.insumos.length} insumos, ${r.platillos.length} platillos y ${r.semanas.length} semanas cerradas.</b> ${r.semanas.length ? `Del ${nombreSemana(r.semanas[0].lunes)} al ${nombreSemana(r.semanas.at(-1).lunes)}.` : ''}</p>
      ${r.avisos.length ? html`<div class="aviso ambar"><b>Encontré esto en el Excel:</b><ul>${r.avisos.slice(0, 15).map((x) => html`<li>${x}</li>`)}</ul></div>` : null}
      ${api.demo ? html`<p class="nota">En la práctica, esto reemplaza los datos inventados. Se queda solo en este navegador.</p>` : null}
      <div class="barra-accion"><button class="btn" disabled=${ocupado} onClick=${ok}>Importar</button><button class="btn sec" onClick=${() => setR(null)}>Cancelar</button></div></div>`
    : html`<label class=${'subir chico' + (ocupado ? ' ocupado' : '')}>${ocupado ? 'Leyendo…' : 'Elegir el archivo'}<input type="file" accept=".xlsx,.xlsm" onChange=${(e) => { const a = e.target.files[0]; e.target.value = ''; if (a) leer(a); }} /></label>`}</div>`;
}

const legible = (db, b) => {
  const d = b.detalle || {}, x = d.despues || d.antes || d, ins = db.insumos.find((i) => i.id === (x.insumo_id ?? d.insumo_id))?.nombre, pl = db.platillos.find((p) => p.id === d.platillo_id)?.nombre;
  if (/conteo/.test(b.accion) && d.antes) return `${ins}: ${['inicial', 'final', 'cocido', 'crudos'].filter((k) => d.antes[k] !== d.despues[k]).map((k) => `${k} ${d.antes[k] ?? 'vacío'} → ${d.despues[k] ?? 'vacío'}`).join(', ')}`;
  if (b.accion === 'precio') return `${ins || ''}: ${d.antes ? d.antes.costo + ' → ' : ''}${x.costo} desde ${x.desde}`;
  if (b.accion === 'receta') return `${pl || ''} desde ${d.desde}`;
  return d.motivo || (ins ? `${ins}, ${x.cantidad}${x.nota ? `, ${x.nota}` : ''}` : d.platillos ? `${d.platillos} platillos` : '');
};
function Bitacora({ db, api }) {
  const [b, setB] = useState(null), sem = new Map(db.semanas.map((s) => [s.id, s]));
  useEffect(() => { intentar(async () => setB(await api.bitacora(db.cocina.id))); }, [db]);
  return html`<${Tabla} filas=${b || []} clave=${(x) => x.id} vacio=${b ? 'Sin movimientos.' : 'Cargando…'} cols=${[{ k: 'fecha', t: 'Cuándo', f: (v) => new Date(v).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) }, { k: 'accion', t: 'Qué', principal: true, f: (v) => v[0].toUpperCase() + v.slice(1) },
    { k: 'semana_id', t: 'Semana', f: (v) => (sem.get(v) ? nombreSemana(sem.get(v).lunes) : '') }, { k: 'detalle', t: 'Detalle', sort: false, cls: 'rec-lleva', f: (_v, x) => legible(db, x) }, { k: 'correo', t: 'Quién' }]} />`;
}

export function Config({ db, api, recargar, recargarCocinas, ir }) {
  const [v, setV] = useState('cocina'), [n, setN] = useState(db.cocina.nombre), [nueva, setNueva] = useState('');
  return html`<${Cab} titulo="Configuración" /><${Filtro} valor=${v} onCambio=${setV} opciones=${[{ v: 'cocina', t: 'Cocina' }, { v: 'usuarios', t: 'Usuarios' }, { v: 'importar', t: 'Importar Excel' }, { v: 'bitacora', t: 'Bitácora' }]} />
    ${v === 'usuarios' ? html`<${Usuarios} ...${{ db, api, recargar }} />` : v === 'importar' ? html`<${Importar} ...${{ db, api, recargar, ir }} />` : v === 'bitacora' ? html`<${Bitacora} ...${{ db, api }} />` : html`<div class="tarjeta">
      <form class="fila-corr" onSubmit=${(e) => { e.preventDefault(); if (!n.trim()) return toast('Escribe el nombre.', 'error'); intentar(async () => { await api.guardarCocina(db.cocina.id, { nombre: n.trim() }); await recargarCocinas(); }, 'Guardado'); }}><${Campo} t="Nombre de la cocina"><input value=${n} onInput=${(e) => setN(e.target.value)} /><//><button class="btn">Guardar</button></form>
      <label class="check"><input type="checkbox" checked=${db.cocina.cocido_existe} onChange=${(e) => { const x = e.target.checked; intentar(async () => { await api.guardarCocina(db.cocina.id, { cocido_existe: x }); await recargarCocinas(); }, 'Guardado'); }} /> Lo cocido y crudo ya preparado cuenta como existencia y pasa a la semana siguiente</label>
      <p class="nota">Si no está marcado, se resta de lo que debería quedar y no pasa a la siguiente semana, como en el Excel. Las semanas cerradas no cambian.</p></div>
      ${api.demo ? html`<div class="tarjeta"><h3>Práctica</h3><p class="nota">Vuelve a los datos inventados del principio.</p><button class="btn sec" onClick=${async () => { api.reiniciar(); await recargarCocinas(); toast('Listo'); }}>Reiniciar la práctica</button></div>`
        : html`<div class="tarjeta"><h3>Otra cocina</h3><p class="nota">Cada cocina o sucursal tiene sus propios insumos, recetas, semanas y usuarios.</p><form class="fila-corr" onSubmit=${(e) => { e.preventDefault(); intentar(async () => { await api.nuevaCocina(nueva); setNueva(''); await recargarCocinas(); }, 'Cocina creada. Cámbiala en el menú.'); }}><${Campo} t="Nombre"><input required value=${nueva} onInput=${(e) => setNueva(e.target.value)} /><//><button class="btn sec">Crear cocina</button></form></div>`}`}`;
}
