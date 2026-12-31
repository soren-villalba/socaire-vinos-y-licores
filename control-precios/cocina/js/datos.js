// Acceso a la base (Supabase). demo.js ofrece las mismas funciones sin base. Los permisos los decide la base, no esta página.
import { createClient } from './lib/supabase-2.45.4.js'; // propio y en un solo archivo: desde el CDN eran varios, encadenados
import { SUPABASE_URL, SUPABASE_KEY } from '../../js/config.js';
import { apiUsuarios, cambiarClavePropia } from '../../js/usuarios.js';

const traducir = (e) => {
  const m = e.message || String(e);
  if (/Crea la tienda en Barra, en Clientes/.test(m)) return m.replace('en Barra, en Clientes', 'en Clientes'); // ya está también aquí
  if (/row-level security|permission denied/i.test(m)) return 'Tu usuario no tiene permiso para esto.';
  if (/duplicate key/i.test(m)) return 'Ya existe uno con ese nombre.';
  if (/schema cache|does not exist/i.test(m)) return 'A la base le falta la actualización de Cocina (migraciones/2026-12-29_cocina.sql).';
  if (/check constraint|invalid input/i.test(m)) return 'Algún valor no es válido. Revisa las cantidades.';
  if (/failed to fetch|network/i.test(m)) return 'Sin conexión: no se guardó. Revisa el internet e intenta de nuevo.';
  if (/jwt|token/i.test(m)) return 'Tu sesión venció. Sal y vuelve a entrar.';
  return m;
};
const NUM = ['factor', 'tolerancia', 'costo', 'precio_venta', 'cantidad', 'inicial', 'final', 'cocido', 'crudos', 'entrada', 'merma', 'venta', 'teorico', 'existencia', 'dif', 'pct'];
const numeros = (filas) => { for (const f of filas) for (const k of NUM) if (typeof f[k] === 'string') f[k] = Number(f[k]); return filas; };

