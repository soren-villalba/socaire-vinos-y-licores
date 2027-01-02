import test from 'node:test';
import assert from 'node:assert/strict';
import { calcAlta, calcPesaje, baseDe, taraReferencia, shotsPorBotella, densidadDe, resumenBotellas, DENSIDADES_REF } from '../js/peso.js';

// Ejemplo del mapa: tequila 750 ml, 720 g de líquido (densidad 0.96), botella llena 1,100 g, 16 shots de 45 g.
const mapa = { ml: 750, densidad: 0.96, pesoLlenoG: 1100, shotMl: 46.875, sellada: true };

test('mapa: tara = 1,100 − 720 = 380 g y 45 g por shot', () => {
  const a = calcAlta(mapa);
  assert.equal(a.ok, true);
  assert.equal(a.liquido_g, 720);
  assert.equal(a.tara_g, 380);
  assert.equal(a.gramos_shot, 45);
  assert.equal(a.shots, 16);
});

test('mapa: 4 shots vendidos → teórico 540 g; pesando 920 g cuadra', () => {
  const b = { id: 1, ...calcAlta(mapa) };
  const p = calcPesaje({ botella: b, baseG: baseDe(b, []), pesoBrutoG: 920, shotsVendidos: 4 });
  assert.equal(p.teorico_g, 540);
  assert.equal(p.real_g, 540);
  assert.equal(p.diferencia_g, 0);
  assert.equal(p.resultado, 'Cuadra');
  assert.equal(p.shots_teoricos, 12);
});

test('falta líquido fuera de tolerancia = merma; sobra = sobrante; dentro de 5% = cuadra', () => {
  const b = { id: 1, ...calcAlta(mapa) }; // tolerancia 5% de 720 = 36 g
  const merma = calcPesaje({ botella: b, baseG: 720, pesoBrutoG: 920 - 90, shotsVendidos: 4 });
  assert.equal(merma.resultado, 'Merma');
  assert.equal(merma.diferencia_g, -90);
  assert.equal(merma.shots_diferencia, -2);
  assert.equal(calcPesaje({ botella: b, baseG: 720, pesoBrutoG: 920 + 45, shotsVendidos: 4 }).resultado, 'Sobrante');
  assert.equal(calcPesaje({ botella: b, baseG: 720, pesoBrutoG: 920 - 30, shotsVendidos: 4 }).resultado, 'Cuadra');
  assert.equal(calcPesaje({ botella: b, baseG: 720, pesoBrutoG: 920 - 30, shotsVendidos: 4, tolerancia: 0.02 }).resultado, 'Merma');
});

test('por defecto 17 shots de 44 ml en 750 ml; el tamaño se puede cambiar', () => {
  assert.equal(shotsPorBotella(750), 17);
  assert.equal(shotsPorBotella(1000), 22);
  assert.equal(shotsPorBotella(750, 60), 12);
  const a = calcAlta({ ml: 750, densidad: 0.95, pesoLlenoG: 1100, sellada: true });
  assert.equal(a.shots, 17);
  assert.equal(a.gramos_shot, 41.8);
});

test('nunca se acepta una botella abierta', () => {
  const a = calcAlta({ ...mapa, sellada: false });
  assert.equal(a.ok, false);
  assert.match(a.errores[0], /abierta/);
  assert.equal(calcAlta({ ...mapa, sellada: undefined }).ok, false);
});

test('rechaza una botella sin vidrio suficiente (no está llena) y una que no coincide con otras del mismo SKU', () => {
  assert.equal(calcAlta({ ...mapa, pesoLlenoG: 740 }).ok, false);
  const r = calcAlta({ ...mapa, pesoLlenoG: 1100 - 60, taraRef: 380 }); // le faltan 60 g: abierta o incompleta
  assert.equal(r.ok, false);
  assert.match(r.errores[0], /abierta o incompleta/);
  assert.equal(calcAlta({ ...mapa, pesoLlenoG: 1110, taraRef: 380 }).ok, true); // 10 g de variación del vidrio: normal
});

test('el siguiente pesaje parte del real del anterior, no del lleno', () => {
  const b = { id: 7, liquido_g: 720 };
  assert.equal(baseDe(b, []), 720);
  assert.equal(baseDe(b, [{ id: 1, botella_id: 7, real_g: 540 }, { id: 3, botella_id: 7, real_g: 450 }, { id: 2, botella_id: 9, real_g: 1 }]), 450);
});

