// Conexión a Supabase: proyecto propio de Socaire (ref pggmxujnqazylkmankar, desde 2026-11-22; antes compartía socaire-pedidos).
// Las tablas del control de precios empiezan con cp_.
// La llave publicable es pública por diseño: los datos los protege la seguridad por fila (solo el dueño registrado).
export const SUPABASE_URL = 'https://pggmxujnqazylkmankar.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_bAH4RKpwnmCHfULnhQvrkg_L3ukD-Xe';

// Librerías (versiones fijas)
export const CDN = {
  supabase: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm',
  pdfjs: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs',
  pdfjsWorker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs',
  xlsx: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs',
  jspdf: 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js',
  autotable: 'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js',
  chart: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.6/dist/chart.umd.min.js',
};
