// Código de barras EAN-13 dibujado como SVG (sin librerías). Lo lee cualquier pistola 1D.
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