test('errores de captura en el pesaje', () => {
  const b = { id: 1, ...calcAlta(mapa) };
  assert.equal(calcPesaje({ botella: b, baseG: 720, pesoBrutoG: null, shotsVendidos: 1 }).ok, false);
  assert.equal(calcPesaje({ botella: b, baseG: 720, pesoBrutoG: 900, shotsVendidos: null }).ok, false);
  assert.equal(calcPesaje({ botella: b, baseG: 720, pesoBrutoG: 200, shotsVendidos: 0 }).ok, false); // menos que el vidrio
  assert.equal(calcPesaje({ botella: b, baseG: 720, pesoBrutoG: 380, shotsVendidos: 30 }).ok, false); // más shots de los que caben
});

test('tara de referencia, densidad por categoría y resumen', () => {
  assert.equal(taraReferencia([{ id: 1, sku: 'A', tara_g: 380 }, { id: 2, sku: 'A', tara_g: 390 }, { id: 3, sku: 'B', tara_g: 500 }], 'A'), 385);
  assert.equal(taraReferencia([], 'A'), null);
  const cats = [{ categoria: 'Tequila', densidad: '0.95' }, { categoria: 'Otro', densidad: null }];
  assert.equal(densidadDe({ categoria: 'Tequila' }, cats), 0.95);
  assert.equal(densidadDe({ categoria: 'Otro' }, cats), null);
  assert.ok(Object.values(DENSIDADES_REF).every((d) => d > 0.9 && d < 1.2));
  const [r] = resumenBotellas([{ id: 1, liquido_g: 720, gramos_shot: 45 }], [{ id: 1, botella_id: 1, real_g: 450, diferencia_g: -90, resultado: 'Merma' }]);
  assert.equal(r.queda_g, 450);
  assert.equal(r.shots_quedan, 10);
  assert.equal(r.merma_shots, -2);
});

import { skuNuevo, pareceCodigoBarras, validarProductoNuevo } from '../js/peso.js';

test('producto nuevo: SKU PESO- consecutivo', () => {
  assert.equal(skuNuevo([]), 'PESO-0001');
  assert.equal(skuNuevo([{ sku: 'TEQ-1' }, { sku: 'PESO-0007' }, { sku: 'peso-0003' }]), 'PESO-0008');
});

test('producto nuevo: código de barras vs nombre', () => {
  assert.equal(pareceCodigoBarras('7501035010000'), true);
  assert.equal(pareceCodigoBarras('Don Julio 70'), false);
  assert.equal(pareceCodigoBarras('1234'), false);
});

test('producto nuevo: validaciones', () => {
  const ok = { producto: 'Don Julio 70', categoria: 'Tequila', ml: 700, densidad: 0.95 };
  assert.deepEqual(validarProductoNuevo(ok, []), []);
  assert.equal(validarProductoNuevo({ ...ok, producto: 'x' }).length, 1);
  assert.equal(validarProductoNuevo({ ...ok, ml: null }).length, 1);
  assert.equal(validarProductoNuevo({ ...ok, densidad: null }).length, 1);
  assert.equal(validarProductoNuevo(ok, [{ sku: 'A1', producto: 'don julio 70', presentacion_ml: 700 }]).length, 1);
  assert.deepEqual(validarProductoNuevo(ok, [{ sku: 'A1', producto: 'Don Julio 70', presentacion_ml: 750 }]), []);
});

test('parecidos: avisa antes de duplicar un producto', async () => {
  const { parecidos } = await import('../js/peso.js');
  const cat = [{ sku: 'A', producto: 'TEQUILA DON JULIO 70 1000 ML', presentacion_ml: 1000 }, { sku: 'B', producto: 'Don Julio 70', presentacion_ml: 700 }, { sku: 'C', producto: 'DON JULIO BLANCO 750 ML', presentacion_ml: 750 }, { sku: 'D', producto: "HENDRICK'S 750 ML", presentacion_ml: 750 }];
  assert.deepEqual(parecidos({ producto: 'Tequila Don Julio 70', ml: 700 }, cat).map((p) => p.sku), ['B', 'A']); // primero el de los mismos ml
  assert.deepEqual(parecidos({ producto: 'Hendricks', ml: 750 }, cat).map((p) => p.sku), ['D']);
  assert.deepEqual(parecidos({ producto: 'Tequila', ml: 750 }, cat), []); // solo la categoría no alcanza
  assert.deepEqual(parecidos({ sku: 'D', producto: 'Hendricks', ml: 750 }, cat), []);
});
