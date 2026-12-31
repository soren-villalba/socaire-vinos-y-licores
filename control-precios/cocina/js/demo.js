// Modo de práctica (?demo): todo funciona sin base ni usuario, con datos inventados que se guardan solo en este navegador.
// Repite las reglas de migraciones/2026-12-29_cocina.sql para que se comporte igual; la seguridad real está allá.
import { masDias, lunesDe, hoyISO, evaluarSemana, paraCerrar } from './calc.js';

const LLAVE = 'coc_demo_1';
const falla = (m) => { throw new Error(m); };

function semilla() {
  const st = { sig: 1, cocina: { id: 1, nombre: 'Cocina de práctica', cocido_existe: false }, insumos: [], semanas: [], movimientos: [], conteos: [], ventas: [], precios: [], platillos: [], recetas: [], cierres: [], bitacora: [],
    accesos: [{ cocina_id: 1, correo: 'administrador@practica', rol: 'admin', nombre: 'Administrador' }, { cocina_id: 1, correo: 'operador@practica', rol: 'operador', nombre: 'Operador' }] };
  const id = () => st.sig++;
  const base = lunesDe(hoyISO()), inicio = masDias(base, -42);
  const I = {};
  [['Arrachera', 'Carnes', 'KG', 260], ['Pechuga de pollo', 'Carnes', 'KG', 118], ['Carne molida', 'Carnes', 'KG', 165], ['Camarón', 'Mariscos', 'KG', 295], ['Queso gouda', 'Lácteos', 'KG', 190],
    ['Pan de hamburguesa', 'Abarrotes', 'PZA', 6.5], ['Papa gajo', 'Abarrotes', 'KG', 58], ['Aceite', 'Abarrotes', 'LT', 42]].forEach(([nombre, grupo, unidad, costo], k) => {
    const i = { id: id(), nombre, grupo, unidad, controlar: nombre !== 'Aceite', factor: 1, tolerancia: 0.03, orden: k + 1, activo: true };
    st.insumos.push(i); I[nombre] = i.id; st.precios.push({ insumo_id: i.id, desde: inicio, costo });
    if (nombre === 'Arrachera') st.precios.push({ insumo_id: i.id, desde: masDias(base, -14), costo: 278 });
  });
  const P = {};
  [['TACO DE ARRACHERA', 58, [['Arrachera', 70, 'g']]], ['HAMBURGUESA CLASICA', 149, [['Carne molida', 180, 'g'], ['Pan de hamburguesa', 1, 'pza'], ['Queso gouda', 30, 'g'], ['Papa gajo', 150, 'g']]],
    ['PECHUGA A LA PLANCHA', 165, [['Pechuga de pollo', 220, 'g'], ['Papa gajo', 120, 'g']]], ['TACO DE CAMARON', 64, [['Camarón', 60, 'g'], ['Queso gouda', 15, 'g']]],
    ['ORDEN DE PAPAS', 75, [['Papa gajo', 250, 'g']]], ['QUESO FUNDIDO', 98, [['Queso gouda', 160, 'g']]], ['REFRESCO', 38, []], ['LIMONADA', 42, []], ['TORRE MIXTA', 320, null]].forEach(([nombre, precio, items]) => {
    const p = { id: id(), clave: nombre, nombre, grupo: null, precio_venta: precio }; st.platillos.push(p); P[nombre] = p.id;
    if (items) st.recetas.push({ id: id(), platillo_id: p.id, desde: inicio, items: items.map(([n, cantidad, unidad]) => ({ insumo_id: I[n], cantidad, unidad })) });
  });
  // Seis semanas cerradas y la actual abierta. "hueco": lo que falta (−) o sobra (+) respecto al teórico, en proporción a lo vendido.
  const hueco = { Arrachera: [-.02, -.05, -.09, -.08, -.11, -.12], 'Pechuga de pollo': [.01, -.02, .02, -.05, -.01, -.02], 'Carne molida': [-.01, -.03, .02, -.04, -.06, -.02], 'Camarón': [-.06, .02, -.08, -.01, -.09, -.07],
    'Queso gouda': [.02, .05, -.02, .06, -.03, .01], 'Pan de hamburguesa': [0, -.01, -.02, 0, -.05, -.01], 'Papa gajo': [.04, -.02, .07, .01, -.02, .05], Aceite: [0, 0, 0, 0, 0, 0] };
  const v0 = { 'TACO DE ARRACHERA': 410, 'HAMBURGUESA CLASICA': 165, 'PECHUGA A LA PLANCHA': 92, 'TACO DE CAMARON': 188, 'ORDEN DE PAPAS': 120, 'QUESO FUNDIDO': 45, REFRESCO: 390, LIMONADA: 210 };
  const caja = { Arrachera: 14, 'Pechuga de pollo': 9, 'Carne molida': 11, 'Camarón': 5, 'Queso gouda': 7, 'Pan de hamburguesa': 60, 'Papa gajo': 22, Aceite: 12 };
  const r2 = (v) => Math.round(v * 100) / 100;
  for (let n = 0; n < 7; n++) {
    const s = { id: id(), lunes: masDias(inicio, n * 7), estado: 'abierta', origen: 'app', entregado_en: null, entregado_por: null }; st.semanas.push(s);
    const m = 1 + [0, .06, -.04, .1, .02, .08, .03][n], uso = {};
    if (n < 6) for (const [k, q] of Object.entries(v0)) {
      const c = Math.round(q * m); st.ventas.push({ semana_id: s.id, platillo_id: P[k], cantidad: c });
      for (const i of st.recetas.find((r) => r.platillo_id === P[k]).items) uso[i.insumo_id] = (uso[i.insumo_id] || 0) + c * (i.unidad === 'pza' ? i.cantidad : i.cantidad / 1000);
    }
    if (n === 5) st.ventas.push({ semana_id: s.id, platillo_id: P['TORRE MIXTA'], cantidad: 14 });
    for (const i of st.insumos) {
      const ini = n ? st.conteos.find((c) => c.semana_id === st.semanas[n - 1].id && c.insumo_id === i.id).final : caja[i.nombre], u = uso[i.id] || (i.nombre === 'Aceite' ? 9 : caja[i.nombre] * 2);
      const pza = i.unidad === 'PZA', a = (v) => (pza ? Math.round(v) : r2(v)), merma = i.nombre === 'Aceite' ? 0 : a(u * .012), compra = a(Math.max(0, u + caja[i.nombre] - ini) / (n < 6 ? 2 : 3));
      const mov = (d, tipo, cantidad, nota = null) => cantidad > 0 && st.movimientos.push({ id: id(), semana_id: s.id, insumo_id: i.id, tipo, cantidad, fecha: masDias(s.lunes, d), nota, correo: 'operador@practica', creado: masDias(s.lunes, d) + 'T15:00:00Z' });
      mov(0, 'entrada', compra); if (n < 6) { mov(3, 'entrada', compra); mov(4, 'merma', merma, pza ? 'Pan roto' : 'Producto en mal estado'); }
      if (n < 6) st.conteos.push({ semana_id: s.id, insumo_id: i.id, inicial: n ? null : ini, cocido: null, crudos: null, final: Math.max(0, a(ini + compra * 2 - merma - u + u * hueco[i.nombre][n])) });
    }
    if (n < 6) s.entregado_en = masDias(s.lunes, 7) + 'T14:00:00Z', s.entregado_por = 'operador@practica';
    // La semana pasada queda abierta, con ventas y conteo listos, para practicar el cierre.
    if (n < 5) { st.cierres.push(...paraCerrar(evaluarSemana({ ...st, cocina: st.cocina }, s).filas).map((f) => ({ ...f, semana_id: s.id }))); s.estado = 'cerrada'; s.cerrada_en = masDias(s.lunes, 7) + 'T18:00:00Z'; s.cerrada_por = 'administrador@practica'; }
  }
  return st;
}

