// Servidor estático local para probar control-precios (sin datos simulados: usa Supabase real).
// Uso: node serve.mjs <carpeta> <puerto>
import { createServer } from 'http';
import { readFile, stat } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const raiz = path.resolve(process.argv[2] || '.');
const puerto = Number(process.argv[3] || 5173);
const tipos = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.pdf': 'application/pdf',
};

createServer(async (req, res) => {
  try {
    let ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // Datos del modo demo: viven junto a este servidor (.claude/), fuera de la carpeta que se publica.
    let archivo = ruta === '/__demo.json' ? path.join(path.dirname(fileURLToPath(import.meta.url)), '__demo.json') : path.join(raiz, ruta);
    if (ruta !== '/__demo.json' && !archivo.startsWith(raiz)) { res.writeHead(403); return res.end(); }
    if ((await stat(archivo).catch(() => null))?.isDirectory()) archivo = path.join(archivo, 'index.html');
    const datos = await readFile(archivo);
    res.writeHead(200, { 'Content-Type': tipos[path.extname(archivo).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(datos);
  } catch {
    res.writeHead(404); res.end('No encontrado');
  }
}).listen(puerto, () => console.log(`Sirviendo ${raiz} en http://localhost:${puerto}`));
