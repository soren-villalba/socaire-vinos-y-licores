// Configuración (parámetros, IEPS, palabras clave, categorías, cotización) y Datos (importar / respaldo).
import { html, useState, fmt, Cab, Campo, NumInput, intentar, toast, descargar, Modal } from '../ui.js';
import { sb, rpc, xlsx, cargar, traducir, leerTabla } from '../datos.js';
import { tipoDeLibro, leerExcelV9, armarRespaldo, leerRespaldo } from '../respaldo.js';
import { hoyISO } from '../calc.js';
import { codigoUnico, codigoLegible } from '../barras.js';
import { PanelUbicaciones } from './traspasos.js';

// ---------- Configuración ----------
export function Config({ db, calc, recargar }) {
  // cuenta y sitio del código único (antes de la migración la base aún no trae estas columnas)
  const conCodigo = 'cod_cuenta' in db.config;
  const [c, setC] = useState({ cod_cuenta: '0001', cod_sitio: '01', ...db.config });
  const [tramos, setTramos] = useState(db.ieps_tramos.map((t) => ({ ...t })));
  const [palabras, setPalabras] = useState(db.palabras_categoria.map((p) => ({ ...p })));
  const [cats, setCats] = useState(db.categorias.map((x) => x.nombre).join('\n'));
  const set = (k) => (v) => setC({ ...c, [k]: v });
  const txt = (k) => (e) => set(k)(e.target.value);
  const sw = (k) => html`<select value=${c[k] ? 'Sí' : 'No'} onChange=${(e) => set(k)(e.target.value === 'Sí')}><option value="Sí" selected=${!!c[k]}>Sí</option><option value="No" selected=${!c[k]}>No</option></select>`;

  const guardar = async () => {
    const nums = ['iva_tasa', 'margen', 'tolerancia', 'alerta_salto', 'dias_promedio', 'umbral_comprar', 'umbral_caro', 'min_registros', 'cot_vigencia_dias', 'cot_folio_siguiente', 'cot_folio_digitos'];
    if (nums.some((k) => c[k] === null || c[k] === undefined || Number.isNaN(c[k]))) return toast('Llena todos los valores numéricos.', 'error');
    if (!/^\d{4}$/.test(c.cod_cuenta || '')) return toast('La cuenta del código único debe tener exactamente 4 números (ej. 0001).', 'error');
    if (!/^\d{2}$/.test(c.cod_sitio || '')) return toast('El sitio del código único debe tener exactamente 2 números (ej. 01).', 'error');
    const listaCats = cats.split('\n').map((s) => s.trim()).filter(Boolean);
    const enUso = [...new Set(db.productos.map((p) => p.categoria))].filter((x) => !listaCats.includes(x));
    if (enUso.length) return toast(`No puedes quitar categorías en uso: ${enUso.join(', ')}`, 'error');
    const ok = await intentar(async () => {
      const { id, actualizado, ...resto } = c;
      if (!conCodigo) { delete resto.cod_cuenta; delete resto.cod_sitio; }
      let r = await sb.from('cp_config').update({ ...resto, actualizado: new Date().toISOString() }).eq('id', 1);
      if (r.error) throw new Error(traducir(r.error));
      // tablas pequeñas: se reemplazan completas
      r = await sb.from('cp_ieps_tramos').delete().gte('id', 0); if (r.error) throw new Error(traducir(r.error));
      r = await sb.from('cp_ieps_tramos').insert(tramos.filter((t) => t.grado_desde !== null && t.tasa !== null).map((t) => ({ grado_desde: t.grado_desde, tasa: t.tasa, rango: t.rango || '' }))); if (r.error) throw new Error(traducir(r.error));
      r = await sb.from('cp_palabras_categoria').delete().gte('id', 0); if (r.error) throw new Error(traducir(r.error));
      r = await sb.from('cp_palabras_categoria').insert(palabras.filter((p) => p.palabra && p.categoria).map((p, i) => ({ palabra: p.palabra, categoria: p.categoria, orden: i + 1 }))); if (r.error) throw new Error(traducir(r.error));
      r = await sb.from('cp_categorias').delete().neq('nombre', '\u0000'); if (r.error) throw new Error(traducir(r.error));
      r = await sb.from('cp_categorias').insert(listaCats.map((nombre, i) => ({ nombre, orden: i + 1 }))); if (r.error) throw new Error(traducir(r.error));
      return true;
    }, 'Configuración guardada');
    if (ok) recargar(['config', 'catalogos']);
  };

  return html`<div>
    <${Cab} titulo="Configuración" sub="Parámetros del cálculo." ayuda="Los cambios se aplican a todo, también a costos y ventas ya registrados."><button class="btn" onClick=${guardar}>Guardar</button><//>
    <div class="aviso ambar">Ojo: al cambiar el margen, el IVA o el IEPS se recalculan también las compras y ventas que ya registraste, no solo las nuevas.</div>
    <div class="rejilla-res">
      <div class="tarjeta"><h3>Impuestos y margen</h3>
        <div class="rejilla2">
          <${Campo} t="Tasa de IVA %"><${NumInput} pct value=${c.iva_tasa} onInput=${set('iva_tasa')} /><//>
          <${Campo} t="¿Sumar IVA al costo?" ayuda="Con Sí, el IVA se suma al costo antes del margen.">${sw('sumar_iva')}<//>
          <${Campo} t="¿Sumar IEPS al precio de lista?" ayuda="No, si la lista ya trae el IEPS.">${sw('sumar_ieps')}<//>
          <${Campo} t="Margen de utilidad sobre costo %" ayuda="Costo 500 con 10% = precio 550."><${NumInput} pct value=${c.margen} onInput=${set('margen')} /><//>
          <${Campo} t="Tolerancia de competitividad %" ayuda="Margen de error que aceptas. Ejemplo: si el costo de hoy pide vender a $100 y tu precio es $99.60, con 0.5% de tolerancia solo sale Ajuste leve; si fuera menos, sale No cubre costo."><${NumInput} pct value=${c.tolerancia} onInput=${set('tolerancia')} /><//>
          <${Campo} t="Alerta de salto de precio %" ayuda="Al subir el PDF del proveedor, un precio que cambió más que esto contra el anterior se marca DUDOSO para que lo revises."><${NumInput} pct value=${c.alerta_salto} onInput=${set('alerta_salto')} /><//>
        </div>
      </div>
      <div class="tarjeta"><h3>Señal de compra por tendencia</h3>
        <div class="rejilla2">
          <${Campo} t="Días para el promedio"><${NumInput} value=${c.dias_promedio} onInput=${set('dias_promedio')} /><//>
          <${Campo} t="Registros mínimos para dar señal"><${NumInput} value=${c.min_registros} onInput=${set('min_registros')} /><//>
          <${Campo} t="Umbral COMPRAR (% bajo el promedio)" ayuda="Si el precio de hoy está este % o más abajo de su promedio, la página dice COMPRAR."><${NumInput} pct value=${c.umbral_comprar} onInput=${set('umbral_comprar')} /><//>
          <${Campo} t="Umbral CARO (% sobre el promedio)" ayuda="Si el precio de hoy está este % o más arriba de su promedio, la página dice CARO - ESPERAR."><${NumInput} pct value=${c.umbral_caro} onInput=${set('umbral_caro')} /><//>
        </div>
      </div>
      <div class="tarjeta"><h3>Captura del día</h3>
        <div class="rejilla2">
          <${Campo} t="Precio = Importe ÷ Unidades" ayuda="Sí: usa el valor exacto del renglón (recomendado). No: usa el precio unitario impreso.">${sw('cap_usar_importe')}<//>
          <${Campo} t="¿Cargar precios dudosos?" ayuda="Dudoso = cambió más que la alerta de salto. No: se quedan fuera hasta revisarlos.">${sw('cap_incluir_dudosos')}<//>
        </div>
      </div>
      <div class="tarjeta"><h3>Código único por botella</h3>
        <p class="nota">Cada etiqueta lleva 16 números: cuenta (4) + sitio (2) + consecutivo (9) + verificador (1). Así se vería una etiqueta con estos datos: <span class="mono">${codigoLegible(codigoUnico(/^\d{4}$/.test(c.cod_cuenta || '') ? c.cod_cuenta : '0001', /^\d{2}$/.test(c.cod_sitio || '') ? c.cod_sitio : '01', 1))}</span>.</p>
        <div class="rejilla2">
          <${Campo} t="Cuenta (4 números)" ayuda="Identifica a tu empresa como emisora de la etiqueta. Socaire es 0001."><input class="mono" inputmode="numeric" maxlength="4" value=${c.cod_cuenta} onInput=${txt('cod_cuenta')} /><//>
          <${Campo} t="Sitio (2 números)" ayuda="Almacén o sucursal donde se imprime la etiqueta. El CEDIS es 01."><input class="mono" inputmode="numeric" maxlength="2" value=${c.cod_sitio} onInput=${txt('cod_sitio')} /><//>
        </div>
        <p class="nota">Cambiarlos solo afecta a las etiquetas nuevas; las ya impresas siguen funcionando igual.${conCodigo ? '' : ' (Aún falta preparar la base para guardar estos datos.)'}</p>
      </div>
      ${db.ubicaciones ? html`<${PanelUbicaciones} db=${db} calc=${calc} recargar=${recargar} />` : null}
      <div class="tarjeta"><h3>IEPS por grado de alcohol</h3>
        <p class="nota">Verifica las tasas contra la LIEPS vigente con tu contador.</p>
        ${tramos.map((t, i) => html`<div class="fila-edit">
          <${Campo} t="Desde (°GL)"><${NumInput} value=${t.grado_desde} onInput=${(v) => { const x = tramos.slice(); x[i] = { ...t, grado_desde: v }; setTramos(x); }} /><//>
          <${Campo} t="Tasa %"><${NumInput} pct value=${t.tasa} onInput=${(v) => { const x = tramos.slice(); x[i] = { ...t, tasa: v }; setTramos(x); }} /><//>
          <${Campo} t="Rango"><input value=${t.rango || ''} onInput=${(e) => { const x = tramos.slice(); x[i] = { ...t, rango: e.target.value }; setTramos(x); }} /><//>
          <button class="x" onClick=${() => setTramos(tramos.filter((_, j) => j !== i))}>×</button>
        </div>`)}
        <button class="btn mini sec" onClick=${() => setTramos([...tramos, { grado_desde: null, tasa: null, rango: '' }])}>+ Tramo</button>
      </div>
      <div class="tarjeta"><h3>Cotización</h3>
        <div class="rejilla2">
          <${Campo} t="Nombre del negocio"><input value=${c.empresa} onInput=${txt('empresa')} /><//>
          <${Campo} t="Subtítulo"><input value=${c.subtitulo} onInput=${txt('subtitulo')} /><//>
          <${Campo} t="Atiende"><input value=${c.atiende} onInput=${txt('atiende')} /><//>
          <${Campo} t="Vigencia (días)"><${NumInput} value=${c.cot_vigencia_dias} onInput=${set('cot_vigencia_dias')} /><//>
          <${Campo} t="¿Sumar IVA al total por defecto?">${sw('cot_sumar_iva')}<//>
          <${Campo} t="Prefijo del folio"><input value=${c.cot_folio_prefijo} onInput=${txt('cot_folio_prefijo')} /><//>
          <${Campo} t="Siguiente número de folio"><${NumInput} value=${c.cot_folio_siguiente} onInput=${set('cot_folio_siguiente')} /><//>
          <${Campo} t="Dígitos del folio"><${NumInput} value=${c.cot_folio_digitos} onInput=${set('cot_folio_digitos')} /><//>
        </div>
        <${Campo} t="Notas y condiciones (salen en el PDF)"><textarea rows="3" value=${c.cot_notas} onInput=${txt('cot_notas')}></textarea><//>
      </div>
      <div class="tarjeta"><h3>Palabras clave para sugerir la categoría de un SKU nuevo</h3>
        <p class="nota">Primero se busca la misma marca en tu Catálogo; si no está, estas palabras. Los espacios cuentan: " RON " busca la palabra completa.</p>
        ${palabras.map((p, i) => html`<div class="fila-edit">
          <${Campo} t="Palabra"><input value=${p.palabra} onInput=${(e) => { const x = palabras.slice(); x[i] = { ...p, palabra: e.target.value }; setPalabras(x); }} /><//>
          <${Campo} t="Categoría"><select value=${p.categoria} onChange=${(e) => { const x = palabras.slice(); x[i] = { ...p, categoria: e.target.value }; setPalabras(x); }}>${db.categorias.map((k) => html`<option value=${k.nombre} selected=${k.nombre === p.categoria}>${k.nombre}</option>`)}</select><//>
          <button class="x" onClick=${() => setPalabras(palabras.filter((_, j) => j !== i))}>×</button>
        </div>`)}
        <button class="btn mini sec" onClick=${() => setPalabras([...palabras, { palabra: '', categoria: 'Otro' }])}>+ Palabra</button>
      </div>
      <div class="tarjeta"><h3>Categorías</h3>
        <${Campo} t="Una por renglón"><textarea rows="10" value=${cats} onInput=${(e) => setCats(e.target.value)}></textarea><//>
      </div>
    </div>
    <div class="barra-accion"><button class="btn" onClick=${guardar}>Guardar configuración</button></div>
  </div>`;
}