export function abrirBase() {
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const ok = async (q) => { const { data, error } = await q; if (error) throw new Error(traducir(error)); return data; };
  const rpc = (n, a) => ok(sb.rpc(n, a));
  /** Lee completo, de 1000 en 1000. */
  const leer = async (tabla, cocina, orden, filtro = (q) => q) => {
    const out = [];
    for (let d = 0; ; d += 1000) {
      let q = filtro(sb.from('coc_' + tabla).select('*').eq('cocina_id', cocina));
      for (const o of orden) q = q.order(o);
      const x = await ok(q.range(d, d + 999)); out.push(...x);
      if (x.length < 1000) return numeros(out);
    }
  };
  const conItems = ({ items, ...d }) => {
    const porId = new Map(d.recetas.map((r) => [r.id, Object.assign(r, { items: [] })]));
    for (const i of items) porId.get(i.receta_id)?.items.push(i);
    return d;
  };
  /** Todo en una consulta. Regresa null si a la base todavía le falta coc_cargar: entonces se lee tabla por tabla, más lento. */
  let rapida = true;
  const deUna = async (id) => {
    if (!rapida) return null;
    const { data, error } = await sb.rpc('coc_cargar', { p_cocina: id ?? null });
    if (error) { if (error.code === 'PGRST202') { rapida = false; return null; } throw new Error(traducir(error)); }
    const { cocinas, cocina_id, ...d } = data, cocina = cocinas.find((c) => c.id === cocina_id);
    return { cocinas, datos: cocina ? conItems({ cocina, ...d }) : null };
  };
  const cocinas = () => rpc('coc_mis_cocinas');
  return {
    demo: false,
    sesion: async () => (await sb.auth.getSession()).data.session?.user || null,
    alCambiarSesion: (f) => { const { data } = sb.auth.onAuthStateChange((_e, s) => f(s?.user || null)); return () => data.subscription.unsubscribe(); },
    entrar: async (email, password) => { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw new Error(/invalid/i.test(error.message) ? 'Correo o contraseña incorrectos.' : traducir(error)); },
    salir: () => sb.auth.signOut(),
    /** ¿También tiene permiso en Barra, y ve Clientes (Control de precios o SUDO)? Solo decide qué se le ofrece; si algo falla, nada. */
    enBarra: async () => { const { data } = await sb.rpc('cp_mi_acceso'), clientes = !!data && data.dueno === true; return { barra: clientes || (!!data && data.ubicaciones.length > 0), clientes }; },
    /** Para la pantalla Clientes (../../js/clientes.js), la misma que en Barra. */
    rpc,
    avisoPago: () => rpc('cp_aviso_pago'),
    /** Al entrar: las cocinas de la persona y los datos de la preferida (o la primera). */
    async abrir(preferida) {
      const r = await deUna(preferida); if (r) return r;
      const cs = await cocinas(), c = cs.find((x) => x.id === preferida) || cs[0];
      return { cocinas: cs, datos: c ? await this.cargar(c) : null };
    },
    async cargar(cocina) {
      const r = await deUna(cocina.id); if (r && r.datos && r.datos.cocina.id === cocina.id) return r.datos;
      if (r) throw new Error('Ya no tienes acceso a esta cocina. Recarga la página.');
      const c = cocina.id, admin = cocina.rol === 'admin';
      const [insumos, semanas] = await Promise.all([leer('insumos', c, ['orden', 'id']), leer('semanas', c, ['lunes'])]);
      // El detalle solo hace falta de las semanas abiertas; el conteo, también de la anterior a cada una (de ahí sale el inicial).
      const abiertas = semanas.filter((s) => s.estado === 'abierta').map((s) => s.id), ultimas = semanas.slice(-4).map((s) => s.id);
      const deAbiertas = (q) => q.in('semana_id', abiertas);
      const vacio = Promise.resolve([]);
      const [movimientos, conteos, ventas, precios, platillos, recetas, items, cierres] = await Promise.all([
        abiertas.length ? leer('movimientos', c, ['id'], deAbiertas) : vacio,
        ultimas.length ? leer('conteos', c, ['semana_id', 'insumo_id'], (q) => q.in('semana_id', ultimas)) : vacio,
        admin && abiertas.length ? leer('ventas', c, ['semana_id', 'platillo_id'], deAbiertas) : vacio,
        ...(admin ? [leer('precios', c, ['insumo_id', 'desde']), leer('platillos', c, ['nombre', 'id']), leer('recetas', c, ['id']), leer('receta_items', c, ['receta_id', 'insumo_id']),
          leer('cierres', c, ['semana_id', 'insumo_id'])] : [vacio, vacio, vacio, vacio, vacio])]);
      return conItems({ cocina, insumos, semanas, movimientos, conteos, ventas, precios, platillos, recetas, items, cierres });
    },
    bitacora: async (c) => ok(sb.from('coc_bitacora').select('*').eq('cocina_id', c).order('id', { ascending: false }).limit(200)),
    abrirSemana: (c, lunes) => rpc('coc_abrir_semana', { p_cocina: c, p_lunes: lunes }),
    entregar: (s) => rpc('coc_entregar', { p_semana: s }),
    devolver: (s) => rpc('coc_devolver', { p_semana: s }),
    cerrar: (s, filas) => rpc('coc_cerrar', { p_semana: s, p_filas: filas }),
    reabrir: (s, motivo) => rpc('coc_reabrir', { p_semana: s, p_motivo: motivo }),
    guardarMovimiento: (c, m) => ok(sb.from('coc_movimientos').insert({ ...m, cocina_id: c })),
    borrarMovimiento: async (id) => { if (!(await ok(sb.from('coc_movimientos').delete().eq('id', id).select('id'))).length) throw new Error('Ese registro ya no existe.'); },
    fijarTotal: (_c, m) => rpc('coc_fijar_total', { p_semana: m.semana_id, p_insumo: m.insumo_id, p_tipo: m.tipo, p_total: m.total, p_antes: m.antes, p_fecha: m.fecha }),
    // Solo viaja el campo que cambió: dos personas contando a la vez no se pisan.
    guardarConteo: (c, semana_id, insumo_id, campos) => ok(sb.from('coc_conteos').upsert({ cocina_id: c, semana_id, insumo_id, ...campos }, { onConflict: 'semana_id,insumo_id' })),
    guardarVentas: (s, items) => rpc('coc_guardar_ventas', { p_semana: s, p_items: items }),
    guardarRecetas: (c, desde, recetas) => rpc('coc_guardar_recetas', { p_cocina: c, p_desde: desde, p_recetas: recetas }),
    crearPlatillo: async (c, p) => (await ok(sb.from('coc_platillos').insert({ ...p, cocina_id: c }).select('id').single())).id,
    guardarPlatillo: (id, campos) => ok(sb.from('coc_platillos').update(campos).eq('id', id)),
    guardarInsumo: async (c, { id, ...i }) => (id ? (await ok(sb.from('coc_insumos').update(i).eq('id', id)), id) : (await ok(sb.from('coc_insumos').insert({ ...i, cocina_id: c }).select('id').single())).id),
    guardarPrecio: (c, insumo_id, desde, costo) => ok(sb.from('coc_precios').upsert({ cocina_id: c, insumo_id, desde, costo }, { onConflict: 'insumo_id,desde' })),
    guardarCocina: (id, campos) => ok(sb.from('coc_cocinas').update(campos).eq('id', id)),
    avisosAltas: () => rpc('cp_avisos_altas'),
    avisosVistos: (id) => rpc('cp_avisos_vistos', { p_hasta: id }),
    nuevaCocina: (nombre) => rpc('coc_nueva_cocina', { p_nombre: nombre }),
    usuarios: apiUsuarios(sb),
    cambiarClave: (clave) => cambiarClavePropia(sb, clave),
    importar: (c, p) => rpc('coc_importar', { p_cocina: c, p }),
  };
}
