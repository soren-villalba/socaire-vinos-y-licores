// Pesar varias botellas de corrido con el reporte de ventas de Wansoft. La lógica está en js/wansoft.js.
// Nada se guarda hasta "Guardar pesajes"; la base vuelve a calcular cada pesaje con las mismas fórmulas.
import { html, useState, useMemo, fmt, Chips, Cab, Campo, NumInput, Badge, intentar, toast } from '../ui.js';
import { insertar } from '../datos.js';
import { hoyISO } from '../calc.js';
import { TOLERANCIA } from '../peso.js';
import { unirItems, faltaEn, consumosDe, armarGrupos } from '../wansoft.js';
import { buscarCodigo } from './inventario.js';
import { CampoUbicacion, useUbicacion } from './ubicacion-ui.js';
import { hayVariasUbicaciones, ubicacionPrincipal, ubDeBotella, capturasDe, clienteDeUbicacion, deCliente, cfgDeBarra, dbDeCliente } from '../ubicaciones.js';
import { n1, shotCfg, periodo, useReporte, useSugeridor, SubirReporte, EditorItem, SinWansoft } from './wansoft.js';

const diaSiguiente = (iso) => new Date(Date.parse(iso) + 864e5).toISOString().slice(0, 10);
const folioDe = (r) => (r && r.desde ? `${r.desde} a ${r.hasta}` : '');
const ESTADO = {
  'sin-pesar': ['gris', 'Sin pesar'], incompleto: ['ambar', 'Falta pesar otra botella'],
  error: ['rojo', 'No cuadra el dato'], listo: ['verde', 'Listo'],
};

