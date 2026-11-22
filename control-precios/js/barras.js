// Códigos de barras dibujados como SVG (sin librerías): EAN-13 y Code 128-C. Los lee cualquier pistola 1D.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARIDAD = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function digitoVerificador(doce) {
  let s = 0;
  for (let i = 0; i < 12; i++) s += Number(doce[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (s % 10)) % 10;
}
export const ean13Valido = (c) => /^\d{13}$/.test(c) && digitoVerificador(c.slice(0, 12)) === Number(c[12]);

/** Cadena de 95 módulos (1 = barra) de un EAN-13. */
export function modulosEAN13(codigo) {
  if (!ean13Valido(codigo)) throw new Error('EAN-13 no válido: ' + codigo);
  const par = PARIDAD[Number(codigo[0])];
  let m = '101';
  for (let i = 0; i < 6; i++) m += (par[i] === 'L' ? L : G)[Number(codigo[i + 1])];
  m += '01010';
  for (let i = 0; i < 6; i++) m += R[Number(codigo[i + 7])];
  return m + '101';
}

/** SVG del código: ancho de módulo en mm (0.33 mm es el estándar), alto de barras en mm. */
export function svgEAN13(codigo, { modulo = 0.33, alto = 14 } = {}) {
  const m = modulosEAN13(codigo);
  const margen = 9 * modulo; // zona de silencio
  const ancho = 95 * modulo + 2 * margen, texto = 3.2;
  let barras = '';
  for (let i = 0; i < m.length;) {
    if (m[i] === '0') { i++; continue; }
    let j = i; while (j < m.length && m[j] === '1') j++;
    // las barras de guarda (inicio, centro y fin) bajan un poco más
    const guarda = i < 3 || (i >= 45 && i < 50) || i >= 92;
    barras += `<rect x="${(margen + i * modulo).toFixed(3)}" y="0" width="${((j - i) * modulo).toFixed(3)}" height="${guarda ? alto + 1.2 : alto}"/>`;
    i = j;
  }
  const t = (x, s) => `<text x="${x.toFixed(3)}" y="${(alto + texto).toFixed(2)}" text-anchor="middle">${s}</text>`;
  const textos = t(margen - 4.5 * modulo, codigo[0]) + t(margen + 24 * modulo, codigo.slice(1, 7)) + t(margen + 71 * modulo, codigo.slice(7));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ancho.toFixed(3)} ${(alto + texto + 0.6).toFixed(2)}" width="${ancho.toFixed(2)}mm" height="${(alto + texto + 0.6).toFixed(2)}mm" fill="#000" font-family="Arial,Helvetica,sans-serif" font-size="2.9">${barras}${textos}</svg>`;
}

// ---------- Código único por botella: 16 dígitos en Code 128 (subset C) ----------
// Formato: cuenta (4) + sitio (2) + consecutivo (9) + verificador (1). Solo números (la pistola los teclea sin problema).
// El verificador es el mismo cálculo GS1 que usa la base (cp_codigo_unico): de derecha a izquierda, pesos 3, 1, 3, 1…

/** Dígito verificador GS1 (módulo 10) para cualquier cantidad de dígitos. */
export function verificadorMod10(digitos) {
  let s = 0;
  for (let i = digitos.length - 1, w = 3; i >= 0; i--, w = 4 - w) s += Number(digitos[i]) * w;
  return (10 - (s % 10)) % 10;
}
/** Arma el código de 16 dígitos. cuenta: 4 dígitos, sitio: 2 dígitos, n: consecutivo (1 a 999,999,999). */
export function codigoUnico(cuenta, sitio, n) {
  if (!/^\d{4}$/.test(cuenta)) throw new Error('La cuenta debe tener 4 dígitos');
  if (!/^\d{2}$/.test(sitio)) throw new Error('El sitio debe tener 2 dígitos');
  if (!(Number.isInteger(n) && n >= 1 && n <= 999999999)) throw new Error('Consecutivo fuera de rango');
  const base = cuenta + sitio + String(n).padStart(9, '0');
  return base + verificadorMod10(base);
}
export const codigoUnicoValido = (c) => /^\d{16}$/.test(c) && verificadorMod10(c.slice(0, 15)) === Number(c[15]);
/** Separa el código en sus partes (para mostrarlo). */
export const partesCodigo = (c) => ({ cuenta: c.slice(0, 4), sitio: c.slice(4, 6), consecutivo: Number(c.slice(6, 15)), verificador: c[15] });
/** Texto legible con espacios: 0001 01 000000004 3 */
export const codigoLegible = (c) => (/^\d{16}$/.test(c) ? `${c.slice(0, 4)} ${c.slice(4, 6)} ${c.slice(6, 15)} ${c[15]}` : c);

