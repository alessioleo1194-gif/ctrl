import { testoPdf } from './documento-dati.js';
import { ore1, giornoDi, dataIt, intervalloSettimana } from './ore-persona.js';

/**
 * PDF del Production Schedule con jsPDF + jspdf-autotable, copiati in app/vendor
 * (versioni bloccate, nessun CDN). Si caricano solo quando serve un PDF.
 */
const LIBRERIE = ['/vendor/jspdf-4.2.1.umd.min.js', '/vendor/jspdf-autotable-5.0.9.min.js'];
let caricamento = null;

function script(src) {
  return new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => ko(new Error('libreria PDF non disponibile (sei offline?)'));
    document.head.append(s);
  });
}

function carica() {
  if (!caricamento) {
    caricamento = LIBRERIE.reduce((p, src) => p.then(() => script(src)), Promise.resolve())
      .then(() => { if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('libreria PDF non caricata'); return window.jspdf.jsPDF; })
      .catch(e => { caricamento = null; throw e; });
  }
  return caricamento;
}

// Colori del documento (come il modello di Alessio): blu scuro per titoli e intestazioni
const BLU = [31, 56, 94];
const GRIGIO = [90, 98, 110];
const LINEA = [60, 66, 76];

const AZZURRO = [221, 229, 241];

/** Crea il PDF di un documento (plan o materiali) e lo scarica. Restituisce il documento jsPDF (usato dai test). */
export async function creaPdf(d, nome, opz = {}) {
  const jsPDF = await carica();
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  pdf.setProperties({ title: testoPdf(d.titolo + ' · ' + d.nomeEvento), creator: 'CTRL' });
  const M = 15;
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  let y = M + 5;

  pdf.setFont('helvetica', 'bold').setFontSize(22).setTextColor(...BLU);
  pdf.text(testoPdf(d.titolo), M, y);
  y += 9;

  pdf.setFontSize(10).setTextColor(20, 20, 20);
  d.intestazione.forEach(([k, v]) => {
    const etichetta = testoPdf(k + ': ');
    pdf.setFont('helvetica', 'bold');
    const lw = pdf.getTextWidth(etichetta);
    pdf.text(etichetta, M, y);
    pdf.setFont('helvetica', 'normal');
    const righe = pdf.splitTextToSize(testoPdf(v), W - 2 * M - lw);
    pdf.text(righe, M + lw, y);
    y += 5.2 * righe.length;
  });
  y += 3;

  const stile = {
    theme: 'grid', margin: { left: M, right: M, bottom: M + 6 },
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 1.8, textColor: [20, 20, 20], lineColor: LINEA, lineWidth: 0.2, valign: 'top', overflow: 'linebreak' },
    headStyles: { fillColor: BLU, textColor: [255, 255, 255], fontStyle: 'bold' }
  };
  const titolo = (t, dim = 13) => {
    if (y > H - 40) { pdf.addPage(); y = M + 5; }
    pdf.setFont('helvetica', 'bold').setFontSize(dim).setTextColor(...BLU);
    pdf.text(testoPdf(t), M, y);
    y += 3;
  };
  const vuoto = (t) => {
    pdf.setFont('helvetica', 'italic').setFontSize(9).setTextColor(...GRIGIO);
    y += 4; pdf.text(testoPdf(t), M, y); y += 6;
  };
  const banda = (nome, colonne) => [{ content: testoPdf(nome.toUpperCase()), colSpan: colonne, styles: { fillColor: AZZURRO, textColor: BLU, fontStyle: 'bold' } }];

  if (d.tipo === 'plan') {
    if (d.crew.length) {
      titolo(d.crewTitolo);
      pdf.autoTable({ ...stile, startY: y, head: [d.colCrew.map(testoPdf)], body: d.crew.map(r => r.map(testoPdf)) });
      y = pdf.lastAutoTable.finalY + 7;
    }
    titolo(d.scheduleTitolo);
    d.giorni.forEach(g => {
      if (g.titolo) { y += 4; titolo(g.titolo, 11); }
      if (!g.sezioni.length) { vuoto(d.T.vuoto); return; }
      const body = [];
      g.sezioni.forEach(s => { body.push(banda(s.nome, 4)); s.righe.forEach(r => body.push(r.map(testoPdf))); });
      pdf.autoTable({
        ...stile, startY: y + 1, head: [d.colSchedule.map(testoPdf)], body,
        columnStyles: { 0: { cellWidth: 30, fontStyle: 'bold' }, 1: { cellWidth: 44 }, 2: { cellWidth: 34 } }
      });
      y = pdf.lastAutoTable.finalY + 6;
    });
  } else {
    if (!d.sezioni.length) vuoto(d.T.vuotoM);
    d.sezioni.forEach(s => {
      if (y > H - 50) { pdf.addPage(); y = M + 5; }
      titolo(s.nome);
      pdf.autoTable({
        ...stile, startY: y + 1, head: [(s.colonne || d.colonne).map(testoPdf)], body: s.righe.map(r => r.map(testoPdf)),
        columnStyles: { 0: { cellWidth: 80 }, 1: { cellWidth: 20, halign: 'right' } }
      });
      y = pdf.lastAutoTable.finalY + 7;
    });
  }

  const n = pdf.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i);
    pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GRIGIO);
    pdf.text(testoPdf(d.aggiornato), M, H - 8);
    pdf.text(testoPdf(`${d.T.pagina} ${i} ${d.T.di} ${n}`), W - M, H - 8, { align: 'right' });
  }
  if (opz.scarica !== false) pdf.save(nome);
  return pdf;
}