// ---------- Datos: importar, respaldo, restaurar ----------
export function Datos({ db, recargar }) {
  const [previo, setPrevio] = useState(null); // {tipo, datos, avisos, archivo}
  const [trabajando, setTrabajando] = useState(false);

  const leer = async (file) => {
    if (!file) return;
    const r = await intentar(async () => {
      const XLSX = await xlsx();
      const wb = XLSX.read(await file.arrayBuffer(), { cellFormula: true, cellDates: false });
      const tipo = tipoDeLibro(wb);
      if (!tipo) throw new Error('Este archivo no parece el Excel de control de precios (v9) ni un respaldo del sistema.');
      const { datos, avisos } = tipo === 'v9' ? leerExcelV9(XLSX, wb) : leerRespaldo(XLSX, wb);
      return { tipo, datos, avisos, archivo: file.name };
    });
    if (r) setPrevio(r);
  };
  const aplicar = async () => {
    setTrabajando(true);
    const r = await intentar(() => rpc('cp_reemplazar_todo', { p: previo.datos }));
    setTrabajando(false);
    if (!r) return;
    toast(`Listo: ${r.productos} productos, ${r.historial} precios, ${r.compras} compras, ${r.ventas} ventas, ${r.lista_precios} en lista, ${r.cotizaciones} cotizaciones`
      + (r.botellas_agregadas ? `, ${r.botellas_agregadas} botellas con código agregadas` : ''));
    if (r.botellas_sin_venta) toast(`Ojo: ${r.botellas_sin_venta} botellas figuran como vendidas en una venta que no viene en el respaldo (se vendieron después). Revísalas en Inventario → Etiquetas → Vendidas.`, 'error');
    setPrevio(null);
    await recargar();
  };
  const respaldo = async () => {
    setTrabajando(true);
    await intentar(async () => {
      const XLSX = await xlsx();
      const fresco = await cargar();
      fresco.unidad_movs = await leerTabla('cp_unidad_movs'); // bitácora de botellas (no se carga al abrir la app)
      const wb = armarRespaldo(XLSX, fresco);
      const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      descargar(`Respaldo_control_precios_${hoyISO()}.xlsx`, new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    }, 'Respaldo descargado');
    setTrabajando(false);
  };
  const n = (k) => (previo.datos[k] || []).length;
  return html`<div>
    <${Cab} titulo="Datos" sub="Importar tu Excel, descargar un respaldo completo o restaurarlo." />
    <div class="rejilla-res">
      <div class="tarjeta"><h3>Descargar respaldo</h3>
        <p>Un Excel con todas las tablas: catálogo, historial, compras, ventas, lista de precios, cotizaciones, configuración, inventario y las botellas con código con su historial. Guárdalo en tu computadora o en la nube, por ejemplo cada semana.</p>
        <button class="btn" disabled=${trabajando} onClick=${respaldo}>Descargar respaldo (.xlsx)</button>
      </div>
      <div class="tarjeta"><h3>Importar o restaurar</h3>
        <p>Acepta el Excel <b>Control_Precios_Vinos_Licores (v9)</b> (.xlsx o .xlsm) o un <b>respaldo</b> descargado de aquí. <b>Reemplaza todos los datos actuales.</b></p>
        <label class="subir chico"><input type="file" accept=".xlsx,.xlsm" onChange=${(e) => { leer(e.target.files[0]); e.target.value = ''; }} /><span>Elegir archivo…</span></label>
      </div>
      <div class="tarjeta"><h3>Lo que hay ahora</h3>
        <dl class="resumen">
          <dt>Productos</dt><dd>${db.productos.length}</dd><dt>Precios en historial</dt><dd>${fmt.num(db.historial.length)}</dd>
          <dt>Compras</dt><dd>${fmt.num(db.compras.length)}</dd><dt>Ventas</dt><dd>${fmt.num(db.ventas.length)}</dd>
          <dt>Lista de precios</dt><dd>${fmt.num(db.lista_precios.length)}</dd><dt>Cotizaciones</dt><dd>${db.cotizaciones.length}</dd>
        </dl>
      </div>
    </div>
    ${previo ? html`<${Modal} titulo=${previo.tipo === 'v9' ? 'Importar Excel v9' : 'Restaurar respaldo'} onCerrar=${() => setPrevio(null)}>
      <p><b>${previo.archivo}</b></p>
      <dl class="resumen">
        <dt>Productos</dt><dd>${n('productos')}</dd><dt>Precios en historial</dt><dd>${n('historial')}</dd>
        <dt>Compras</dt><dd>${n('compras')}</dd><dt>Ventas</dt><dd>${n('ventas')}</dd>
        <dt>Lista de precios</dt><dd>${n('lista_precios')}</dd><dt>Cotizaciones</dt><dd>${n('cotizaciones')}</dd>
        ${previo.datos.botellas ? html`<dt>Botellas con código</dt><dd>${fmt.num(n('botellas'))}</dd>` : null}
      </dl>
      ${previo.avisos.length ? html`<div class="aviso ambar"><b>Avisos (${previo.avisos.length}):</b><ul>${previo.avisos.slice(0, 20).map((a) => html`<li>${a}</li>`)}</ul></div>` : null}
      <div class="aviso rojo">Esto <b>borra y reemplaza</b> todos los datos actuales (${db.productos.length} productos, ${fmt.num(db.historial.length)} precios, ${fmt.num(db.ventas.length)} ventas, ${db.cotizaciones.length} cotizaciones). Si tienes datos que quieras conservar, descarga antes un respaldo.</div>
      <p class="nota">Las <b>botellas con código único y su historial no se borran</b> al restaurar: solo se agregan las del respaldo que no existan ya (así nunca se pierde el rastro de una botella).</p>
      <div class="barra-accion">
        <button class="btn peligro" disabled=${trabajando} onClick=${aplicar}>${trabajando ? 'Importando…' : 'Sí, reemplazar todo'}</button>
        <button class="btn sec" onClick=${() => setPrevio(null)}>Cancelar</button>
      </div>
    <//>` : null}
  </div>`;
}