function PesoCorte_({ db, recargar, ir }) {
  const [ub, setUb] = useUbicacion(db, 'peso'), cfg = cfgDeBarra(db, ub);
  const cliente = clienteDeUbicacion(db, ub);
  const [reporte, setReporte] = useReporte(cliente);
  const [editar, setEditar] = useState(null);
  const [escritos, setPesos] = useState({});
  const capturas = useMemo(() => capturasDe(db, 'peso'), [db.capturas]); // lo que ya pesó el operador
  const pesos = useMemo(() => ({ ...Object.fromEntries([...capturas].map(([id, c]) => [id, Number(c.valor)])), ...escritos }), [capturas, escritos]);
  const captura = (f) => { const c = capturas.get(String(f.botella.id)); return c && Number(c.valor) === f.peso ? c : null; };
  const [guardadas, setGuardadas] = useState([]); // botellas ya guardadas con este reporte: no se vuelven a contar
  const folio = folioDe(reporte); // el periodo del reporte: no se escribe a mano
  const [fecha, setFecha] = useState(hoyISO());
  const [guardando, setGuardando] = useState(false);

  const tolerancia = Number.isFinite(cfg.peso_tolerancia) ? cfg.peso_tolerancia : TOLERANCIA;
  const botellas = useMemo(() => {
    const principal = (ubicacionPrincipal(db.ubicaciones) || {}).id;
    const varias = hayVariasUbicaciones(db.ubicaciones);
    return db.botellas_peso.filter((b) => b.estado === 'En barra' && (!varias || ubDeBotella(b, principal) === ub))
      .sort((a, b) => String(a.producto || a.sku).localeCompare(String(b.producto || b.sku), 'es') || a.id - b.id);
  }, [db.botellas_peso, db.ubicaciones, ub]);
  const items = useMemo(() => (reporte ? unirItems(reporte.items, deCliente(db.wansoft_items, cliente), deCliente(db.wansoft_recetas, cliente)).filter((x) => x.cantidad) : []), [reporte, cliente, db.wansoft_items, db.wansoft_recetas]);
  const consumos = useMemo(() => consumosDe(items.filter((x) => !faltaEn(x))), [items]);
  const grupos = useMemo(() => armarGrupos({ botellas: botellas.filter((b) => !guardadas.includes(b.id)), pesajes: db.pesajes, consumos, pesos, tolerancia }),
    [botellas, guardadas, db.pesajes, consumos, pesos, tolerancia]);
  const sugerir = useSugeridor(db, cliente);

  const faltan = items.filter((x) => faltaEn(x));
  const cuentan = items.filter((x) => x.contar && !faltaEn(x));
  const fuera = useMemo(() => {
    const m = new Map();
    for (const c of consumos) if (!botellas.some((b) => b.sku === c.sku)) m.set(c.sku, (m.get(c.sku) || 0) + c.cantidad * (c.ml || shotCfg(cfg)));
    return [...m].map(([sku, ml]) => ({ sku, ml, producto: (db.productos.find((p) => p.sku === sku) || {}).producto || sku }));
  }, [consumos, botellas, db.productos]);
  const listos = grupos.filter((x) => x.estado === 'listo');
  const filasListas = listos.flatMap((x) => x.filas);
  const conMerma = filasListas.filter((f) => f.r.resultado === 'Merma').length;
  // El periodo del reporte debe empezar donde quedó el pesaje anterior de cada botella
  const conPeso = grupos.flatMap((x) => x.filas).filter((f) => f.peso > 0).map((f) => ({ b: f.botella, u: ultimaFecha(db, f.botella) }));
  const antes = reporte && reporte.desde ? conPeso.filter((x) => reporte.desde < x.u) : [];
  const hueco = reporte && reporte.desde ? conPeso.filter((x) => reporte.desde > diaSiguiente(x.u)) : [];
  // Y debe terminar el día en que se pesó, o el anterior: si no, se cuentan ventas de más o de menos
  const desfase = reporte && reporte.hasta ? grupos.flatMap((x) => x.filas).filter((f) => f.peso > 0).map((f) => ({ b: f.botella, u: captura(f) ? diaLocal(captura(f).actualizado) : fecha })).filter((x) => x.u < reporte.hasta || x.u > diaSiguiente(reporte.hasta)) : [];
  const repetido = folio && filasListas.some((f) => db.pesajes.some((p) => p.botella_id === f.botella.id && p.folio_wansoft === folio));

  // El reporte es de un cliente: al pasar a una barra de otro, se cierra.
  const cambiarUb = (id) => { if (clienteDeUbicacion(db, id) !== cliente) setGuardadas([]); setUb(id); };
  const abrir = (r) => { setReporte(r); setGuardadas([]); };
  const escanear = (codigo) => {
    const x = buscarCodigo(dbDeCliente(db, cliente), codigo);
    const b = x ? botellas.filter((y) => !guardadas.includes(y.id)).filter((y) => (x.unidad ? y.unidad_id === x.unidad.id : y.sku === x.p.sku)) : [];
    if (!b.length) return toast('No hay una botella por pesar con ese código.', 'error');
    const destino = b.find((y) => !pesos[y.id]) || b[0];
    if (b.length > 1) toast(`Hay ${b.length} botellas de ese producto: revisa que sea la #${destino.id}.`);
    setTimeout(() => { const el = document.querySelector(`#peso-b${destino.id} input`); if (el) { el.focus(); el.select(); } }, 50);
  };
  const guardar = async () => {
    setGuardando(true);
    const filas = listos.flatMap((x) => x.filas.map((f) => ({
      botella_id: f.botella.id, fecha: captura(f) ? diaLocal(captura(f).actualizado) : fecha, peso_bruto_g: f.peso, shots_vendidos: f.shots, folio_wansoft: folio || null,
      nota: x.filas.length > 1 ? `Reporte de Wansoft: ${n1(x.shots)} shots repartidos entre ${x.filas.length} botellas` : 'Reporte de Wansoft',
    })));
    // Una sola inserción: si la base rechaza una botella, no se guarda ninguna.
    const ok = await intentar(() => insertar('cp_pesajes', filas));
    if (ok) {
      const mermas = ok.filter((p) => p.resultado === 'Merma').length;
      toast(`${ok.length} ${ok.length === 1 ? 'pesaje guardado' : 'pesajes guardados'}${mermas ? `, ${mermas} con merma` : ''}`, mermas ? 'error' : 'ok');
      const ids = ok.map((p) => p.botella_id);
      setGuardadas((g) => [...g, ...ids]);
      setPesos((p) => Object.fromEntries(Object.entries(p).filter(([id]) => !ids.includes(Number(id)))));
      await recargar(['peso', 'inventario']);
    }
    setGuardando(false);
  };

  const cab = html`<${Cab} titulo="Pesar con reporte" ayuda="Sube las ventas de Wansoft y pesa las botellas de corrido. El reporte debe cubrir desde el pesaje anterior hasta ahora y ser solo de esta barra. Cada venta descuenta los ml de su receta. Si hay varias botellas del mismo producto, hay que pesarlas todas: Wansoft no dice de cuál salió cada shot, así que se reparten según lo que bajó cada una." />`;
  if (!db.botellas_peso.some((b) => b.estado === 'En barra')) return html`<div>${cab}<div class="vacio">No hay botellas en barra. <button class="enlace" onClick=${() => ir('peso-alta')}>Da de alta una botella</button>.</div></div>`;

  return html`<div>${cab}
    <div class="tarjeta"><h3>1. Reporte de Wansoft</h3>
      <div class="rejilla2">
        <${Campo} t="Fecha" ayuda="Para los pesos que escribas aquí. Los que ya se pesaron conservan su día."><input type="date" value=${fecha} onInput=${(e) => setFecha(e.target.value)} /><//>
        <${CampoUbicacion} db=${db} value=${ub} onChange=${cambiarUb} t="Barra / ubicación" />
      </div>
      <${SubirReporte} onListo=${abrir} chico=${!!reporte} t=${reporte ? 'Cambiar el reporte' : undefined} />
      ${reporte ? html`<div class="corte-leido">
        <p class="nota"><b>${periodo(reporte)}</b></p>
        <${Chips} items=${[{ v: cuentan.length, t: 'bebidas que se descuentan' }, { v: faltan.length, t: 'sin configurar', c: faltan.length ? 'ambar' : '' }, { v: fuera.length, t: 'licores sin botella en barra' }]} />
        ${faltan.length ? html`<div class="aviso ambar">Antes de guardar, pon su receta o quita las bebidas vendidas que faltan. Solo se hace una vez. <button class="enlace" onClick=${() => ir('peso-items')}>Configurarlas juntas en Items de Wansoft</button></div>
          <div class="pegar-lista">${faltan.map((x) => html`<div class="corte-linea" key=${x.clave}><span>${x.nombre} <small class="tenue">${x.grupo || ''}</small></span><span>${n1(x.cantidad)}</span><button class="btn mini sec" onClick=${() => setEditar(x)}>Configurar</button></div>`)}</div>` : null}
        ${cuentan.length ? html`<details class="corte-det"><summary>Bebidas que se descuentan (${cuentan.length})</summary>
          ${cuentan.map((x) => html`<div class="corte-linea" key=${x.clave}><span>${x.nombre}</span><span>${n1(x.cantidad)}</span><button class="enlace" onClick=${() => setEditar(x)}>Receta</button></div>`)}</details>` : null}
        ${fuera.length ? html`<details class="corte-det"><summary>Licores vendidos sin botella en barra (${fuera.length})</summary>
          ${fuera.map((x) => html`<div class="corte-linea" key=${x.sku}><span>${x.producto}</span><span>${n1(x.ml)} ml</span></div>`)}<p class="nota">No se comparan contra ningún peso. Para controlarlos, da de alta sus botellas.</p></details>` : null}
      </div>` : null}
    </div>

    <div class="tarjeta"><h3>2. Peso de cada botella</h3>
      <${Campo} t="Escanea una etiqueta para ir a su botella (opcional)"><input placeholder="Código y Enter" onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); escanear(e.target.value.trim()); e.target.value = ''; } }} /><//>
      ${antes.length ? html`<div class="aviso rojo">El reporte empieza el ${fmt.fecha(reporte.desde)}, antes del último pesaje o alta de ${lista(antes)}. Sus ventas anteriores se contarían otra vez: saca un reporte desde ese día.</div>` : null}
      ${hueco.length ? html`<div class="aviso ambar">El reporte empieza el ${fmt.fecha(reporte.desde)} y faltan días desde el último pesaje de ${lista(hueco)}. Lo vendido en esos días saldría como merma.</div>` : null}
      ${desfase.length ? html`<div class="aviso ambar">El reporte termina el ${fmt.fecha(reporte.hasta)} y no coincide con el día en que se pesó ${lista(desfase)}. La diferencia saldría mal: usa un reporte que termine ese día o vuelve a pesar.</div>` : null}
      ${!grupos.length ? html`<div class="vacio">${guardadas.length ? 'Ya se guardaron todas las botellas de esta barra.' : 'No hay botellas en esta barra.'}</div>` : null}
      ${grupos.map((x) => html`<div class="corte-grupo" key=${x.sku}>
        <div class="corte-tit"><b>${x.producto}</b>${reporte ? html`<span class="tenue">${x.ml ? `${n1(x.shots)} shots en el reporte` : 'Sin ventas en el reporte'}</span>` : null}
          ${reporte ? html`<span class=${'badge ' + ESTADO[x.estado][0]}>${ESTADO[x.estado][1]}</span>` : null}</div>
        ${x.filas.map((f) => html`<div class="corte-bot" id=${'peso-b' + f.botella.id} key=${f.botella.id}>
          <span class="tenue">#${f.botella.id} · ${db.pesajes.some((p) => p.botella_id === f.botella.id) ? 'último pesaje' : 'alta'} ${fmt.fecha(ultimaFecha(db, f.botella))} · tenía ${n1(f.base / f.botella.gramos_shot)} shots${captura(f) ? html`<br />${captura(f).correo ? `Pesó ${captura(f).correo}` : 'Pesada'}, ${fmt.fecha(diaLocal(captura(f).actualizado))}` : null}</span>
          <${Campo} t="Peso en báscula (g)"><${NumInput} value=${f.peso} onInput=${(v) => setPesos((p) => ({ ...p, [f.botella.id]: v }))} /><//>
          <span class="corte-res">${reporte && f.r && f.r.resultado ? html`<${Badge} v=${f.r.resultado} /> <small class=${f.r.diferencia_g < 0 ? 'neg' : f.r.diferencia_g > 0 ? 'pos' : ''}>${f.r.diferencia_g > 0 ? '+' : ''}${n1(f.r.shots_diferencia)} shots</small>` : null}</span>
        </div>`)}
        ${reporte && x.errores.length ? html`<div class="aviso rojo">${x.errores.map((e) => html`<div>${e}</div>`)}</div>` : null}
      </div>`)}
    </div>
    ${repetido ? html`<div class="aviso ambar">Alguna de estas botellas ya tiene un pesaje con este mismo reporte (${folio}). Si lo guardas otra vez, sus shots se cuentan dos veces.</div>` : null}
    <div class="barra-accion"><button class="btn" disabled=${guardando || !reporte || faltan.length > 0 || !listos.length} onClick=${guardar}>${guardando ? 'Guardando…' : `Guardar pesajes (${filasListas.length})`}</button>
      ${reporte && conMerma ? html`<span class="corte-merma neg">${conMerma} con merma</span>` : null}</div>
    ${editar ? html`<${EditorItem} x=${editar} cliente=${cliente} db=${db} cfg=${cfg} sugerir=${sugerir} recargar=${recargar} onCerrar=${() => setEditar(null)} />` : null}
  </div>`;
}

const diaLocal = (t) => new Date(t).toLocaleDateString('sv-SE');
const lista = (xs) => xs.map((x) => `${x.b.producto || x.b.sku} #${x.b.id} (${fmt.fecha(x.u)})`).join(', ');
const ultimaFecha = (db, b) => {
  const ps = db.pesajes.filter((p) => p.botella_id === b.id);
  return ps.length ? ps.reduce((a, p) => (p.id > a.id ? p : a)).fecha : b.fecha_alta;
};

export const PesoCorte = (props) => (props.db.botellas_peso && props.db.wansoft_items && props.db.wansoft_recetas ? html`<${PesoCorte_} ...${props} />` : html`<${SinWansoft} titulo="Pesar con reporte" />`);