/** PDF del documento come base64 (per archiviarlo sul server), senza scaricarlo. */
export async function pdfBase64(d) {
  const pdf = await creaPdf(d, '', { scarica: false });
  const b = new Uint8Array(pdf.output('arraybuffer'));
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * PDF delle ore di una persona (stesso stile dei piani di produzione): numeri in alto, ore per settimana, dettaglio per settimana.
 * d: { persona, periodoTesto, generato, righe, settimane, totali } (da preparaOre) · opz: sezioni e colonne scelte.
 */
export async function creaPdfOre(d, nome, opz, opzPdf = {}) {
  const jsPDF = await carica();
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  pdf.setProperties({ title: testoPdf(`Ore di lavoro · ${d.persona} · ${d.periodoTesto}`), creator: 'CTRL' });
  const M = 15;
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const UTILE = W - 2 * M;
  let y = M + 5;

  pdf.setFont('helvetica', 'bold').setFontSize(22).setTextColor(...BLU);
  pdf.text(testoPdf('Riepilogo ore di lavoro'), M, y);
  y += 9;
  pdf.setFontSize(10).setTextColor(20, 20, 20);
  [['Tecnico', d.persona], ['Periodo', d.periodoTesto], ['Criterio', 'ore pianificate dal load-in al load-out; un load-out dopo mezzanotte appartiene alla giornata di inizio'], ['Generato il', d.generato]].forEach(([k, v]) => {
    const etichetta = testoPdf(k + ': ');
    pdf.setFont('helvetica', 'bold');
    const lw = pdf.getTextWidth(etichetta);
    pdf.text(etichetta, M, y);
    pdf.setFont('helvetica', 'normal');
    const righe = pdf.splitTextToSize(testoPdf(v), UTILE - lw);
    pdf.text(righe, M + lw, y);
    y += 5.2 * righe.length;
  });
  y += 3;

  const stile = {
    theme: 'grid', margin: { left: M, right: M, bottom: M + 6 },
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 1.8, textColor: [20, 20, 20], lineColor: LINEA, lineWidth: 0.2, valign: 'top', overflow: 'linebreak' },
    headStyles: { fillColor: BLU, textColor: [255, 255, 255], fontStyle: 'bold' }
  };
  const titolo = (t) => {
    if (y > H - 40) { pdf.addPage(); y = M + 5; }
    pdf.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...BLU);
    pdf.text(testoPdf(t), M, y);
    y += 3;
  };
  const tot = (contenuto, extra = {}) => ({ content: testoPdf(contenuto), styles: { fillColor: AZZURRO, textColor: BLU, fontStyle: 'bold', ...extra } });
  const t = d.totali;

  if (opz.riepilogo) {
    const celle = [[ore1(t.ore), 'ORE TOTALI'], [String(t.giornate), 'GIORNI LAVORATIVI'], [ore1(t.mediaGiorno), 'MEDIA ORE / GIORNO'], [ore1(t.mediaSettimana), 'MEDIA ORE / SETTIMANA']];
    const cw = UTILE / 4;
    pdf.setDrawColor(...LINEA).setLineWidth(0.2);
    celle.forEach(([valore, etichetta], i) => {
      const x = M + i * cw;
      pdf.setFillColor(...AZZURRO).rect(x, y, cw, 19, 'FD');
      pdf.setFont('helvetica', 'bold').setFontSize(18).setTextColor(...BLU);
      pdf.text(testoPdf(valore), x + cw / 2, y + 10, { align: 'center' });
      pdf.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(20, 20, 20);
      pdf.text(testoPdf(etichetta), x + cw / 2, y + 16, { align: 'center' });
    });
    y += 19 + 6;
  }

  if (opz.settimane) {
    const sett = d.settimane.filter(s => s.ore > 0);
    titolo('Ore per settimana');
    pdf.autoTable({
      ...stile, startY: y + 1, head: [[testoPdf('Settimana'), testoPdf('Dal - al'), { content: testoPdf('Giornate'), styles: { halign: 'right' } }, { content: testoPdf('Ore'), styles: { halign: 'right' } }]],
      body: [
        ...sett.map(s => [`Sett. ${s.n}`, intervalloSettimana(s.lunedi, s.domenica), String(s.giornate), ore1(s.ore)].map(testoPdf)),
        [tot('TOTALE'), tot(''), tot(String(t.giornate), { halign: 'right' }), tot(ore1(t.ore), { halign: 'right' })]
      ],
      columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } }
    });
    y = pdf.lastAutoTable.finalY + 7;
  }

  if (opz.dettaglio) {
    titolo('Dettaglio giornate');
    const colonne = [['Data', 21], ['Giorno', 19], ['Evento', 0]];
    if (opz.luogo) colonne.push(['Luogo', 32]);
    colonne.push(['Load-in', 18], ['Load-out', 21], ['Ore', 15]);
    if (opz.note) colonne.push(['Note', 30]);
    colonne[2][1] = UTILE - colonne.reduce((a, c) => a + c[1], 0);
    const idx = (n) => colonne.findIndex(c => c[0] === n);
    const columnStyles = {};
    colonne.forEach((c, i) => { columnStyles[i] = { cellWidth: c[1] }; });
    columnStyles[idx('Load-in')].halign = 'center'; columnStyles[idx('Load-out')].halign = 'center'; columnStyles[idx('Ore')].halign = 'right';
    const body = [];
    d.settimane.forEach(s => {
      const g = s.ore > 0 ? `${s.giornate} ${s.giornate === 1 ? 'giornata' : 'giornate'} - ${ore1(s.ore)} ore` : 'orario non impostato';
      body.push([{ content: testoPdf(`SETTIMANA ${s.n} - ${intervalloSettimana(s.lunedi, s.domenica)} - ${g}`.toUpperCase()), colSpan: colonne.length, styles: { fillColor: AZZURRO, textColor: BLU, fontStyle: 'bold', halign: 'left' } }]);
      s.righe.forEach(r => {
        body.push(colonne.map(([n]) => {
          switch (n) {
            case 'Data': return dataIt(r.data);
            case 'Giorno': return giornoDi(r.data);
            case 'Evento': return r.evento;
            case 'Luogo': return r.location || '-';
            case 'Load-in': return r.ora_inizio || '-';
            case 'Load-out': return r.ora_fine ? r.ora_fine + (r.dopo_mezzanotte ? ' (+1)' : '') : '-';
            case 'Ore': return r.durata_min ? ore1(r.durata_min / 60) : '-';
            default: return r.nota || '';
          }
        }).map(testoPdf));
      });
    });
    body.push([{ ...tot('TOTALE'), colSpan: colonne.length - 1 }, tot(ore1(t.ore), { halign: 'right' })]);
    pdf.autoTable({ ...stile, startY: y + 1, head: [colonne.map(c => ({ content: testoPdf(c[0]), styles: { halign: columnStyles[colonne.indexOf(c)].halign || 'left' } }))], body, columnStyles });
    y = pdf.lastAutoTable.finalY + 4;
    pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GRIGIO);
    const nota = pdf.splitTextToSize(testoPdf('(+1) = il load-out è dopo la mezzanotte, nel giorno successivo. "-" = orario non impostato in CTRL: la giornata è elencata ma non conta nelle ore.'), UTILE);
    if (y > H - 24) { pdf.addPage(); y = M + 5; }
    pdf.text(nota, M, y);
  }

  const n = pdf.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i);
    pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GRIGIO);
    pdf.text(testoPdf(`${d.persona} - ore di lavoro ${d.periodoTesto} - CTRL`), M, H - 8);
    pdf.text(testoPdf(`Pagina ${i} di ${n}`), W - M, H - 8, { align: 'right' });
  }
  if (opzPdf.scarica !== false) pdf.save(nome);
  return pdf;
}
