// Interpreta una lista pegada (WhatsApp, correo, Excel, PDF copiado) y la empata con el catálogo de productos.
// Sin dependencias de pantalla. Uso: interpretarLista(texto, productos) → renglones para revisar antes de guardar.
//
// Cada renglón: { linea, texto, cantidad, precio, sku, confianza, alternativas, avisos }
//   confianza: 'seguro' | 'probable' | 'dudoso' | 'sin'   (sin = no se encontró producto)

export const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'con', 'en', 'un', 'una', 'por', 'para', 'pzas', 'pza', 'pz', 'piezas', 'pieza', 'botella', 'botellas', 'bot', 'caja', 'cajas', 'ml', 'cl', 'lt', 'lts', 'litro', 'litros', 'anos', 'ano', 'x', 'precio', 'cantidad', 'cant', 'unidades']);
const ENCABEZADOS = /^(producto|descripcion|articulo|sku|cantidad|cant|precio|pedido|lista|total|subtotal|importe|nombre|cliente|fecha|folio)(\s|$|:)/;
const UNIDAD = '(?:pzas?|pz|piezas?|botellas?|bot\\.?|uds?|unidades|cajas?|cjs?)';

const aNumero = (s) => {
  const n = Number(String(s).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** Quita viñetas y numeración de lista ("-", "•", "1.", "2)") al inicio. */
function sinVinetas(l) {
  return l.replace(/^\s*[-–—•*·▪●○►>]+\s*/, '').replace(/^\s*\d{1,3}\s*[.)]\s+(?=\S)/, '').trim();
}

/** Saca el precio ($950, $1,250.50, @950) y regresa [precio, textoSinPrecio]. */
function sacarPrecio(t) {
  let precio = null;
  const quita = (re) => {
    const m = re.exec(t);
    if (m) { precio = aNumero(m[1]); t = (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').trim(); return true; }
    return false;
  };
  // "$950", "$ 1,250.50", "@ 950", "a $950 c/u", "(950)" no se toma: es ambiguo
  if (!quita(/\$\s*([\d.,]*\d)(?:\s*(?:c\/u|cu|c\/pza|mxn|pesos|\+\s*iva))?/i)) quita(/@\s*([\d.,]*\d)/);
  return [precio, t];
}

/**
 * Saca la cantidad. Orden de confianza:
 *  1. marcas claras: "3x", "x3", "3 pzas", "cant: 3", "cantidad 3"
 *  2. un número entero al inicio ("3 Glenfiddich 12") o al final tras separador ("Glenfiddich 12 - 3", "Glenfiddich 12, 3")
 * Sin cantidad: 1 y se avisa.
 */
function sacarCantidad(t) {
  const q = (m, i = 1) => { const n = aNumero(m[i]); return n; };
  let m;
  const cortar = (m) => (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').trim();
  if ((m = /\b(?:cant(?:idad)?|qty)\s*[:=]?\s*(\d+(?:\.\d+)?)\b/i.exec(t))) return [q(m), cortar(m), true];
  if ((m = new RegExp('(?:^|\\s)(\\d+(?:\\.\\d+)?)\\s*' + UNIDAD + '(?=\\s|$|[.,;])', 'i').exec(t))) return [q(m), cortar(m), true];
  if ((m = /^(\d+)\s*[x×]\s+(?=\S)/i.exec(t))) return [q(m), t.slice(m[0].length).trim(), true];
  if ((m = /(?:^|\s)[x×]\s*(\d+)\s*$/i.exec(t))) return [q(m), t.slice(0, m.index).trim(), true];
  if ((m = /(?:^|\s)(\d+)\s*[x×]\s*$/i.exec(t))) return [q(m), t.slice(0, m.index).trim(), true];
  if ((m = /^(\d+)\s+(?=[A-Za-zÁÉÍÓÚÑáéíóúñ])/.exec(t))) return [q(m), t.slice(m[0].length).trim(), true]; // "3 Glenfiddich": lo más común
  if ((m = /\s[-–—:,;|]\s*(\d+)\s*$/.exec(t))) return [q(m), t.slice(0, m.index).trim(), false];
  if ((m = /\t\s*(\d+)\s*$/.exec(t))) return [q(m), t.slice(0, m.index).trim(), false];
  return [1, t, null];
}

// "3 litros" / "1.5 lt" se leen como 3000 / 1500 (el catálogo trae ml)
const litrosAMl = (t) => t.replace(/(\d+(?:[.,]\d+)?)\s*(?:lts?|litros?|l)\b/g, (m, n) => String(Math.round(parseFloat(n.replace(',', '.')) * 1000)));
const tokens = (t) => litrosAMl(norm(t)).replace(/[^a-z0-9ñ\s.]/g, ' ').replace(/\.(?!\d)/g, ' ').split(/\s+/).filter(Boolean);
const significativos = (t) => tokens(t).filter((x) => !PALABRAS_VACIAS.has(x));

/** Parecido (0–1) entre lo que dice la línea y un producto. Los números (12, 18, 750) deben coincidir. */
function parecido(qTok, p, indice) {
  const pTok = indice.get(p.sku);
  if (!pTok.size || !qTok.length) return 0;
  let acierto = 0;
  for (const w of qTok) {
    if (pTok.has(w)) acierto += 1;
    else if (w.length >= 4 && [...pTok].some((x) => x.length >= 4 && (x.startsWith(w) || w.startsWith(x)))) acierto += 0.8;
  }
  const dice = (2 * acierto) / (qTok.length + pTok.size);
  const cobertura = acierto / qTok.length; // cuánto de lo escrito se explica con el producto
  let puntos = 0.55 * cobertura + 0.45 * dice;
  // un número escrito que el producto no tiene (Glenfiddich 18 contra Glenfiddich 12) descarta casi seguro
  const numQ = qTok.filter((w) => /^\d+$/.test(w) && Number(w) < 500);
  for (const n of numQ) if (!pTok.has(n)) puntos *= 0.45;
  // una palabra distintiva del producto (Macallan 12 y 18) que no aparece resta
  const pd = p.palabra_distintiva ? norm(p.palabra_distintiva).trim() : '';
  if (pd && !qTok.includes(pd) && !norm(qTok.join(' ')).includes(pd)) puntos *= 0.85;
  return Math.min(puntos, 1);
}

function indiceProductos(productos) {
  const idx = new Map();
  for (const p of productos) {
    idx.set(p.sku, new Set(significativos([p.producto, p.marca || '', p.palabra_distintiva || ''].join(' '))));
  }
  return idx;
}

/** Busca el producto de un texto: por SKU exacto, por código del proveedor o por nombre. */
export function empatarProducto(texto, productos, indice = indiceProductos(productos)) {
  const limpio = String(texto || '').trim();
  if (!limpio) return { sku: null, confianza: 'sin', alternativas: [], puntos: 0 };
  const n = norm(limpio).replace(/\s+/g, '');
  const porSku = productos.find((p) => norm(p.sku).replace(/\s+/g, '') === n);
  if (porSku) return { sku: porSku.sku, confianza: 'seguro', alternativas: [], puntos: 1 };
  const toks = norm(limpio).split(/\s+/);
  const skuEnTexto = toks.length > 1 && productos.find((p) => toks.includes(norm(p.sku)));
  if (skuEnTexto) return { sku: skuEnTexto.sku, confianza: 'seguro', alternativas: [], puntos: 0.95 };

  const q = significativos(limpio);
  const puntuados = productos.map((p) => ({ sku: p.sku, s: parecido(q, p, indice) })).filter((x) => x.s > 0.2).sort((a, b) => b.s - a.s);
  if (!puntuados.length) return { sku: null, confianza: 'sin', alternativas: [], puntos: 0 };
  const [a, b] = puntuados;
  const alternativas = puntuados.slice(0, 4).map((x) => x.sku);
  const empate = b && a.s - b.s < 0.06;
  let confianza = a.s >= 0.8 ? 'seguro' : a.s >= 0.55 ? 'probable' : 'dudoso';
  if (empate && confianza === 'seguro') confianza = 'probable';
  if (empate && a.s < 0.8) confianza = 'dudoso';
  if (a.s < 0.4) return { sku: null, confianza: 'sin', alternativas, puntos: a.s };
  return { sku: a.sku, confianza, alternativas, puntos: a.s };
}

/**
 * Lista de precios: un número al final sin "$" ("Glenfiddich 12  950.00", "Aperol - 389", "Hendricks: 1,250").
 * Se toma como precio si trae decimales, comas de miles o va tras un separador; si va pegado al nombre
 * ("Glenfiddich 12 950"), solo cuando sin él el nombre empata mejor con el catálogo.
 */
function sacarPrecioFinal(t, productos, indice) {
  const m = /^(.*?\S)\s*([-–—:,;|=]|\s)\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+[.,]\d{2}|\d+)\s*(?:mxn|pesos|c\/u)?\s*$/i.exec(t);
  if (!m) return [null, t];
  const [, resto, sep, num] = m;
  const formato = /[.,]/.test(num) || /[-–—:,;|=]/.test(sep);
  const valor = aNumero(num.includes(',') && !/,\d{3}\b/.test(num) ? num.replace(',', '.') : num);
  if (valor === null) return [null, t];
  if (!formato) {
    const entero = empatarProducto(t, productos, indice), sinNumero = empatarProducto(resto, productos, indice);
    if (!(sinNumero.sku && sinNumero.puntos > (entero.sku ? entero.puntos : 0))) return [null, t];
  }
  return [valor, resto.replace(/[-–—:,;|=]+\s*$/, '').trim()];
}

/** Parte el texto pegado en líneas útiles (ignora vacías, encabezados y líneas sin letras). */
export function lineasUtiles(texto) {
  return String(texto || '').split(/\r?\n/).map((l) => l.replace(/ /g, ' ')).map((l, i) => ({ n: i + 1, t: sinVinetas(l.trim()) }))
    .filter((l) => l.t && /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(l.t) && !ENCABEZADOS.test(norm(l.t)));
}

/**
 * Interpreta el texto. opciones.sumarRepetidos (true): si el mismo producto sale en dos líneas, se suman.
 * opciones.modo = 'precios' (Captura del día): lo que importa es el precio, no la cantidad. Un número al final
 * sin "$" se lee como precio, la cantidad es opcional (sin aviso si falta) y los repetidos no se suman: queda el último precio.
 * Regresa { renglones, ignoradas } (ignoradas = líneas que parecen encabezado o saludo y no se tomaron).
 */
export function interpretarLista(texto, productos, opciones = {}) {
  const precios = opciones.modo === 'precios';
  const sumarRepetidos = precios ? false : opciones.sumarRepetidos !== false;
  const indice = indiceProductos(productos);
  const renglones = [];
  const ignoradas = [];
  for (const { n, t: crudo } of lineasUtiles(texto)) {
    // Excel / tabla copiada: columnas separadas por tabulador
    let linea = crudo.includes('\t') ? crudo.split('\t').map((c) => c.trim()).filter(Boolean).join('  ') : crudo;
    let precio = null, cantidad, explicita;
    const cols = crudo.includes('\t') ? crudo.split('\t').map((c) => c.trim()).filter((c) => c !== '') : null;
    if (cols && cols.length >= 2) {
      // columnas: la que tiene letras es el producto; las numéricas, cantidad (entera) y precio (con $ o decimales / la mayor)
      const texto1 = cols.filter((c) => /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(c) && !/^\$?[\d.,\s]+$/.test(c));
      const nums = cols.filter((c) => /^\$?\s*[\d.,]+$/.test(c));
      linea = texto1.join(' ');
      const enteros = nums.filter((c) => !c.includes('$') && /^\d+$/.test(c.trim()));
      const dinero = nums.filter((c) => c.includes('$') || /\d[.,]\d{2}$/.test(c.trim()));
      if (enteros.length) { cantidad = aNumero(enteros[0]); explicita = true; }
      if (dinero.length) precio = aNumero(dinero[dinero.length - 1]);
      // Lista de precios en columnas: sin "$" ni decimales, el último número es el precio y la cantidad (si hay) el primero
      if (precios && precio === null && enteros.length) {
        precio = aNumero(enteros[enteros.length - 1]);
        if (enteros.length >= 2) { cantidad = aNumero(enteros[0]); explicita = true; } else { cantidad = undefined; }
      }
      if (cantidad === undefined) {
        if (precios) { cantidad = 1; explicita = null; } else [cantidad, linea, explicita] = sacarCantidad(linea);
      }
    } else {
      [precio, linea] = sacarPrecio(linea);
      if (precios && precio === null) [precio, linea] = sacarPrecioFinal(linea, productos, indice);
      const antes = linea;
      [cantidad, linea, explicita] = sacarCantidad(linea);
      // En una lista de precios la cantidad es opcional: si quitar ese número empeora el empate ("1800 Reposado"), era parte del nombre
      if (precios && explicita !== null && linea !== antes) {
        const con = empatarProducto(antes, productos, indice), sin = empatarProducto(linea, productos, indice);
        if (con.sku && con.puntos >= (sin.sku ? sin.puntos : 0)) { cantidad = 1; linea = antes; explicita = null; }
      }
      // "Aperol 9" / "Don Julio Blanco 3": número al final sin separador. Puede ser parte del nombre ("Glenfiddich 12") o la cantidad:
      // se queda con la lectura que mejor empata con el catálogo (si empatan, el número es del nombre).
      if (explicita === null && !precios) {
        const m = /^(.*\S)\s+(\d{1,4})\s*$/.exec(linea);
        if (m) {
          const entero = empatarProducto(linea, productos, indice), sinNumero = empatarProducto(m[1], productos, indice);
          if (sinNumero.sku && sinNumero.puntos > (entero.sku ? entero.puntos : 0)) { cantidad = Number(m[2]); linea = m[1]; explicita = false; }
        }
      }
    }
    linea = linea.replace(/[-–—:,;|]+\s*$/, '').replace(/^\s*[-–—:,;|]+/, '').trim();
    if (!linea) { ignoradas.push({ n, texto: crudo }); continue; }
    const e = empatarProducto(linea, productos, indice);
    // Charla ("Buenas tardes, me mandas:"): ni producto, ni cantidad, ni precio → no es un renglón
    if (e.confianza === 'sin' && explicita === null && precio === null) { ignoradas.push({ n, texto: crudo }); continue; }
    const avisos = [];
    if (precios) { if (precio === null || !(precio > 0)) avisos.push('No encontré el precio: escríbelo.'); }
    else if (explicita === null) avisos.push('No encontré la cantidad: puse 1.');
    else if (explicita === false) avisos.push('Tomé ese número como cantidad: revísalo.');
    if (!(cantidad > 0)) { avisos.push('La cantidad no es válida.'); cantidad = 1; }
    renglones.push({ linea: n, texto: crudo, buscado: linea, cantidad, precio: precio !== null && precio >= 0 ? precio : null, sku: e.sku, confianza: e.confianza, alternativas: e.alternativas, avisos });
  }
  if (!sumarRepetidos) return { renglones, ignoradas };
  const vistos = new Map();
  const unidos = [];
  for (const r of renglones) {
    if (r.sku && vistos.has(r.sku)) {
      const x = vistos.get(r.sku);
      x.cantidad += r.cantidad;
      if (x.precio === null && r.precio !== null) x.precio = r.precio;
      x.avisos.push(`Se sumó la línea ${r.linea}, que repetía este producto.`);
    } else { unidos.push(r); if (r.sku) vistos.set(r.sku, r); }
  }
  return { renglones: unidos, ignoradas };
}
