// Reportes en PDF (jsPDF + autotable) y PDF de la cotización.
import { jspdf } from './datos.js';
import { fmt } from './ui.js';
import { LOGO_PDF } from './logo-pdf.js';

const VINO = [102, 45, 145]; // morado de la marca (#662D91)
const GRIS = [90, 90, 90];
// Dibuja el logo de Grupo 10 Roduc con el ancho dado (mantiene la proporción) y regresa su alto.
function logo(doc, x, y, ancho) {
  const alto = ancho * LOGO_PDF.alto / LOGO_PDF.ancho;
  try { doc.addImage(LOGO_PDF.src, 'PNG', x, y, ancho, alto); } catch (e) { console.warn('No se pudo poner el logo en el PDF', e); }
  return alto;
}

/**
 * Reporte genérico en carta.
 * opciones: { titulo, sub, horizontal, resumen: [[etiqueta, valor]...], tablas: [{titulo, head:[...], body:[[...]], der:[índices numéricos], pie:[...]}], archivo }
 */
export async function reportePdf({ titulo, sub, horizontal = false, resumen = [], tablas = [], archivo, empresa }) {
  const JsPDF = await jspdf();
  const doc = new JsPDF({ orientation: horizontal ? 'landscape' : 'portrait', unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const M = 36;
  const altoLogo = logo(doc, M, 16, 96);
  const xT = M + 96 + 14;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...VINO);
  doc.text(titulo, xT, 40);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...GRIS);
  doc.text(`Generado ${fmt.fecha(new Date().toISOString().slice(0, 10))} ${new Date().toTimeString().slice(0, 5)}`, xT, 54);
  let y = 16 + altoLogo + 14;
  if (sub) { doc.text(doc.splitTextToSize(sub, W - 2 * M), M, y); y += 14 * Math.ceil(doc.getTextWidth(sub) / (W - 2 * M)); }
  if (resumen.length) {
    doc.autoTable({
      startY: y, margin: { left: M, right: M }, theme: 'plain', styles: { fontSize: 9, cellPadding: 2.5 },
      body: resumen.map(([k, v]) => [k, v]), columnStyles: { 0: { textColor: GRIS }, 1: { fontStyle: 'bold', halign: 'right', cellWidth: 140 } },
      tableWidth: Math.min(380, W - 2 * M),
    });
    y = doc.lastAutoTable.finalY + 14;
  }
  for (const t of tablas) {
    if (y > doc.internal.pageSize.getHeight() - 90) { doc.addPage(); y = 44; }
    if (t.titulo) { doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(30, 30, 30); doc.text(t.titulo, M, y); y += 6; }
    const colStyles = {};
    for (const i of t.der || []) colStyles[i] = { halign: 'right' };
    doc.autoTable({
      startY: y, margin: { left: M, right: M }, head: [t.head], body: t.body, foot: t.pie ? [t.pie] : undefined,
      styles: { fontSize: horizontal ? 7.5 : 8, cellPadding: 3, overflow: 'linebreak' },
      headStyles: { fillColor: VINO, textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: [238, 235, 243], textColor: 20, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [249, 248, 251] }, columnStyles: colStyles, showFoot: 'lastPage',
    });
    y = doc.lastAutoTable.finalY + 18;
  }
  const n = doc.internal.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(...GRIS);
    doc.text(`Página ${i} de ${n}`, W - M, doc.internal.pageSize.getHeight() - 18, { align: 'right' });
  }
  doc.save(archivo || titulo.replace(/\s+/g, '_') + '.pdf');
}

