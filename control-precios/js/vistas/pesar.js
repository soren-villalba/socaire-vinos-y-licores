// Pesar: solo se escribe lo que marca la báscula (pedido de Soren, 2027-01-02). Ni shots vendidos ni folio: eso sale del reporte de
// Wansoft en Pesar con reporte, donde cada peso se compara y se vuelve pesaje. Mientras tanto queda en cp_capturas.
// La usan el operador, el administrador y Control de precios. Al operador no se le muestra nada que revele cuánto debería haber.
import { html, useState, useEffect, useRef, Tabla, Cab, toast, intentar } from '../ui.js';
import { rpc } from '../datos.js';
import { capturasDe, hayVariasUbicaciones, ubicacionPrincipal, ubDeBotella } from '../ubicaciones.js';
import { buscarCodigo, CampoEscaneo, pitido } from './inventario.js';
import { CampoUbicacion, useUbicacion } from './ubicacion-ui.js';

// Cada número se guarda al salir de la celda.
function useCapturas(db, ub, tipo) {
  const [vals, setVals] = useState(() => new Map([...capturasDe(db, tipo)].map(([k, c]) => [k, Number(c.valor)]))), ref = useRef(vals);
  const cola = useRef(Promise.resolve());
  useEffect(() => { const m = new Map([...capturasDe(db, tipo)].map(([k, c]) => [k, Number(c.valor)])); ref.current = m; setVals(m); }, [db.capturas]);
  const poner = (k, v) => { const m = new Map(ref.current); if (v === null) m.delete(k); else m.set(k, v); ref.current = m; setVals(m); };
  const guardar = (k, v) => {
    const antes = ref.current.has(k) ? ref.current.get(k) : null; if (v === antes) return;
    poner(k, v);
    cola.current = cola.current.then(async () => {
      const r = await intentar(async () => { await rpc('cp_suc_capturar', { p_ubicacion: ub, p_tipo: tipo, p_clave: k, p_valor: v }); return true; });
      if (r) { const i = db.capturas.findIndex((c) => c.tipo === tipo && c.clave === k); if (i >= 0) db.capturas.splice(i, 1); if (v !== null) db.capturas.push({ tipo, clave: k, valor: v, actualizado: new Date().toISOString() }); } // para cuando vuelva a esta pantalla
      if (!r && ref.current.get(k) === (v === null ? undefined : v)) poner(k, antes); // no se guardó: vuelve a lo que hay en la base
    });
  };
  return [vals, guardar, ref];
}
function Celda({ valor, onGuardar, etiqueta, id }) {
  const [t, setT] = useState(valor ?? '');
  const visto = useRef(valor);
  useEffect(() => { if (visto.current !== valor) { visto.current = valor; setT(valor ?? ''); } }, [valor]);
  const salir = (e) => {
    const x = e.target.value.replace(/[,\s]/g, ''), n = x === '' ? null : Number(x);
    if (n !== null && !(n >= 0)) { setT(valor ?? ''); return toast('Escribe solo números.', 'error'); }
    onGuardar(n);
  };
  const tecla = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const xs = [...document.querySelectorAll('.cap-celda input')], s = xs[xs.indexOf(e.target) + 1]; if (s) { s.focus(); s.select(); } else e.target.blur(); };
  return html`<span class="cap-celda" id=${id}><input inputmode="decimal" aria-label=${etiqueta} value=${t} onInput=${(e) => setT(e.target.value)} onBlur=${salir} onKeyDown=${tecla} /></span>`;
}
function Pesar({ db, ub, botellas, titulo, ayuda, sub, children, vacio }) {
  const [vals, guardar] = useCapturas(db, ub, 'peso');
  const irA = (id) => { const el = document.querySelector(`#cap-${id} input`); if (el) { el.focus(); el.select(); } };
  useEffect(() => { if (sub) setTimeout(() => irA(sub), 50); }, [sub]); // desde la ficha de una botella
  const leer = (codigo) => {
    const x = buscarCodigo(db, codigo);
    // Control de precios ve todo el catálogo: también cuentan los códigos que aún no están en la guía.
    const suyos = new Set((db.guia_productos || []).filter((g) => g.codigo && g.codigo === codigo.trim()).map((g) => g.sku));
    const b = botellas.filter((y) => (x && x.unidad ? y.unidad_id === x.unidad.id : (x && y.sku === x.p.sku) || suyos.has(y.sku)));
    if (!b.length) { pitido(false); return toast('No hay una botella en barra con ese código.', 'error'); }
    pitido(true); const d = b.find((y) => !vals.has(String(y.id))) || b[0];
    if (b.length > 1) toast(`Hay ${b.length} botellas iguales: revisa que sea la #${d.id}.`);
    setTimeout(() => irA(d.id), 50);
  };
  const listas = botellas.filter((b) => vals.has(String(b.id))).length;
  return html`<div><${Cab} titulo=${titulo} sub=${`${listas} de ${botellas.length} botellas pesadas.`} ayuda=${`Se guarda solo. Pon cada botella abierta en la báscula, como está, y escribe lo que marca en gramos. Si te equivocas, corrige el número. ${ayuda}`} />
    ${children}
    ${botellas.length ? html`<${CampoEscaneo} onCodigo=${leer} placeholder="Escanea la botella para ir a su peso" />` : null}
    <${Tabla} filas=${botellas} clave=${(b) => b.id} vacio=${vacio} cols=${[{ k: 'producto', t: 'Botella', principal: true, v: (b) => `${b.producto || b.sku} · #${b.id}` },
      { k: 'peso', t: 'Peso en báscula (g)', sort: false, f: (_v, b) => html`<${Celda} id=${'cap-' + b.id} etiqueta=${`Peso de ${b.producto || b.sku} #${b.id}`} valor=${vals.get(String(b.id)) ?? null} onGuardar=${(n) => guardar(String(b.id), n)} />` }]} />
    </div>`;
}

export const PesarOp = ({ db, ub }) => html`<${Pesar} db=${db} ub=${ub} botellas=${db.botellas_peso} titulo="Pesar" ayuda="Un administrador revisa los pesos después." vacio="Todavía no hay botellas en barra. Un administrador las da de alta." />`;

/** Administrador y Control de precios: lo mismo, con su barra y el paso siguiente. */
export const PesoPesar = (props) => html`<${PesoPesar_} key=${props.sub || ''} ...${props} />`;
function PesoPesar_({ db, sub, ir }) {
  const pedida = (db.botellas_peso || []).find((b) => String(b.id) === sub), principal = (ubicacionPrincipal(db.ubicaciones) || {}).id;
  const [elegida, setUb] = useUbicacion(db, 'peso'), [fija, setFija] = useState(pedida ? ubDeBotella(pedida, principal) : null), ub = fija ?? elegida;
  const botellas = (db.botellas_peso || []).filter((b) => b.estado === 'En barra' && (!hayVariasUbicaciones(db.ubicaciones) || ubDeBotella(b, principal) === ub))
    .sort((a, b) => String(a.producto || a.sku).localeCompare(String(b.producto || b.sku), 'es') || a.id - b.id);
  return html`<${Pesar} key=${ub} db=${db} ub=${ub} sub=${sub} botellas=${botellas} titulo="Pesar botella" ayuda="La merma sale al comparar estos pesos en Pesar con reporte." vacio="No hay botellas en esta barra. Da de alta una en la pestaña Alta de botella.">
    <${CampoUbicacion} db=${db} value=${ub} onChange=${(id) => { setFija(null); setUb(id); }} t="Barra / ubicación" />
    ${botellas.length ? html`<p><button class="btn sec" onClick=${() => ir('peso-corte')}>Comparar con el reporte</button></p>` : null}<//>`;
}
