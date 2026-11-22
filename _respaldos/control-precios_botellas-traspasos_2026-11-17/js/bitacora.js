// Bitácora por botella (tabla cp_unidad_movs): nombres de los movimientos, armado de las anotaciones del conteo
// y orden del historial. Sin dependencias de pantalla, para poder probarlo en node.

export const TIPOS_MOV = {
  alta: 'Alta (código creado)',
  impresion: 'Etiqueta impresa',
  venta: 'Vendida',
  venta_deshecha: 'Venta deshecha (regresó al almacén)',
  merma: 'Merma',
  muestra: 'Muestra',
  conteo: 'Vista en conteo físico',
  no_encontrada: 'No encontrada en conteo físico',
  traspaso_enviado: 'Traspaso enviado',
  traspaso_recibido: 'Traspaso recibido',
  traspaso_faltante: 'No llegó en el traspaso (extraviada)',
  traspaso_cancelado: 'Traspaso cancelado (regresó al origen)',
  baja_deshecha: 'Regresada al almacén (merma, muestra o extravío deshecho)',
  apertura: 'Abierta',
  lectura_peso: 'Pesada',
  correccion: 'Corrección',
};

/**
 * Anotaciones de un conteo físico para las botellas con código:
 * - las escaneadas que estaban en almacén → 'conteo'
 * - las escaneadas que figuraban como vendidas / merma / muestra → 'conteo' con nota de aviso
 * - las que el sistema tenía en almacén (de productos contados) y no aparecieron → 'no_encontrada'
 * unidades: db.unidades; series: códigos escaneados; raras: unidades escaneadas fuera de almacén; faltantes: unidades no vistas.
 */
export function movimientosConteo({ unidades = [], series = [], raras = [], faltantes = [], documento, fecha, sitio = null, nombreUb = null }) {
  const porSerie = new Map(unidades.map((u) => [u.serie, u]));
  const base = (u, tipo, nota = null) => ({ unidad_id: u.id, serie: u.serie, sku: u.sku, tipo, fecha, documento, desde: sitio, nota });
  const vistas = [...new Set(series)].map((s) => porSerie.get(s)).filter(Boolean).map((u) => base(u, 'conteo'));
  // nombreUb (solo con varias ubicaciones): en qué ubicación figuraba la botella escaneada
  const figuraba = (u) => (u.estado === 'en_almacen' ? 'en almacén' + (nombreUb ? ` en ${nombreUb(u)}` : '') : u.estado.replace('_', ' '));
  const avisos = raras.map((u) => base(u, 'conteo', `Escaneada en el conteo, pero figuraba como ${figuraba(u)}`));
  const yaVistas = new Set([...vistas, ...avisos].map((m) => m.unidad_id));
  const no = faltantes.filter((u) => !yaVistas.has(u.id)).map((u) => base(u, 'no_encontrada'));
  return [...vistas, ...avisos, ...no];
}

/** Movimientos de una botella, del más antiguo al más reciente. */
export const historialDe = (movs, unidadId) => (movs || []).filter((m) => m.unidad_id === unidadId)
  .sort((a, b) => String(a.creado || a.fecha).localeCompare(String(b.creado || b.fecha)) || a.id - b.id);

/** Texto corto con los detalles de un movimiento (cliente, precio, documento, ubicaciones, peso, nota). */
export function detalleMov(m, dinero = (n) => '$' + Number(n).toFixed(2)) {
  const d = [];
  if (m.cliente) d.push('Cliente: ' + m.cliente);
  if (m.precio !== null && m.precio !== undefined && m.precio !== '') d.push('Precio: ' + dinero(m.precio));
  if (m.documento) d.push(m.documento);
  // 'cliente', un sitio de 2 números (01) o el nombre de una ubicación (Sucursal Norte)
  const lugar = (x) => (x === 'cliente' ? 'cliente' : /^\d{1,3}$/.test(x) ? 'sitio ' + x : x);
  if (m.desde && m.hacia) d.push(`${lugar(m.desde)} → ${lugar(m.hacia)}`.replace(/^./, (c) => c.toUpperCase()));
  else if (m.hacia) d.push('Entró a ' + lugar(m.hacia));
  else if (m.desde) d.push('En ' + lugar(m.desde));
  if (m.peso_g) d.push(`${m.peso_g} g`);
  if (m.nota) d.push(m.nota);
  return d.join(' · ');
}