export function abrirDemo() {
  let st = null, rol = 'admin';
  try { st = JSON.parse(localStorage.getItem(LLAVE)); } catch { /* se crea de nuevo */ }
  const nueva = () => { st = semilla(); guardar(); };
  const guardar = () => { try { localStorage.setItem(LLAVE, JSON.stringify(st)); } catch { /* sin espacio: sigue en memoria */ } };
  if (!st) nueva();
  const yo = () => (rol === 'admin' ? 'administrador@practica' : 'operador@practica');
  const copia = (x) => JSON.parse(JSON.stringify(x));
  const anotar = (semana_id, accion, detalle = null) => st.bitacora.unshift({ id: st.sig++, semana_id, accion, detalle: copia(detalle), correo: yo(), fecha: new Date().toISOString() });
  const admin = () => rol === 'admin' || falla('Sin permiso para esta acción.');
  const semana = (id) => st.semanas.find((s) => s.id === id) || falla('Esa semana no existe.');
  const capturable = (id) => { const s = semana(id); if (s.estado === 'cerrada') falla('La semana está cerrada. Un administrador puede reabrirla.'); if (rol !== 'admin' && s.entregado_en) falla('El conteo ya se entregó. Pide a un administrador que te lo devuelva para corregir.'); return s; };
  const vigencia = (desde) => { const u = st.semanas.filter((s) => s.estado === 'cerrada').map((s) => s.lunes).sort().pop(); if (u && desde <= u) falla('Ese cambio alcanzaría una semana cerrada.'); };
  // Cada acción es todo o nada: si falla, regresa al estado anterior.
  const hacer = (f) => async (...a) => { const antes = copia(st); try { const r = f(...a); guardar(); return r; } catch (e) { st = antes; throw e; } };
  return {
    demo: true, rolDemo: () => rol, cambiarRol: (r) => { rol = r; }, reiniciar: nueva,
    sesion: async () => ({ id: rol, email: yo() }), alCambiarSesion: () => () => {}, salir: async () => {},
    async abrir() { const c = { ...st.cocina, rol }; return { cocinas: [c], datos: await this.cargar(c) }; },
    cargar: async (cocina) => {
      const d = copia({ ...st, cocina });
      if (rol !== 'admin') Object.assign(d, { ventas: [], precios: [], platillos: [], recetas: [], cierres: [], accesos: [] });
      delete d.bitacora; return d;
    },
    bitacora: async () => copia(st.bitacora),
    abrirSemana: hacer((_c, lunes) => { admin(); if (st.semanas.some((s) => s.lunes >= lunes)) falla('Esa semana, o una posterior, ya existe.');
      if (st.semanas.filter((s) => s.estado === 'abierta').length >= 2) falla('Ya hay dos semanas abiertas. Cierra la más antigua primero.');
      if (lunes > masDias(hoyISO(), 7)) falla('Esa semana todavía está muy lejos.');
      const s = { id: st.sig++, lunes, estado: 'abierta', origen: 'app', entregado_en: null }; st.semanas.push(s); anotar(s.id, 'abrir semana'); return s.id; }),
    entregar: hacer((id) => { const s = capturable(id); const f = st.insumos.filter((i) => i.activo && !st.conteos.some((c) => c.semana_id === id && c.insumo_id === i.id && typeof c.final === 'number')).length;
      if (f) falla(`Faltan ${f} insumos por contar. Si no queda nada, escribe 0.`); s.entregado_en = new Date().toISOString(); s.entregado_por = yo(); anotar(id, 'entregar conteo'); }),
    devolver: hacer((id) => { admin(); const s = capturable(id); s.entregado_en = s.entregado_por = null; anotar(id, 'devolver conteo'); }),
    cerrar: hacer((id, filas) => { admin(); const s = capturable(id); if (st.semanas.some((x) => x.estado === 'abierta' && x.lunes < s.lunes)) falla('Cierra primero la semana anterior.');
      st.cierres.push(...filas.map((f) => ({ ...f, semana_id: id }))); Object.assign(s, { estado: 'cerrada', cerrada_en: new Date().toISOString(), cerrada_por: yo() }); anotar(id, 'cerrar semana'); }),
    reabrir: hacer((id, motivo) => { admin(); const s = semana(id); if (!motivo.trim()) falla('Escribe el motivo.'); if (s.origen === 'excel') falla('Esta semana vino del Excel: no tiene el detalle para volver a calcularla.');
      if (st.semanas.some((x) => x.estado === 'cerrada' && x.lunes > s.lunes)) falla('Solo se puede reabrir la última semana cerrada.');
      st.cierres = st.cierres.filter((c) => c.semana_id !== id); Object.assign(s, { estado: 'abierta', cerrada_en: null }); anotar(id, 'reabrir semana', { motivo }); }),
    guardarMovimiento: hacer((_c, m) => { const s = capturable(m.semana_id); if (m.fecha < s.lunes || m.fecha > masDias(s.lunes, 6)) falla('La fecha no pertenece a esta semana.'); if (!(m.cantidad > 0)) falla('La cantidad debe ser mayor que cero.'); st.movimientos.push({ ...m, id: st.sig++, correo: yo(), creado: new Date().toISOString() }); }),
    borrarMovimiento: hacer((id) => { const m = st.movimientos.find((x) => x.id === id); capturable(m.semana_id); st.movimientos = st.movimientos.filter((x) => x.id !== id); anotar(m.semana_id, 'borrar ' + m.tipo, m); }),
    fijarTotal: hacer((_c, { semana_id, insumo_id, tipo, total, antes, fecha }) => { capturable(semana_id); if (!(total >= 0)) falla('La cantidad no puede ser negativa.');
      const de = st.movimientos.filter((x) => x.semana_id === semana_id && x.insumo_id === insumo_id && x.tipo === tipo).sort((a, b) => (a.fecha === b.fecha ? b.id - a.id : a.fecha < b.fecha ? 1 : -1)), r = (v) => Math.round(v * 1e6) / 1e6;
      const hay = de.reduce((t, x) => t + x.cantidad, 0); let dif = r(total - hay); if (Math.abs(hay - (antes || 0)) > 0.0005) falla('Alguien más cambió esa cantidad. Revísala y vuelve a escribirla.');
      const cambiar = (m, v) => { const a = { ...m }; m.cantidad = r(v); anotar(semana_id, 'corregir ' + tipo, { antes: a, despues: m }); };
      if (dif > 0) { const m = de.find((x) => x.fecha === fecha && !x.nota && x.correo === yo()); if (m) cambiar(m, m.cantidad + dif); else st.movimientos.push({ id: st.sig++, semana_id, insumo_id, tipo, cantidad: dif, fecha, nota: null, correo: yo(), creado: new Date().toISOString() }); }
      for (const m of de) { if (dif >= 0) break; if (m.cantidad <= -dif) { st.movimientos = st.movimientos.filter((x) => x !== m); anotar(semana_id, 'borrar ' + tipo, m); dif = r(dif + m.cantidad); } else { cambiar(m, m.cantidad + dif); dif = 0; } } }),
    guardarConteo: hacer((_c, semana_id, insumo_id, campos) => { const s = capturable(semana_id); let c = st.conteos.find((x) => x.semana_id === semana_id && x.insumo_id === insumo_id);
      const ant = st.semanas.find((x) => x.lunes === masDias(s.lunes, -7));
      if ('inicial' in campos && rol !== 'admin' && ant && st.conteos.some((x) => x.semana_id === ant.id && x.insumo_id === insumo_id && typeof x.final === 'number')) falla('El inicial sale del cierre anterior. Solo un administrador puede corregirlo.');
      if (Object.values(campos).some((v) => v < 0)) falla('La cantidad no puede ser negativa.');
      if (!c) st.conteos.push(c = { semana_id, insumo_id, inicial: null, final: null, cocido: null, crudos: null }); const antes = { ...c }; Object.assign(c, campos);
      if (Object.keys(campos).some((k) => antes[k] !== null && antes[k] !== c[k])) anotar(semana_id, 'corregir conteo', { antes, despues: c }); }),
    guardarVentas: hacer((id, items) => { admin(); capturable(id); st.ventas = st.ventas.filter((v) => v.semana_id !== id);
      for (const i of items) { let p = st.platillos.find((x) => x.clave === i.clave); if (!p) st.platillos.push(p = { id: st.sig++, clave: i.clave, nombre: i.nombre, grupo: i.grupo, precio_venta: null }); st.ventas.push({ semana_id: id, platillo_id: p.id, cantidad: i.cantidad }); }
      anotar(id, 'cargar ventas', { platillos: items.length }); return items.length; }),
    guardarRecetas: hacer((_c, desde, recetas) => { admin(); vigencia(desde); for (const r of recetas) { const v = st.recetas.find((x) => x.platillo_id === r.platillo_id && x.desde === desde); if (v) v.items = r.items; else st.recetas.push({ id: st.sig++, desde, ...r }); anotar(null, 'receta', { platillo_id: r.platillo_id, desde, despues: r.items }); } }),
    crearPlatillo: hacer((_c, p) => { admin(); if (st.platillos.some((x) => x.clave === p.clave)) falla('Ya existe uno con ese nombre.'); const id = st.sig++; st.platillos.push({ grupo: null, precio_venta: null, ...p, id }); return id; }),
    guardarPlatillo: hacer((id, c) => { admin(); Object.assign(st.platillos.find((p) => p.id === id), c); }),
    guardarInsumo: hacer((_c, i) => { admin(); if (st.insumos.some((x) => x.nombre === i.nombre && x.id !== i.id)) falla('Ya existe uno con ese nombre.'); if (i.id) { Object.assign(st.insumos.find((x) => x.id === i.id), i); return i.id; } const id = st.sig++; st.insumos.push({ ...i, id }); return id; }),
    guardarPrecio: hacer((_c, insumo_id, desde, costo) => { admin(); vigencia(desde); st.precios = st.precios.filter((p) => p.insumo_id !== insumo_id || p.desde !== desde); st.precios.push({ insumo_id, desde, costo }); anotar(null, 'precio', { despues: { insumo_id, desde, costo } }); }),
    guardarCocina: hacer((_id, c) => { admin(); Object.assign(st.cocina, c); }),
    nuevaCocina: async () => falla('En la práctica hay una sola cocina.'),
    // Usuarios de práctica: solo esta cocina, sin cuentas reales.
    usuarios: (() => {
      const lista = () => ({ general: false, ubicaciones: [], cocinas: [{ id: st.cocina.id, nombre: st.cocina.nombre }], personas: st.accesos.map((a) => ({ correo: a.correo, nombre: a.nombre, yo: a.correo === 'administrador@practica', cuenta: true, otros: false, general: false, barra: [], cocinas: [{ id: st.cocina.id, rol: a.rol }] })) });
      return { lista: async () => lista(), crear: async () => ({ ya_existia: false }), clave: async () => ({}),
        guardar: hacer((p) => { admin(); const rol = p.cocinas[0].rol; st.accesos = st.accesos.filter((x) => x.correo !== p.correo); if (rol) st.accesos.push({ cocina_id: st.cocina.id, correo: p.correo, rol, nombre: p.nombre }); return lista(); }) };
    })(),
    cambiarClave: async () => {},
    enBarra: async () => ({ barra: false, clientes: false }), avisoPago: async () => [], avisosAltas: async () => [],
    importar: hacer((_c, p) => { admin(); const id = () => st.sig++;
      Object.assign(st, { insumos: [], semanas: [], movimientos: [], conteos: [], ventas: [], precios: [], platillos: [], recetas: [], cierres: [] }); st.cocina.cocido_existe = p.cocido_existe;
      const I = new Map(); for (const { costo, ...i } of p.insumos) { const n = { ...i, id: id(), activo: true }; I.set(i.nombre, n.id); st.insumos.push(n); if (costo !== null) st.precios.push({ insumo_id: n.id, desde: p.desde, costo }); }
      for (const x of p.platillos) { const n = id(); st.platillos.push({ id: n, clave: x.clave, nombre: x.nombre, grupo: null, precio_venta: null }); if (x.items) st.recetas.push({ id: id(), platillo_id: n, desde: p.desde, items: x.items.map((i) => ({ insumo_id: I.get(i.insumo), cantidad: i.cantidad, unidad: i.unidad })) }); }
      for (const s of p.semanas) { const n = id(); st.semanas.push({ id: n, lunes: s.lunes, estado: 'cerrada', origen: 'excel', cerrada_en: new Date().toISOString() });
        for (const f of s.filas) { const k = { semana_id: n, insumo_id: I.get(f.insumo) }; st.conteos.push({ ...k, inicial: f.inicial_real, final: f.final, cocido: f.cocido, crudos: f.crudos }); st.cierres.push({ ...paraCerrar([{ ...f, ...k }])[0], ...k }); } } }),
  };
}
