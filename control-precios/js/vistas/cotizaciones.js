// Cotizaciones: lista de cotizaciones guardadas y editor con PDF.
import { html, useState, useMemo, useEffect, fmt, Badge, Tabla, Cab, Campo, NumInput, SelProducto, intentar, toast, confirmar, Ayuda, MenuMas } from '../ui.js';
import { hoyISO, addDays, calcLineaCotizacion, totalesCotizacion, aplicados } from '../calc.js';
import { sb, rpc, borrar } from '../datos.js';
import { cotizacionPdf } from '../reportes.js';
import { BotonPegar } from './pegar.js';

export function Cotizaciones({ db, calc, recargar, accion, limpiarAccion, hacer }) {
  const [abierta, setAbierta] = useState(null);
  const [buscar, setBuscar] = useState('');
  const totalDe = (c) => totalesCotizacion(c.items.map((i) => Math.round(i.cantidad * i.precio_unit * (1 - i.descuento) * 100) / 100), c.sumar_iva, c.iva_tasa).total;
  const filas = db.cotizaciones.filter((c) => !buscar || (c.folio + ' ' + (c.cliente || '')).toLowerCase().includes(buscar.toLowerCase()))
    .map((c) => ({ ...c, total: totalDe(c), botellas: c.items.reduce((s, i) => s + i.cantidad, 0) })).reverse();
  const nueva = () => setAbierta({
    id: null, folio: '', fecha: hoyISO(), cliente: '', contacto: '', entrega: '', forma_pago: 'A convenir',
    vigencia_dias: db.config.cot_vigencia_dias, sumar_iva: db.config.cot_sumar_iva, iva_tasa: db.config.iva_tasa, notas: '', items: [],
  });
  // Atajo desde Inicio o el buscador: cotización nueva (con el producto elegido, si viene)
  useEffect(() => {
    if (accion && accion.tipo === 'cotizar') {
      nueva();
      if (accion.sku) setAbierta((c) => ({ ...c, items: [{ sku: accion.sku, producto: '', marca: '', cantidad: 1, descuento: 0, precio_manual: false, precio_unit: null }] }));
      limpiarAccion();
    }
  }, [accion]);
  if (abierta) return html`<${EditorCotizacion} hacer=${hacer} cot=${abierta} db=${db} calc=${calc} recargar=${recargar} onCerrar=${() => setAbierta(null)} onDuplicar=${(c) => setAbierta(c)} />`;
  return html`<div>
    <${Cab} titulo="Cotizaciones" ayuda="Toca una para editarla, imprimirla, duplicarla o convertirla en venta.">
      <button class="btn" onClick=${nueva}>+ Nueva cotización</button>
    <//>
    <input class="buscar" value=${buscar} placeholder="Buscar folio o cliente" onInput=${(e) => setBuscar(e.target.value)} />
    <${Tabla} filas=${filas} clave=${(c) => c.id} onFila=${(c) => setAbierta({ ...JSON.parse(JSON.stringify(c)), items: c.items.map((i) => ({ ...i, fijo: true })) })} vacio="Aún no hay cotizaciones."
      cols=${[
        { k: 'folio', t: 'Folio', cls: 'mono' }, { k: 'fecha', t: 'Fecha', f: 'fecha' }, { k: 'cliente', t: 'Cliente', principal: true },
        { k: 'botellas', t: 'Botellas', f: 'cant' }, { k: 'total', t: 'Total', f: 'money' },
      ]} />
  </div>`;
}

