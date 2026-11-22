// Armado de una salida (Surtir) para la función de base cp_registrar_salida. Sin dependencias de pantalla.

/**
 * filas: [{ sku, cant, precio }] de la pantalla Surtir; series: [{ id, serie, sku }] botellas con código escaneadas.
 * Regresa los renglones para la base y cuántas etiquetas nuevas se crearán.
 * - Cada renglón lleva hasta `cant` botellas con código de ese producto (las sobrantes se ignoran).
 * - Con `etiquetar`, cada botella completa sin código recibe un código nuevo (cant redondeada hacia abajo − con código).
 */
export function planSalida(filas, series, etiquetar) {
  const renglones = filas.filter((f) => f.cant > 0).map((f) => {
    const unidades = [...new Set(series.filter((s) => s.sku === f.sku).map((s) => s.id))].slice(0, Math.floor(f.cant));
    const nuevas = etiquetar ? Math.max(Math.floor(f.cant) - unidades.length, 0) : 0;
    return { sku: f.sku, cantidad: f.cant, precio: f.precio, unidades, nuevas };
  });
  return {
    renglones,
    conCodigo: renglones.reduce((s, r) => s + r.unidades.length, 0),
    nuevas: renglones.reduce((s, r) => s + r.nuevas, 0),
  };
}

/** Datos que se mandan a cp_registrar_salida. */
export const cargaSalida = ({ fecha, cliente, etiquetar, renglones, ubicacion_id = null }) => ({
  fecha, cliente, etiquetar: !!etiquetar,
  ...(ubicacion_id ? { ubicacion_id } : {}), // sin ubicación (una sola) la venta queda en la principal
  renglones: renglones.map(({ sku, cantidad, precio, unidades }) => ({ sku, cantidad, precio, unidades })),
});

/**
 * Cuántas botellas de este producto tienen etiqueta Socaire y siguen en almacén sin estar ya en esta salida.
 * Si es más de 0 y se leyó un código de fábrica, quizá la botella en la mano sí tiene etiqueta: hay que avisar,
 * porque leer su código de fábrica le crearía una segunda etiqueta y la original quedaría "en almacén".
 */
export function etiquetadasEnAlmacen(unidades, sku, seriesEnSalida = [], ubicacionId = null, principalId = null) {
  const ya = new Set(seriesEnSalida.map((s) => s.serie));
  // Con varias ubicaciones, solo cuentan las que están en la ubicación de la salida / traspaso / conteo (sin ubicación = la principal).
  const aqui = (u) => ubicacionId === null || ubicacionId === undefined || (u.ubicacion_id ?? principalId) === ubicacionId;
  return (unidades || []).filter((u) => u.sku === sku && u.estado === 'en_almacen' && !ya.has(u.serie) && aqui(u)).length;
}