// Anchos (barra, espacio, barra, espacio, barra, espacio) de los valores 0 a 105 de Code 128, y el de paro.
export const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '
  + '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '
  + '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
  + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
  + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '
  + '114131 311141 411131 211412 211214 211232').split(' ');
export const C128_PARO = '2331112';
const anchosAModulos = (a) => [...a].map((w, i) => (i % 2 === 0 ? '1' : '0').repeat(Number(w))).join('');

/** Valores Code 128-C (inicio C, pares, verificador, sin el paro). Solo dígitos y longitud par. */
export function valoresCode128C(digitos) {
  if (!/^\d+$/.test(digitos) || digitos.length % 2) throw new Error('Code 128-C necesita una cantidad par de dígitos: ' + digitos);
  const v = [105];
  for (let i = 0; i < digitos.length; i += 2) v.push(Number(digitos.slice(i, i + 2)));
  v.push(v.reduce((s, x, i) => s + x * (i || 1), 0) % 103);
  return v;
}
/** Cadena de módulos (1 = barra) del Code 128-C: 11 por símbolo + 13 del paro. */
export function modulosCode128C(digitos) {
  return valoresCode128C(digitos).map((x) => anchosAModulos(C128[x])).join('') + anchosAModulos(C128_PARO);
}
/** Cuántos módulos mide el código (sin zonas de silencio). 16 dígitos = 123. */
export const modulosAncho128 = (nDigitos) => 11 * (nDigitos / 2 + 2) + 13;

/** SVG del Code 128-C con el número legible abajo (agrupado si es el código de 16 dígitos). */
export function svgCode128C(digitos, { modulo = 0.33, alto = 14 } = {}) {
  const m = modulosCode128C(digitos);
  const margen = 10 * modulo; // zona de silencio mínima de Code 128
  const ancho = m.length * modulo + 2 * margen, texto = 3.2;
  let barras = '';
  for (let i = 0; i < m.length;) {
    if (m[i] === '0') { i++; continue; }
    let j = i; while (j < m.length && m[j] === '1') j++;
    barras += `<rect x="${(margen + i * modulo).toFixed(3)}" y="0" width="${((j - i) * modulo).toFixed(3)}" height="${alto}"/>`;
    i = j;
  }
  const t = `<text x="${(ancho / 2).toFixed(3)}" y="${(alto + texto).toFixed(2)}" text-anchor="middle">${codigoLegible(digitos)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ancho.toFixed(3)} ${(alto + texto + 0.6).toFixed(2)}" width="${ancho.toFixed(2)}mm" height="${(alto + texto + 0.6).toFixed(2)}mm" fill="#000" font-family="Arial,Helvetica,sans-serif" font-size="2.9">${barras}${t}</svg>`;
}

/** Dibuja el código único de una botella: EAN-13 para los viejos de 13 dígitos, Code 128-C para el resto. */
export const svgCodigoBotella = (serie, op) => (ean13Valido(serie) ? svgEAN13(serie, op) : svgCode128C(serie, op));
/** Módulos de ancho (con zonas de silencio) para calcular el tamaño en la etiqueta. */
export const anchoModulosBotella = (serie) => (ean13Valido(serie) ? 113 : modulosAncho128(serie.length) + 20);
