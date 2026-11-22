// Piezas de interfaz para elegir y mostrar la ubicación (sucursal / almacén). Con una sola ubicación no se dibuja nada.
import { html, useState, Campo } from '../ui.js';
import { hayVariasUbicaciones, ubicacionPrincipal } from '../ubicaciones.js';

export const nombreUbicacion = (db, id) => {
  const u = (db.ubicaciones || []).find((x) => x.id === id) || ubicacionPrincipal(db.ubicaciones);
  return u ? u.nombre : '';
};
/** Con una sola ubicación se guarda null (= principal); con varias, la elegida. */
export const ubParaGuardar = (db, id) => (hayVariasUbicaciones(db.ubicaciones) && id ? id : null);

/** Ubicación elegida en una pantalla; se recuerda en este equipo por pantalla (clave). */
export function useUbicacion(db, clave) {
  const inicial = () => {
    try {
      const v = Number(localStorage.getItem('cp_ub_' + clave));
      if (v && (db.ubicaciones || []).some((u) => u.id === v && u.activa !== false)) return v;
    } catch {}
    const p = ubicacionPrincipal(db.ubicaciones);
    return p ? p.id : null;
  };
  const [ub, setUb] = useState(inicial);
  const cambiar = (id) => { setUb(id); try { localStorage.setItem('cp_ub_' + clave, String(id)); } catch {} };
  // si la elegida ya no existe o se desactivó, vuelve a la principal
  const valida = (db.ubicaciones || []).some((u) => u.id === ub && u.activa !== false) ? ub : (ubicacionPrincipal(db.ubicaciones) || {}).id ?? null;
  return [valida, cambiar];
}

/** Selector de ubicación. No se dibuja si solo hay una. */
export function CampoUbicacion({ db, value, onChange, t = 'Ubicación', ayuda }) {
  if (!hayVariasUbicaciones(db.ubicaciones)) return null;
  const lista = (db.ubicaciones || []).filter((u) => u.activa !== false || u.id === value);
  return html`<${Campo} t=${t} ayuda=${ayuda}><select class="sel-ub" value=${value} onChange=${(e) => onChange(Number(e.target.value))}>
    ${lista.map((u) => html`<option value=${u.id} selected=${u.id === value}>${u.nombre}${u.principal ? ' (principal)' : ''}</option>`)}</select><//>`;
}
