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
export const cargaSalida = ({ fecha, cliente, etiquetar, renglones }) => ({
  fecha, cliente, etiquetar: !!etiquetar,
  renglones: renglones.map(({ sku, cantidad, precio, unidades }) => ({ sku, cantidad, precio, unidades })),
});
