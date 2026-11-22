// Lector del PDF del proveedor (pedido o lista de precios).
// Lee el texto con su posición y arma las filas: Artículo, Nombre, U.med., Unidades, Precio, Descto., Importe.
// Además toma el folio (Pedido), la fecha, el subtotal para cuadrar y si dice "POR SURTIR".

const RE_MONEY = /^\$?\s*-?[\d,]*\d\.\d{2}$/;
const RE_UNIDADES = /^-?[\d,]*\d(\.\d+)?$/;
const RE_FECHA = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const RE_SKU = /^[A-Z0-9][A-Z0-9&\-._\/]{3,}$/i;

export const aNumero = (s) => {
  if (s === null || s === undefined) return null;
  const t = String(s).replace(/[$,\s]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

function fechaISO(s) {
  const m = RE_FECHA.exec(s.trim());
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

// tokens: [{page, x, y, str}] con y creciendo hacia abajo
export function agruparLineas(tokens, tol = 2.5) {
  const out = [];
  const porPagina = new Map();
  for (const t of tokens) {
    if (!t.str || !t.str.trim()) continue;
    if (!porPagina.has(t.page)) porPagina.set(t.page, []);
    porPagina.get(t.page).push({ ...t, str: t.str.trim() });
  }
  for (const [page, ts] of [...porPagina.entries()].sort((a, b) => a[0] - b[0])) {
    ts.sort((a, b) => a.y - b.y || a.x - b.x);
    let cur = null;
    for (const t of ts) {
      if (cur && Math.abs(t.y - cur.y) <= tol) cur.tokens.push(t);
      else {
        cur = { page, y: t.y, tokens: [t] };
        out.push(cur);
      }
    }
    for (const l of out) if (l.page === page) l.tokens.sort((a, b) => a.x - b.x);
  }
  return out;
}

// Algunos PDF juntan varias palabras en un solo texto; lo partimos sin perder la posición aproximada.
function separar(tokens) {
  const r = [];
  for (const t of tokens) {
    const partes = t.str.split(/\s+/).filter(Boolean);
    if (partes.length === 1) { r.push(t); continue; }
    const ancho = t.w || partes.join(' ').length * 4.5;
    const porChar = ancho / t.str.length;
    let off = 0;
    for (const p of partes) {
      const idx = t.str.indexOf(p, off);
      r.push({ ...t, str: p, x: t.x + idx * porChar });
      off = idx + p.length;
    }
  }
  return r.sort((a, b) => a.x - b.x);
}

export function parsearPedido(tokens) {
  const lineas = agruparLineas(tokens).map((l) => ({ ...l, tokens: separar(l.tokens) }));
  const todos = lineas.flatMap((l) => l.tokens.map((t) => ({ ...t, y: l.y })));

  // Encabezado de la tabla: posición de U.med. (fin del nombre)
  let umedX = 270;
  const enc = lineas.find((l) => l.tokens.some((t) => /^unidades$/i.test(t.str)) && l.tokens.some((t) => /^importe$/i.test(t.str)));
  if (enc) {
    const u = enc.tokens.find((t) => /^u\.?\s*med/i.test(t.str));
    if (u) umedX = u.x - 6;
  }

  // Folio y fecha: el valor más cercano debajo de la etiqueta
  const debajoDe = (re, valido) => {
    const et = todos.find((t) => re.test(t.str));
    if (!et) return null;
    const cands = todos.filter((t) => t.page === et.page && t.y > et.y && t.y - et.y < 45 && Math.abs(t.x - et.x) < 70 && valido(t.str));
    cands.sort((a, b) => (a.y - et.y) + Math.abs(a.x - et.x) - ((b.y - et.y) + Math.abs(b.x - et.x)));
    return cands[0] ? cands[0].str : null;
  };
  const folio = debajoDe(/^pedido$/i, (s) => /\d/.test(s) && !RE_FECHA.test(s));
  const fechaTxt = debajoDe(/^fecha$/i, (s) => RE_FECHA.test(s)) || (todos.find((t) => RE_FECHA.test(t.str)) || {}).str || null;

  // Subtotal: la cantidad en la misma línea que "Subtotal"
  let subtotal = null;
  const lSub = lineas.find((l) => l.tokens.some((t) => /^subtotal$/i.test(t.str)));
  if (lSub) {
    const m = lSub.tokens.filter((t) => RE_MONEY.test(t.str)).pop();
    if (m) subtotal = aNumero(m.str);
  }
  const porSurtir = lineas.some((l) => /POR\s+SURTIR/i.test(l.tokens.map((t) => t.str).join(' ')));

  // Filas de productos
  const filas = [];
  let ultima = null;
  for (const l of lineas) {
    const ts = l.tokens;
    const primero = ts[0];
    const montos = ts.filter((t) => t.x > umedX && RE_MONEY.test(t.str) && t.str.includes('$'));
    const nums = ts.filter((t) => t.x > umedX && RE_UNIDADES.test(t.str) && !t.str.includes('$'));
    const esFila = primero && RE_SKU.test(primero.str) && /\d/.test(primero.str) && montos.length >= 1 && nums.length >= 1;
    if (esFila) {
      const nombre = ts.filter((t) => t !== primero && t.x < umedX).map((t) => t.str).join(' ');
      const umed = ts.filter((t) => t.x >= umedX && !RE_MONEY.test(t.str) && !RE_UNIDADES.test(t.str)).map((t) => t.str).join(' ');
      let precio = null, descto = null, importe = null;
      const vals = montos.map((t) => aNumero(t.str));
      if (vals.length >= 3) [precio, descto, importe] = vals.slice(-3);
      else if (vals.length === 2) [precio, importe] = vals;
      else precio = vals[0];
      const fila = { articulo: primero.str, nombre, umed, unidades: aNumero(nums[0].str), precio, descto, importe, page: l.page, y: l.y };
      filas.push(fila);
      ultima = fila;
      continue;
    }
    // Renglón que continúa el nombre del producto anterior (nombre largo partido en dos)
    const soloNombre = ts.length && ts.every((t) => t.x >= (primero ? 60 : 0) && t.x < umedX) && !ts.some((t) => RE_MONEY.test(t.str));
    if (ultima && l.page === ultima.page && soloNombre && l.y - ultima.y > 0 && l.y - ultima.y < 11 && primero.x > 60) {
      ultima.nombre += ' ' + ts.map((t) => t.str).join(' ');
      ultima.y = l.y;
      continue;
    }
    ultima = null;
  }
  const suma = filas.reduce((s, f) => s + (f.importe ?? (f.unidades ?? 0) * (f.precio ?? 0)), 0);
  return {
    folio,
    fecha: fechaTxt ? fechaISO(fechaTxt) : null,
    subtotal,
    porSurtir,
    filas: filas.map(({ page, y, ...f }) => f),
    sumaImportes: Math.round(suma * 100) / 100,
  };
}

// Lectura en el navegador con pdf.js
export async function leerPdfProveedor(file, pdfjsLib) {
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjsLib.getDocument({ data }).promise;
  const tokens = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4];
      const h = it.height || Math.abs(it.transform[3]) || 8;
      const y = vp.height - it.transform[5] - h; // parte de arriba del texto, y hacia abajo
      tokens.push({ page: i, x, y, w: it.width, str: it.str });
    }
  }
  if (!tokens.length) throw new Error('El PDF no tiene texto (parece imagen escaneada). Pide al proveedor el PDF original.');
  return parsearPedido(tokens);
}
