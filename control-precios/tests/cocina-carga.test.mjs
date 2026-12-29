// Todo módulo que Cocina usa al abrir debe estar en la lista modulepreload de index.html; si falta uno, vuelve a cargarse en cadena.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const base = new URL('../cocina/', import.meta.url), pagina = readFileSync(new URL('index.html', base), 'utf8');
const listados = new Set([...pagina.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => new URL(m[1], base).href));
const vistos = new Set(), pendientes = [new URL('js/app.js', base).href, new URL('js/datos.js', base).href];
while (pendientes.length) {
  const u = pendientes.pop(); if (vistos.has(u)) continue; vistos.add(u);
  if (!u.startsWith('file:') || u.includes('/lib/')) continue;
  for (const m of readFileSync(new URL(u), 'utf8').matchAll(/^(?:import|export)\b[^;]*?from '([^']+)'/gm)) pendientes.push(new URL(m[1], u).href);
}
assert.deepEqual([...vistos].filter((u) => !listados.has(u)), [], 'faltan en index.html');
assert.deepEqual([...listados].filter((u) => !vistos.has(u)), [], 'sobran en index.html');
console.log('cocina-carga: ok');
