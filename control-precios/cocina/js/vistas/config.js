// Administrador: cocina, usuarios, importación del Excel y bitácora.
import { html, useState, useEffect, Cab, Tabla, Campo, Info, Filtro, intentar, toast, confirmar } from '../../../js/ui.js';
import { Usuarios } from '../../../js/usuarios.js';
import { nombreSemana } from '../calc.js';
import { leerExcelCocina } from '../importar.js';
import { leerHojas } from './semana.js';

function Importar({ db, api, recargar, ir }) {
  const [r, setR] = useState(null), [ocupado, setOcupado] = useState(false), puede = api.demo || !db.semanas.length;
  const leer = async (a) => { setOcupado(true); await intentar(async () => setR(leerExcelCocina(await leerHojas(a)))); setOcupado(false); };
  const ok = async () => { setOcupado(true); const { avisos, meses, ...p } = r; const bien = await intentar(async () => { await api.importar(db.cocina.id, p); await recargar(); return true; }, 'Excel importado'); setOcupado(false); if (bien) { setR(null); ir('reporte'); } };
  return html`<div class="tarjeta"><h3>Importar el Excel de cocina<${Info}>Trae insumos, recetas y todas las semanas ya capturadas del formato semanal de cocina. El archivo se lee en este equipo.<//></h3>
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

/** Nombre y forma de contar. Igual que en Barra, nada cambia hasta Guardar. */
function Cocina({ db, api, recargarCocinas }) {
  const c = db.cocina, [n, setN] = useState(c.nombre), [cocido, setCocido] = useState(c.cocido_existe), [ocupado, setOcupado] = useState(false);
  const guardar = async (e) => {
    e.preventDefault();
    if (!n.trim()) return toast('Escribe el nombre.', 'error');
    setOcupado(true); await intentar(async () => { await api.guardarCocina(c.id, { nombre: n.trim(), cocido_existe: cocido }); await recargarCocinas(); }, 'Guardado'); setOcupado(false);
  };
  return html`<form class="tarjeta conf-barra" onSubmit=${guardar}><${Campo} t="Nombre de la cocina"><input value=${n} maxlength="80" onInput=${(e) => setN(e.target.value)} /><//>
      <label class="check"><input type="checkbox" checked=${cocido} onChange=${(e) => setCocido(e.target.checked)} /> Lo cocido y crudo ya preparado cuenta como existencia y pasa a la semana siguiente<${Info}>Si no está marcado, se resta de lo que debería quedar y no pasa a la siguiente semana, como en el Excel. Las semanas cerradas no cambian.<//></label>
      <div class="barra-accion"><button class="btn" disabled=${ocupado}>Guardar</button></div></form>
    ${api.demo ? html`<div class="tarjeta"><h3>Práctica<${Info}>Vuelve a los datos inventados del principio.<//></h3><button class="btn sec" onClick=${async () => { api.reiniciar(); await recargarCocinas(); toast('Listo'); }}>Reiniciar la práctica</button></div>` : null}`;
}

export function Config({ db, api, recargar, recargarCocinas, ir, sub }) {
  const ops = [{ v: 'cocina', t: 'Cocina' }, { v: 'usuarios', t: 'Usuarios' }, { v: 'importar', t: 'Importar Excel' }, { v: 'bitacora', t: 'Bitácora' }], v = ops.some((o) => o.v === sub) ? sub : 'cocina';
  return html`<${Cab} titulo="Configuración" /><${Filtro} valor=${v} onCambio=${(x) => ir('config/' + x)} opciones=${ops} />
    ${v === 'usuarios' ? html`<${Usuarios} api=${api.usuarios} titulo=${false} />` : v === 'importar' ? html`<${Importar} ...${{ db, api, recargar, ir }} />` : v === 'bitacora' ? html`<${Bitacora} ...${{ db, api }} />`
      : html`<${Cocina} key=${[db.cocina.nombre, db.cocina.cocido_existe].join()} ...${{ db, api, recargarCocinas }} />`}`;
}
