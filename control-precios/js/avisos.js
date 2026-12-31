// Aviso a los SUDO: alguien creó una barra o una cocina (el sistema se cobra por cada una). Sale en Barra y en Cocina.
// Lo anota y lo reparte la base (migraciones/2026-12-31_configuracion_de_barra.sql); a quien no es SUDO le llega una lista vacía.
import { html, useState, useEffect, Modal, intentar } from './ui.js';

const cuando = (v) => new Date(v).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });

/** `leer()` regresa las altas sin ver; `vistas(id)` las marca hasta esa. `clientes`: dirección de la pantalla Clientes. */
export function AvisoAltas({ usuario, leer, vistas, clientes }) {
  const [xs, setXs] = useState([]);
  // Al entrar y al volver a la página. Si falla (sin internet, o la base sin la actualización) no estorba.
  useEffect(() => {
    let vivo = true;
    const ver = () => { if (document.visibilityState === 'visible' && !document.querySelector('.modal')) leer().then((r) => vivo && setXs(r || []), () => {}); };
    ver(); document.addEventListener('visibilitychange', ver);
    return () => { vivo = false; document.removeEventListener('visibilitychange', ver); };
  }, [usuario]);
  if (!xs.length) return null;
  const enterado = () => intentar(async () => { await vistas(xs[0].id); setXs([]); });
  const uno = xs.length === 1;
  // Cerrar con la X solo lo quita por ahora: vuelve a salir hasta que se marque como visto.
  return html`<${Modal} titulo=${uno ? `Se creó una ${xs[0].sistema.toLowerCase()} nueva` : `Se crearon ${xs.length} barras o cocinas`} onCerrar=${() => setXs([])} ancho="480px">
    <p>${uno ? 'Revisa si cambia lo que paga este cliente.' : 'Revisa si cambia lo que paga cada cliente.'}</p>
    <div class="altas">${xs.map((x) => html`<div class="alta" key=${x.id}><b>${x.tienda}</b><span class="badge gris">${x.sistema}</span>
      <span class="tenue">Cliente: ${x.cliente || 'sin cliente'}. La creó ${x.nombre || x.correo || 'alguien desde Supabase'}, ${cuando(x.creado)}</span></div>`)}</div>
    <div class="barra-accion"><button class="btn" data-foco onClick=${enterado}>Entendido</button><a class="btn sec" href=${clientes} onClick=${() => setXs([])}>Ver clientes</a></div><//>`;
}
