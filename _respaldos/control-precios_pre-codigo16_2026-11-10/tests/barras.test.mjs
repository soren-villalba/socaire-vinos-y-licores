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