// PDF de la cotización (carta, una página)
export async function cotizacionPdf(cot, lineas, totales, cfg, modo = 'descargar') {
  const JsPDF = await jspdf();
  const doc = new JsPDF({ unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth(), M = 40;
  doc.setFillColor(...VINO); doc.rect(0, 0, W, 6, 'F');
  const altoLogo = logo(doc, M, 18, 150);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...GRIS);
  doc.text(`${cfg.subtitulo || ''}${cfg.atiende ? '  ·  Atiende: ' + cfg.atiende : ''}`, M, 18 + altoLogo + 14);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(30, 30, 30);
  doc.text('COTIZACIÓN', W - M, 46, { align: 'right' });
  doc.setFontSize(11); doc.setTextColor(...VINO);
  doc.text(cot.folio || '(sin folio)', W - M, 63, { align: 'right' });

  const vence = new Date(cot.fecha + 'T00:00:00');
  vence.setDate(vence.getDate() + Number(cot.vigencia_dias || 0));
  const venceISO = `${vence.getFullYear()}-${String(vence.getMonth() + 1).padStart(2, '0')}-${String(vence.getDate()).padStart(2, '0')}`;
  const bloque = (et, val, x, y, w) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...GRIS); doc.text(et, x, y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(20, 20, 20);
    doc.text(doc.splitTextToSize(val || '—', w), x, y + 13);
  };
  const y0 = 18 + altoLogo + 42;
  bloque('CLIENTE', cot.cliente, M, y0, 220);
  bloque('TELÉFONO / CORREO', cot.contacto, M + 240, y0, 160);
  bloque('FECHA', fmt.fecha(cot.fecha), W - M - 110, y0, 110);
  bloque('ENTREGA / DIRECCIÓN', cot.entrega, M, y0 + 40, 220);
  bloque('FORMA DE PAGO', cot.forma_pago, M + 240, y0 + 40, 160);
  bloque('VÁLIDA HASTA', fmt.fecha(venceISO), W - M - 110, y0 + 40, 110);

  doc.autoTable({
    startY: y0 + 78, margin: { left: M, right: M },
    head: [['#', 'Producto', 'Marca', 'Cant.', 'Precio unit.\n(sin IVA)', 'Dscto.', 'Importe']],
    body: lineas.map((l, i) => [i + 1, l.producto, l.marca || '', fmt.cant(l.cantidad), fmt.money(l.precio), l.descuento ? fmt.pct(l.descuento, 0) : '', fmt.money(l.importe)]),
    styles: { fontSize: 8.5, cellPadding: 4 },
    headStyles: { fillColor: VINO, textColor: 255 },
    columnStyles: { 0: { cellWidth: 20 }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
    alternateRowStyles: { fillColor: [249, 248, 251] },
  });
  let y = doc.lastAutoTable.finalY + 10;
  const botellas = lineas.reduce((s, l) => s + (Number(l.cantidad) || 0), 0);
  doc.setFontSize(9); doc.setTextColor(...GRIS); doc.text(`Total de botellas: ${fmt.cant(botellas)}`, M, y + 12);
  const fila = (et, v, negrita) => {
    doc.setFont('helvetica', negrita ? 'bold' : 'normal'); doc.setFontSize(negrita ? 11 : 9.5); doc.setTextColor(20, 20, 20);
    doc.text(et, W - M - 150, y + 12); doc.text(v, W - M, y + 12, { align: 'right' }); y += negrita ? 18 : 15;
  };
  fila('Subtotal', fmt.money(totales.subtotal));
  fila(cot.sumar_iva ? `IVA (${fmt.pct(cot.iva_tasa, 0)})` : 'IVA no incluido', fmt.money(totales.iva));
  doc.setDrawColor(...VINO); doc.line(W - M - 150, y + 2, W - M, y + 2); y += 4;
  fila('TOTAL (MXN)', fmt.money(totales.total), true);

  y += 20;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...VINO); doc.text('NOTAS Y CONDICIONES', M, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(60, 60, 60);
  const notas = [cot.notas, cfg.cot_notas].filter(Boolean).join('\n\n');
  doc.text(doc.splitTextToSize(notas, W - 2 * M), M, y + 13);
  doc.setFont('helvetica', 'italic'); doc.setFontSize(10); doc.setTextColor(...VINO);
  doc.text('Gracias por su preferencia', W / 2, doc.internal.pageSize.getHeight() - 36, { align: 'center' });

  const nombre = `Cotizacion_${cot.folio || 'borrador'}.pdf`;
  if (modo === 'imprimir') {
    doc.autoPrint();
    window.open(doc.output('bloburl'), '_blank');
  } else doc.save(nombre);
}
