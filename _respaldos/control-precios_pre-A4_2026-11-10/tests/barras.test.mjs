import test from 'node:test';
import assert from 'node:assert/strict';
import { digitoVerificador, ean13Valido, modulosEAN13, svgEAN13 } from '../js/barras.js';

// Decodificador independiente (tablas estándar GS1) para comprobar que lo dibujado se lee de vuelta.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((s) => s.replace(/[01]/g, (c) => (c === '0' ? '1' : '0')));
const G = L.map((s) => [...s].reverse().join('').replace(/[01]/g, (c) => (c === '0' ? '1' : '0')).split('').reverse().join('')).map((_, i) => [...R[i]].reverse().join(''));
const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
function decodificar(m) {
  let izq = '', par = '';
  for (let i = 0; i < 6; i++) {
    const s = m.slice(3 + i * 7, 10 + i * 7);
    const l = L.indexOf(s), g = G.indexOf(s);
    if (l >= 0) { izq += l; par += 'L'; } else { izq += g; par += 'G'; }
  }
  let der = '';
  for (let i = 0; i < 6; i++) der += R.indexOf(m.slice(50 + i * 7, 57 + i * 7));
  return PAR.indexOf(par) + izq + der;
}

test('dígito verificador coincide con la función SQL cp_ean13_interno', () => {
  assert.equal(digitoVerificador('290000000001'), 8); // 2900000000018
  assert.equal(digitoVerificador('290000123456'), 6); // 2900001234566
});
test('EAN-13 reales válidos (botella 1800 Reposado)', () => {
  assert.ok(ean13Valido('7501035013032'));
  assert.ok(!ean13Valido('7501035013033'));
  assert.ok(!ean13Valido('123'));
});
test('95 módulos con guardas correctas', () => {
  const m = modulosEAN13('7501035013032');
  assert.equal(m.length, 95);
  assert.equal(m.slice(0, 3), '101');
  assert.equal(m.slice(45, 50), '01010');
  assert.equal(m.slice(92), '101');
});
test('lo dibujado se decodifica de vuelta al mismo código', () => {
  for (const c of ['7501035013032', '2900000000018', '2900001234566', '4006381333931', '5012345678900']) assert.equal(decodificar(modulosEAN13(c)), c);
});
test('svg se genera', () => {
  assert.match(svgEAN13('2900000000018'), /^<svg[\s\S]+<\/svg>$/);
});

// ---------- Code 128-C y código único de 16 dígitos ----------
import { verificadorMod10, codigoUnico, codigoUnicoValido, partesCodigo, codigoLegible, C128, C128_PARO, modulosCode128C, svgCode128C, svgCodigoBotella, anchoModulosBotella } from '../js/barras.js';

// Decodificador independiente: corta la cadena en símbolos de 11 módulos, mide anchos y los busca en la tabla.
function anchos(m) { const r = []; for (let i = 0; i < m.length;) { let j = i; while (j < m.length && m[j] === m[i]) j++; r.push(j - i); i = j; } return r.join(''); }
function decodificar128C(m) {
  assert.equal(m.slice(-13), '1100011101011', 'patrón de paro');
  const cuerpo = m.slice(0, -13);
  assert.equal(cuerpo.length % 11, 0);
  const vals = [];
  for (let i = 0; i < cuerpo.length; i += 11) {
    const v = C128.indexOf(anchos(cuerpo.slice(i, i + 11)));
    assert.ok(v >= 0, 'símbolo desconocido');
    vals.push(v);
  }
  assert.equal(vals[0], 105, 'inicio C');
  const chk = vals.pop();
  assert.equal(vals.reduce((s, x, i) => s + x * (i || 1), 0) % 103, chk, 'verificador de Code 128');
  return vals.slice(1).map((v) => String(v).padStart(2, '0')).join('');
}

test('tabla Code 128: 106 símbolos de 11 módulos, 3 barras y 3 espacios, todos distintos; paro de 13', () => {
  assert.equal(C128.length, 106);
  for (const a of C128) { assert.equal(a.length, 6); assert.equal([...a].reduce((s, x) => s + Number(x), 0), 11); }
  assert.equal(new Set(C128).size, 106);
  assert.equal([...C128_PARO].reduce((s, x) => s + Number(x), 0), 13);
  // Valores de referencia del estándar
  assert.equal(C128[0], '212222'); assert.equal(C128[99], '113141'); assert.equal(C128[105], '211232');
});
test('verificador GS1 coincide con EAN-13 y con la función SQL cp_codigo_unico', () => {
  assert.equal(verificadorMod10('750103501303'), 2); // mismo resultado que EAN-13
  assert.equal(verificadorMod10('290000000001'), digitoVerificador('290000000001'));
  assert.equal(codigoUnico('0001', '01', 1), '0001010000000015');
  assert.equal(codigoUnico('0001', '01', 4), '0001010000000046');
  assert.equal(codigoUnico('1234', '56', 999999999), '1234569999999990');
});
test('código de 16 dígitos: validación, partes y texto legible', () => {
  const c = codigoUnico('0001', '01', 4);
  assert.ok(codigoUnicoValido(c));
  assert.ok(!codigoUnicoValido(c.slice(0, 15) + ((Number(c[15]) + 1) % 10)));
  assert.ok(!codigoUnicoValido('2900000000049'));
  assert.deepEqual(partesCodigo(c), { cuenta: '0001', sitio: '01', consecutivo: 4, verificador: '6' });
  assert.equal(codigoLegible(c), '0001 01 000000004 6');
  assert.throws(() => codigoUnico('1', '01', 1));
  assert.throws(() => codigoUnico('0001', '1', 1));
  assert.throws(() => codigoUnico('0001', '01', 0));
  assert.throws(() => codigoUnico('0001', '01', 1e9));
});
test('Code 128-C: lo dibujado se decodifica de vuelta al mismo número (123 módulos para 16 dígitos)', () => {
  for (const c of [codigoUnico('0001', '01', 1), codigoUnico('0001', '01', 4), codigoUnico('9999', '99', 999999999), '0000000000000000', '12']) {
    const m = modulosCode128C(c);
    if (c.length === 16) assert.equal(m.length, 123);
    assert.equal(m[0], '1'); assert.equal(m.at(-1), '1');
    assert.equal(decodificar128C(m), c);
  }
  assert.throws(() => modulosCode128C('123'));
  assert.throws(() => modulosCode128C('12a4'));
});
test('svg de la botella: EAN-13 para códigos viejos y Code 128 para los nuevos', () => {
  assert.match(svgCode128C(codigoUnico('0001', '01', 4)), /^<svg[\s\S]+0001 01 000000004 6[\s\S]+<\/svg>$/);
  assert.equal(svgCodigoBotella('2900000000049'), svgEAN13('2900000000049'));
  assert.equal(svgCodigoBotella('0001010000000046'), svgCode128C('0001010000000046'));
  assert.equal(anchoModulosBotella('0001010000000046'), 143);
  assert.equal(anchoModulosBotella('2900000000049'), 113);
});
