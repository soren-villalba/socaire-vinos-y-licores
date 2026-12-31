// Shot y tolerancia de cada barra. Uso: node control-precios/tests/config-barra.test.mjs
import assert from 'node:assert/strict';
import { cfgDeBarra, cfgDeCliente } from '../js/ubicaciones.js';
const config = { shot_ml: 44, peso_tolerancia: 0.05, margen: 0.1 };
const u = (id, cliente_id, shot_ml, extra = {}) => ({ id, cliente_id, shot_ml, peso_tolerancia: 0.1, ...extra });
const db = { config, ubicaciones: [u(1, 1, 40, { principal: true }), u(2, 2, 30, { activa: false }), u(3, 2, 35)] };
assert.equal(cfgDeBarra(db, 3).shot_ml, 35); assert.equal(cfgDeBarra(db, 3).margen, 0.1);
assert.equal(cfgDeBarra(db, null).shot_ml, 40); // sin ubicación = la principal
assert.equal(cfgDeCliente(db, 2).shot_ml, 35); // la primera activa del cliente
assert.equal(cfgDeBarra({ config, ubicaciones: [{ id: 1, principal: true }] }, 1), config); // sin la migración, los generales
assert.equal(cfgDeBarra({ config }, null), config);
console.log('ok: configuración de barra');
