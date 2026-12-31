// Ventana "Pegar una lista": pegas texto (WhatsApp, correo, Excel…), la app lo interpreta y lo revisas antes de usarlo.
// Se usa desde Ventas, Cotizaciones, Compras, Conteo físico, Surtir y Traspasos: cada una recibe [{ sku, cantidad, precio }].
// modo="precios" (Captura del día): lista de precios del proveedor; pide precio, la cantidad no se muestra y no se suman repetidos.
import { html, useState, fmt, Campo, NumInput, SelProducto, Modal, toast } from '../ui.js';
import { interpretarLista } from '../pegado.js';

const COLOR = { seguro: 'verde', probable: 'azul', dudoso: 'ambar', sin: 'rojo' };
const ETIQ = { seguro: 'Seguro', probable: 'Probable', dudoso: 'Revisa', sin: 'Sin producto' };
const EJEMPLO = '2 Glenfiddich 12\n6 Don Julio Blanco $950\nAperol x3\nHendricks - 4';
const EJEMPLO_PRECIOS = 'Glenfiddich 12 años  $950.00\nDon Julio Blanco - 780\nAperol 389.50\nHendricks: 1,120';

/** Botón + ventana. onListo recibe los renglones confirmados. */
export function PegarLista({ db, titulo = 'Pegar una lista', ayuda, conPrecio = false, modo, boton = 'Agregar a la lista', onCerrar, onListo }) {
  const soloPrecios = modo === 'precios';
  if (soloPrecios) conPrecio = true;
  const [texto, setTexto] = useState('');
  const [filas, setFilas] = useState(null); // null = aún no interpretado
  const [ignoradas, setIgnoradas] = useState([]);
  const interpretar = () => {
    const r = interpretarLista(texto, db.productos, soloPrecios ? { modo: 'precios' } : {});
    if (!r.renglones.length) return toast('No encontré productos en ese texto. Pega una lista con un producto por renglón.', 'error');
    setFilas(r.renglones.map((x, i) => ({ ...x, id: i })));
    setIgnoradas(r.ignoradas);
  };
  const cambia = (id, c) => setFilas(filas.map((f) => (f.id === id ? { ...f, ...c } : f)));
  const conPrecioValido = (f) => f.precio !== null && f.precio !== undefined && f.precio > 0;
  const buenas = (filas || []).filter((f) => f.sku && (soloPrecios ? conPrecioValido(f) : f.cantidad > 0));
  const faltan = (filas || []).filter((f) => !f.sku).length;
  const sinPrecio = soloPrecios ? (filas || []).filter((f) => f.sku && !conPrecioValido(f)).length : 0;
  const revisar = (filas || []).filter((f) => f.sku && (f.confianza === 'dudoso' || f.confianza === 'probable')).length;
  const aplicar = () => {
    if (!buenas.length) return toast(soloPrecios ? 'Ningún renglón tiene producto y precio.' : 'Ningún renglón tiene producto elegido.', 'error');
    // lista de precios: cada renglón tal cual (si un producto se repite, la revisión de la captura lo marca como duplicado)
    if (soloPrecios) return onListo(buenas.map((f) => ({ sku: f.sku, cantidad: f.cantidad, precio: f.precio })));
    // un mismo producto elegido en dos renglones se suma
    const m = new Map();
    for (const f of buenas) {
      const x = m.get(f.sku) || { sku: f.sku, cantidad: 0, precio: null };
      x.cantidad += f.cantidad;
      if (conPrecio && f.precio !== null && f.precio !== undefined) x.precio = f.precio;
      m.set(f.sku, x);
    }
    onListo([...m.values()]);
  };
  return html`<${Modal} titulo=${titulo} onCerrar=${onCerrar} ancho="820px">
    ${filas === null ? html`
      <p class="nota">${ayuda || (soloPrecios ? 'Copia la lista de precios del proveedor (WhatsApp, correo, Excel, PDF) y pégala aquí. Un producto por renglón, con su precio. La app la interpreta y tú la revisas; nada se guarda todavía.' : null) || 'Copia la lista donde la tengas (WhatsApp, correo, Excel, PDF) y pégala aquí. Un producto por renglón, con su cantidad. La app la interpreta y tú la revisas antes de usarla; nada se guarda todavía.'}</p>
      <textarea class="pegar-texto" rows="10" data-foco value=${texto} onInput=${(e) => setTexto(e.target.value)} placeholder=${soloPrecios ? EJEMPLO_PRECIOS : EJEMPLO}></textarea>
      ${soloPrecios ? html`<p class="nota">Ejemplos que entiende: <span class="mono">Glenfiddich 12 $950</span> · <span class="mono">Aperol - 389.50</span> · <span class="mono">Don Julio Blanco: 1,250</span> · columnas copiadas de Excel. Solo toma productos que ya están en el Catálogo; los nuevos se dan de alta con el PDF o en Catálogo.</p>` : html`<p class="nota">Ejemplos que entiende: <span class="mono">3 Glenfiddich 12</span> · <span class="mono">Aperol x6</span> · <span class="mono">Don Julio Blanco - 4</span>${conPrecio ? html` · <span class="mono">2 Hendricks $950</span>` : ''}</p>`}
      <div class="barra-accion"><button class="btn" disabled=${!texto.trim()} onClick=${interpretar}>Interpretar</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>`
    : html`
      <div class="chips pegar-chips">
        <div class="chip verde"><b>${fmt.num(buenas.length)}</b><span>Listos</span></div>
        <div class=${'chip ' + (revisar ? 'ambar' : 'gris')}><b>${fmt.num(revisar)}</b><span>Por revisar</span></div>
        <div class=${'chip ' + (faltan ? 'rojo' : 'gris')}><b>${fmt.num(faltan)}</b><span>Sin producto</span></div>
        ${soloPrecios ? html`<div class=${'chip ' + (sinPrecio ? 'rojo' : 'gris')}><b>${fmt.num(sinPrecio)}</b><span>Sin precio</span></div>` : null}
      </div>
      ${faltan ? html`<div class="aviso ambar">${faltan === 1 ? 'Un renglón no tiene producto' : `${faltan} renglones no tienen producto`}: elígelo en la lista o quítalo con la ×. Los que sigan sin producto no se agregan.</div>` : null}
      ${sinPrecio ? html`<div class="aviso ambar">${sinPrecio === 1 ? 'Un renglón no tiene precio' : `${sinPrecio} renglones no tienen precio`}: escríbelo o quítalo con la ×. Sin precio no se cargan.</div>` : null}
      <div class="pegar-lista">
        ${filas.map((f) => html`<div class=${'pegar-fila ' + (f.sku ? '' : 'sin')} key=${f.id}>
          <div class="pf-orig"><span class="badge ${COLOR[f.confianza]}">${ETIQ[f.confianza]}</span> <small class="mono">${f.texto}</small></div>
          <div class="pf-datos">
            <${SelProducto} productos=${db.productos} value=${f.sku} onChange=${(sku) => cambia(f.id, { sku, confianza: sku ? 'seguro' : 'sin' })} placeholder="Elige el producto…" />
            ${soloPrecios ? null : html`<${Campo} t="Cantidad"><${NumInput} value=${f.cantidad} onInput=${(v) => cambia(f.id, { cantidad: v })} /><//>`}
            ${conPrecio ? html`<${Campo} t="Precio"><${NumInput} value=${f.precio} onInput=${(v) => cambia(f.id, { precio: v })} /><//>` : null}
            <button class="x" title="Quitar este renglón" aria-label="Quitar este renglón" onClick=${() => setFilas(filas.filter((x) => x.id !== f.id))}>×</button>
          </div>
          ${f.avisos.length ? html`<small class="pf-aviso">${f.avisos.join(' ')}</small>` : null}
          ${f.sku && f.confianza !== 'seguro' && f.alternativas.length > 1 ? html`<small class="pf-alt">¿Será otro? ${f.alternativas.filter((s) => s !== f.sku).slice(0, 3).map((s) => {
            const p = db.productos.find((x) => x.sku === s);
            return html`<button class="enlace" key=${s} onClick=${() => cambia(f.id, { sku: s, confianza: 'seguro' })}>${p ? p.producto : s}</button>`; })}</small>` : null}
        </div>`)}
      </div>
      ${ignoradas.length ? html`<p class="nota">${ignoradas.length} renglón(es) sin producto reconocible se dejaron fuera.</p>` : null}
      <div class="barra-accion"><button class="btn" disabled=${!buenas.length} onClick=${aplicar}>${boton} (${fmt.num(buenas.length)})</button>
        <button class="btn sec" onClick=${() => setFilas(null)}>← Editar el texto</button><button class="btn sec" onClick=${onCerrar}>Cancelar</button></div>`}
  <//>`;
}

/** Botón que abre la ventana. Uso: <BotonPegar db=${db} conPrecio onListo=${(rows) => ...} /> */
export function BotonPegar({ db, texto = 'Pegar lista', clase = 'btn sec', ...resto }) {
  const [abierto, setAbierto] = useState(false);
  return html`<button type="button" class=${clase} onClick=${() => setAbierto(true)}>${texto}</button>
    ${abierto ? html`<${PegarLista} db=${db} ...${resto} onCerrar=${() => setAbierto(false)} onListo=${(rows) => { setAbierto(false); resto.onListo(rows); }} />` : null}`;
}
