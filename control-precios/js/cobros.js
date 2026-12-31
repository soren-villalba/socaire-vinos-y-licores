// Aviso de pago del sistema. Un SUDO pone monto y fecha de corte en Clientes (Barra o Cocina) y los administradores de ese cliente lo ven al
// entrar a Barra o a Cocina. Solo avisa: no bloquea nada. La base decide a quién le toca (migraciones/2026-12-31_aviso_de_pago.sql).
import { html, useState, useEffect, Modal, Campo, NumInput, fmt, toast } from './ui.js';

const larga = (iso) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
const dias = (n) => (n === 1 ? '1 día' : `${n} días`);
/** Negativo = la fecha de corte ya pasó. */
const plazo = (d) => (d < 0 ? `Venció hace ${dias(-d)}` : d === 0 ? 'Vence hoy' : `Vence en ${dias(d)}`);

/** Al iniciar sesión, o al volver a abrir la página. Al cerrarlo no se repite en esa pestaña el mismo día, ni al pasar de Barra a Cocina. */
export function AvisoPago({ usuario, leer }) {
  const [xs, setXs] = useState([]);
  const marca = JSON.stringify([usuario.id, usuario.last_sign_in_at, new Date().toDateString(), xs]);
  // Si falla (sin internet, o la base sin la actualización) no se avisa nada: no debe estorbar el trabajo.
  useEffect(() => { let vivo = true; leer().then((r) => vivo && setXs(r || []), () => {}); return () => { vivo = false; }; }, [usuario.id]);
  let visto = false; try { visto = sessionStorage.getItem('cp_aviso_pago') === marca; } catch { /* sin preferencia */ }
  if (!xs.length || visto) return null;
  const cerrar = () => { try { sessionStorage.setItem('cp_aviso_pago', marca); } catch { /* sin preferencia */ } setXs([]); };
  const vencido = xs.some((x) => x.dias < 0);
  return html`<${Modal} titulo=${vencido ? 'Pago vencido' : 'Pago pendiente'} onCerrar=${cerrar} ancho="440px">
    ${xs.map((x) => html`<div class="cobro" key=${x.cliente}><span class="tenue">${x.cliente}</span><b class="cobro-monto">${fmt.money(Number(x.monto))}</b>
      <span>Fecha de corte: <b>${larga(x.fecha_corte)}</b></span><span class=${'badge ' + (x.dias < 0 ? 'rojo' : 'ambar')}>${plazo(x.dias)}</span></div>`)}
    <p>El pago del sistema está pendiente. Si ya lo hiciste, avísanos para quitar este recordatorio.</p>
    <div class="barra-accion"><button class="btn" data-foco onClick=${cerrar}>Entendido</button></div><//>`;
}

/** En la lista de clientes. */
export const EstadoCobro = ({ c }) => (c && c.activo ? html`<span>${fmt.money(Number(c.monto))} · ${fmt.fecha(c.fecha_corte)} <span class=${'badge ' + (c.dias < 0 ? 'rojo' : 'ambar')}>${plazo(c.dias)}</span></span>` : html`<span class="tenue">Sin aviso</span>`);

/** En la ficha del cliente, solo para SUDO. `c`: su aviso, si alguna vez tuvo. */
export function FormaCobro({ c, ocupado, onPoner, onQuitar }) {
  const activo = !!c && c.activo;
  // Al volver a avisar se propone el último monto; la fecha se elige siempre, para no repetir una pasada.
  const [monto, setMonto] = useState(c ? Number(c.monto) : null), [fecha, setFecha] = useState(activo ? c.fecha_corte : '');
  const enviar = (e) => { e.preventDefault(); if (!(monto > 0)) return toast('Escribe el monto a pagar.', 'error'); onPoner(monto, fecha); };
  return html`<form class="cli-cobro" onSubmit=${enviar}><h3>Aviso de pago</h3>
    <p class="tenue">${activo ? html`Sus administradores lo ven al entrar. <span class=${'badge ' + (c.dias < 0 ? 'rojo' : 'ambar')}>${plazo(c.dias)}</span>` : 'Al activarlo, sus administradores verán el monto y la fecha cada vez que entren, hasta que lo quites. No bloquea el sistema.'}</p>
    <div class="cli-nombre"><${Campo} t="Monto a pagar"><${NumInput} value=${monto} onInput=${setMonto} placeholder="$0.00" /><//><${Campo} t="Fecha de corte"><input type="date" value=${fecha} required onInput=${(e) => setFecha(e.target.value)} /><//></div>
    <div class="barra-accion"><button class="btn sec" disabled=${ocupado}>${activo ? 'Guardar cambios' : 'Activar aviso'}</button>${activo ? html`<button type="button" class="btn sec" disabled=${ocupado} onClick=${onQuitar}>Ya pagó, quitar aviso</button>` : null}</div></form>`;
}