function EditorCotizacion({ cot, db, calc, recargar, onCerrar, onDuplicar, hacer }) {
  const [c, setC] = useState(cot);
  const [guardando, setGuardando] = useState(false);
  const [cambios, setCambios] = useState(!cot.id);
  const set = (k) => (v) => { setC({ ...c, [k]: v }); setCambios(true); };
  const txt = (k) => (e) => set(k)(e.target.value);
  const cfgCot = { ...db.config };
  // Casilla: permitir o no agregar productos sin existencia (se recuerda en este equipo)
  const [sinExistencia, setSinExistencia] = useState(() => { try { return localStorage.getItem('cp_cot_sin_existencia') !== '0'; } catch (e) { return true; } });
  const cambiarSinExistencia = (v) => { setSinExistencia(v); try { localStorage.setItem('cp_cot_sin_existencia', v ? '1' : '0'); } catch (e) {} };
  const hayExistencia = (sku) => ((calc.existencias.get(sku) || {}).existencia ?? 0) > 0;
  const productosDe = (sku) => (sinExistencia ? db.productos : db.productos.filter((p) => p.sku === sku || hayExistencia(p.sku)));

  const lineas = useMemo(() => c.items.map((it) => {
    // fijo = precio con que se guardó la cotización (no cambia con el costo de hoy)
    const r = calcLineaCotizacion({ sku: it.sku, cantidad: it.cantidad, descuento: it.descuento, precio_manual: it.precio_manual || it.fijo, precio_unit: it.precio_unit, producto: it.producto, marca: it.marca }, calc.productosMap, calc.preciosVenta, calc.existencias, cfgCot);
    return { ...it, ...r, producto: r.producto || it.producto, marca: r.marca ?? it.marca };
  }), [c.items, calc]);
  const tot = totalesCotizacion(lineas.map((l) => l.importe), c.sumar_iva, c.iva_tasa);

  const setItem = (i, cambiosItem) => { const items = c.items.slice(); items[i] = { ...items[i], ...cambiosItem }; set('items')(items); };
  const agregar = () => set('items')([...c.items, { sku: null, producto: '', marca: '', cantidad: 1, descuento: 0, precio_manual: false, precio_unit: null }]);
  const quitar = (i) => set('items')(c.items.filter((_, j) => j !== i));
  // Lista pegada: se agrega al final (un producto repetido suma cantidad); el precio pegado queda como manual (sin IVA).
  const pegar = (rows) => {
    const items = c.items.filter((i) => i.sku).map((i) => ({ ...i }));
    const ya = new Map(items.map((i) => [i.sku, i]));
    for (const r of rows) {
      const x = ya.get(r.sku);
      if (x) x.cantidad = (x.cantidad || 0) + r.cantidad;
      else items.push({ sku: r.sku, producto: '', marca: '', cantidad: r.cantidad, descuento: 0, precio_manual: r.precio !== null && r.precio !== undefined, precio_unit: r.precio ?? null });
    }
    set('items')(items);
    toast(`Se agregaron ${rows.length} productos. Revisa cantidades y precios.`);
  };

  const guardar = async () => {
    if (lineas.some((l) => l.precio === null)) { toast('Hay renglones sin precio: captura un precio manual o quítalos.', 'error'); return null; }
    setGuardando(true);
    const r = await intentar(async () => {
      let folio = c.folio;
      if (!c.id && !folio) folio = await rpc('cp_siguiente_folio');
      const cab = { folio, fecha: c.fecha, cliente: c.cliente || null, contacto: c.contacto || null, entrega: c.entrega || null, forma_pago: c.forma_pago || null,
        vigencia_dias: c.vigencia_dias, sumar_iva: c.sumar_iva, iva_tasa: c.iva_tasa, notas: c.notas || null, actualizado: new Date().toISOString() };
      let id = c.id;
      if (id) {
        const { error } = await sb.from('cp_cotizaciones').update(cab).eq('id', id);
        if (error) throw new Error(error.message);
        await borrar('cp_cotizacion_items', { cotizacion_id: id });
      } else {
        const { data, error } = await sb.from('cp_cotizaciones').insert(cab).select().single();
        if (error) throw new Error(/duplicate/.test(error.message) ? 'Ese folio ya existe.' : error.message);
        id = data.id;
      }
      // Se guarda el precio usado (congelado) para que la cotización no cambie cuando cambie el costo.
      const items = lineas.map((l, i) => ({ cotizacion_id: id, orden: i + 1, sku: l.sku, producto: l.producto || '(sin nombre)', marca: l.marca || null, cantidad: l.cantidad || 0, precio_unit: l.precio, descuento: l.descuento || 0, precio_manual: !!l.precio_manual }));
      if (items.length) {
        const { error } = await sb.from('cp_cotizacion_items').insert(items);
        if (error) throw new Error(error.message);
      }
      return { id, folio };
    }, 'Cotización guardada');
    setGuardando(false);
    if (r) { setC({ ...c, id: r.id, folio: r.folio }); setCambios(false); await recargar(['cotizaciones', 'config']); }
    return r;
  };
  const pdf = async (modo) => {
    let cc = c;
    if (cambios || !c.id) { const r = await guardar(); if (!r) return; cc = { ...c, ...r }; }
    await intentar(() => cotizacionPdf(cc, lineas, tot, db.config, modo));
  };
  const duplicar = () => onDuplicar({ ...JSON.parse(JSON.stringify(c)), id: null, folio: '', fecha: hoyISO(), items: c.items.map((i) => ({ ...i, fijo: false, precio_unit: i.precio_manual ? i.precio_unit : null, id: undefined })) });
  const eliminar = async () => {
    if (!(await confirmar(`La cotización ${c.folio} se borra y no se puede recuperar.`, { titulo: 'Borrar cotización', ok: 'Borrar', peligro: true }))) return;
    const ok = await intentar(() => borrar('cp_cotizaciones', { id: c.id }).then(() => true), 'Cotización borrada');
    if (ok) { await recargar(['cotizaciones']); onCerrar(); }
  };
  // Pasa la cotización a Ventas: mismo precio (con descuento), en la base de la venta (con IVA si así está en Configuración de precios).
  const aVenta = () => {
    const iva = aplicados(db.config).iva;
    const conSku = lineas.filter((l) => l.sku && l.cantidad > 0 && l.precio !== null);
    const sinSku = lineas.filter((l) => !(l.sku && l.cantidad > 0 && l.precio !== null));
    if (!conSku.length) return toast('La cotización no tiene productos del catálogo con cantidad y precio.', 'error');
    const folio = c.folio || 'sin folio';
    const avisos = [];
    if (db.ventas.some((v) => (v.cliente_folio || '').includes(folio) && c.folio)) avisos.push(`Ya hay ventas registradas con el folio ${folio}: revisa que no la dupliques.`);
    if (sinSku.length) avisos.push(`No se pasan ${sinSku.length} renglón(es) sin producto del catálogo, cantidad o precio.`);
    hacer('vender', {
      aviso: avisos.join(' ') || null,
      venta: { fecha: hoyISO(), cliente_folio: [c.cliente, folio].filter(Boolean).join(' · '),
        lineas: conSku.map((l) => ({ sku: l.sku, cantidad: l.cantidad, precio_unit: Math.round(l.precio * (1 - (l.descuento || 0)) * (1 + iva) * 100) / 100 })) },
    });
  };
  const precioAuto = (l) => {
    const r = calcLineaCotizacion({ sku: l.sku, cantidad: 1, descuento: 0 }, calc.productosMap, calc.preciosVenta, calc.existencias, cfgCot);
    return r.precio;
  };

  return html`<div>
    <${Cab} titulo=${c.folio ? `Cotización ${c.folio}` : 'Cotización nueva'} sub=${c.id ? (cambios ? 'Cambios sin guardar' : 'Guardada') : 'El folio se asigna al guardar'}>
      <button class="btn sec" onClick=${onCerrar}>← Lista</button>
      <button class="btn" disabled=${guardando} onClick=${guardar}>${guardando ? 'Guardando…' : 'Guardar'}</button>
      <button class="btn sec" onClick=${() => pdf('descargar')}>PDF</button>
      <button class="btn sec" onClick=${aVenta}>Convertir en venta</button>
      <${MenuMas}>
        <button type="button" onClick=${() => pdf('imprimir')}>Imprimir</button>
        ${c.id ? html`<button type="button" onClick=${duplicar}>Duplicar</button><hr /><button type="button" class="peligro" onClick=${eliminar}>Borrar cotización</button>` : null}
      <//>
    <//>
    <div class="tarjeta">
      <div class="rejilla3">
        <${Campo} t="Cliente"><input value=${c.cliente || ''} onInput=${txt('cliente')} /><//>
        <${Campo} t="Teléfono / correo"><input value=${c.contacto || ''} onInput=${txt('contacto')} /><//>
        <${Campo} t="Fecha"><input type="date" value=${c.fecha} onInput=${txt('fecha')} /><//>
        <${Campo} t="Entrega / dirección"><input value=${c.entrega || ''} onInput=${txt('entrega')} /><//>
        <${Campo} t="Forma de pago"><input value=${c.forma_pago || ''} onInput=${txt('forma_pago')} /><//>
        <${Campo} t=${`Vigencia (días) · válida hasta ${fmt.fecha(addDays(c.fecha, Number(c.vigencia_dias) || 0))}`}><${NumInput} value=${c.vigencia_dias} onInput=${set('vigencia_dias')} /><//>
      </div>
      <label class="check"><input type="checkbox" checked=${c.sumar_iva} onChange=${(e) => set('sumar_iva')(e.target.checked)} /> Sumar IVA (${fmt.pct(c.iva_tasa, 0)}) al total</label>
      <label class="check"><input type="checkbox" checked=${sinExistencia} onChange=${(e) => cambiarSinExistencia(e.target.checked)} /> Permitir agregar productos sin existencia</label>
    </div>

    <div class="cot-lineas">
      ${lineas.map((l, i) => html`<div class="cot-linea" key=${i}>
        <div class="cl-prod">
          <span class="num">${i + 1}</span>
          <${SelProducto} productos=${productosDe(l.sku)} value=${l.sku} onChange=${(s) => setItem(i, { sku: s, precio_manual: false, fijo: false, precio_unit: null })} />
          <button class="x" title="Quitar" onClick=${() => quitar(i)}>×</button>
        </div>
        <div class="cl-datos">
          <${Campo} t="Cant."><${NumInput} value=${l.cantidad} onInput=${(v) => setItem(i, { cantidad: v })} /><//>
          <${Campo} t="Dscto. %"><${NumInput} pct value=${l.descuento} onInput=${(v) => setItem(i, { descuento: v || 0 })} /><//>
          <${Campo} t=${l.precio_manual ? 'Precio manual (sin IVA)' : 'Precio unit. (sin IVA)'}>
            <${NumInput} value=${l.precio} onInput=${(v) => setItem(i, { precio_manual: v !== null, fijo: false, precio_unit: v })} />
          <//>
          <div class="cl-imp"><small>Importe</small><b>${fmt.money(l.importe)}</b></div>
        </div>
        <div class="cl-interno">
          <span>Marca: ${l.marca || '—'}</span>
          <span>Existencia: ${fmt.cant(l.existencia)}</span>
          <span>Costo sin IVA: ${fmt.money(l.costoSinIva)}</span>
          <span>Margen s/costo: ${fmt.pct(l.margen)}</span>
          ${(l.precio_manual || l.fijo) && l.sku && precioAuto(l) !== l.precio ? html`<button type="button" class="enlace" onClick=${() => setItem(i, { precio_manual: false, fijo: false, precio_unit: null })}>${l.fijo && !l.precio_manual ? 'precio guardado · cambiar al de hoy' : 'usar precio automático'} (${fmt.money(precioAuto(l))})</button>` : null}
          <span class=${'aviso-l ' + (l.aviso === 'OK' ? 'ok' : 'mal')}>${l.aviso}</span>
        </div>
      </div>`)}
      <div class="barra-accion"><button class="btn sec" onClick=${agregar}>+ Agregar producto</button>
        <${BotonPegar} db=${db} conPrecio titulo="Pegar los productos de la cotización" boton="Agregar a la cotización"
          ayuda="Pega lo que te pidió el cliente (WhatsApp, correo, Excel). Si trae precios, se toman como precio manual sin IVA; si no, se usa tu precio de hoy." onListo=${pegar} /></div>
    </div>

    <div class="cot-totales">
      <div><span>Total de botellas</span><b>${fmt.cant(lineas.reduce((s, l) => s + (l.cantidad || 0), 0))}</b></div>
      <div><span>Subtotal</span><b>${fmt.money(tot.subtotal)}</b></div>
      <div><span>${c.sumar_iva ? `IVA (${fmt.pct(c.iva_tasa, 0)})` : 'IVA no incluido'}</span><b>${fmt.money(tot.iva)}</b></div>
      <div class="gran"><span>TOTAL (MXN)</span><b>${fmt.money(tot.total)}</b></div>
    </div>
    <${Campo} t="Notas para el cliente (opcional)"><textarea rows="2" value=${c.notas || ''} onInput=${txt('notas')}></textarea><//>
    <${Ayuda} t="Qué sale en el PDF">La existencia, el costo, el margen y los avisos son internos: no salen en el PDF. Al guardar, el precio queda fijo en la cotización aunque el costo cambie después.<//>
  </div>`;
}
