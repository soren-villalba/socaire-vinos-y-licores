// Arma instalador/instalar.sql con la base inicial, todas las migraciones en su orden y el cierre.
// Uso: node instalador/armar.mjs            (lo escribe)
//      node instalador/armar.mjs --revisar  (falla si instalar.sql no está al día)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const aqui = new URL('./', import.meta.url), mig = new URL('../migraciones/', import.meta.url);

// El orden en que se aplicaron. Migración nueva = agregarla al final; si falta una, esto se detiene.
const ORDEN = [
  '2026-11-10_codigo_unico_16_digitos', '2026-11-10_bitacora_por_botella', '2026-11-10_salida_con_etiquetas', '2026-11-10_A4_respaldo_deshacer_merma',
  '2026-11-17_traspasos_ubicaciones_1_tablas', '2026-11-17_traspasos_ubicaciones_2_salida_y_restaurar', '2026-11-17_traspasos_3_botellas_y_deshacer_baja',
  '2026-11-22_control_por_peso', '2026-12-28_items_y_recetas_wansoft', '2026-12-29_cocina', '2026-12-29_cocina_carga_rapida',
  '2026-12-29_usuarios', '2026-12-29_usuarios_barra_roles', '2026-12-29_usuarios_tres_permisos', '2026-12-31_clientes', '2026-12-31_sudo',
  '2026-12-31_respaldo_completo', '2026-12-31_aviso_de_pago', '2026-12-31_configuracion_de_barra', '2026-12-31_altas_solo_control_de_precios',
  '2027-01-02_guia_de_productos', '2027-01-02_pesar_solo_peso',
].map((n) => n + '.sql');
const hay = readdirSync(mig).filter((f) => f.endsWith('.sql'));
const sobran = hay.filter((f) => !ORDEN.includes(f)), faltan = ORDEN.filter((f) => !hay.includes(f));
if (sobran.length || faltan.length) { console.error('Revisa ORDEN en armar.mjs.', { sin_orden: sobran, no_existen: faltan }); process.exit(1); }

const leer = (base, f) => readFileSync(new URL(f, base), 'utf8').replace(/\r\n/g, '\n').trim();
const parte = (t, sql) => `\n-- ########## ${t} ##########\n${sql}\n`;
const sql = [leer(aqui, '00_inicio.sql') + '\n', parte('base inicial de Barra', leer(aqui, '01_base_barra.sql')),
  ...ORDEN.map((f) => parte(f, leer(mig, f))), parte('cierre', leer(aqui, '99_cierre.sql'))].join('');
const destino = new URL('instalar.sql', aqui);
if (process.argv.includes('--revisar')) {
  const actual = readFileSync(destino, 'utf8').replace(/\r\n/g, '\n');
  if (actual !== sql) { console.error('instalar.sql no está al día: corre node instalador/armar.mjs'); process.exit(1); }
  console.log('ok: instalar.sql está al día');
} else { writeFileSync(destino, sql); console.log(`instalar.sql: ${Math.round(sql.length / 1024)} KB`); }
