import { costruisciXlsx, serialeData } from './xlsx.js';

/**
 * Ore di una persona (solo Owner): calcoli puri e file Excel. Il PDF sta in pdf.js.
 * Le ore sono quelle pianificate (load-in → load-out) lette dal Staff Work Report: un load-out dopo mezzanotte
 * appartiene alla giornata di inizio. Una giornata senza orario si può elencare, ma non conta nelle ore.
 * Le settimane vanno da lunedì a domenica (numerazione ISO, la stessa di Excel WEEKNUM(data;21)).
 */

const GIORNI = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const MESI_BREVI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

const dt = (iso) => new Date(iso + 'T12:00:00Z');
const iso = (d) => d.toISOString().slice(0, 10);

export const giornoDi = (data) => GIORNI[dt(data).getUTCDay()];
export const dataIt = (data) => data.slice(8, 10) + '/' + data.slice(5, 7) + '/' + data.slice(0, 4);
export const dataBreve = (data) => Number(data.slice(8, 10)) + ' ' + MESI_BREVI[Number(data.slice(5, 7)) - 1];
export function sommaGiorni(data, n) { const d = dt(data); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
export function lunedi(data) { return sommaGiorni(data, -((dt(data).getUTCDay() + 6) % 7)); }

/** Numero della settimana ISO (lo stesso di Excel WEEKNUM(data;21)). */
export function settimanaIso(data) {
  const giovedi = dt(sommaGiorni(lunedi(data), 3));
  const y = giovedi.getUTCFullYear();
  const primoGiovedi = dt(sommaGiorni(lunedi(y + '-01-04'), 3));
  return 1 + Math.round((giovedi - primoGiovedi) / 604800000);
}

/** Ore con una cifra decimale e la virgola: 15,5 · 6,0 */
export const ore1 = (n) => (Math.round((Number(n) || 0) * 10) / 10).toFixed(1).replace('.', ',');
const ore2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** "5 nov - 11 nov" oppure "9-15 nov" (stesso mese). */
export function intervalloSettimana(lun, dom) {
  return lun.slice(0, 7) === dom.slice(0, 7)
    ? `${Number(lun.slice(8))}-${dataBreve(dom)}`
    : `${dataBreve(lun)} - ${dataBreve(dom)}`;
}

export function testoPeriodo(p) {
  if (p.da || p.a) return `${p.da ? dataIt(p.da) : '…'} – ${p.a ? dataIt(p.a) : '…'}`;
  if (p.anno && p.mese) return `${MESI[Number(p.mese) - 1]} ${p.anno}`;
  return p.anno || 'Tutto lo storico';
}

/**
 * righe: righe di report.righe (annullate escluse). scelte: Set con gli `id` delle giornate da inserire.
 * Restituisce le righe scelte in ordine di data, le settimane (lunedì-domenica) e i totali.
 */
export function preparaOre(righe, scelte) {
  const sel = righe.filter(r => scelte.has(r.id))
    .sort((a, b) => (a.data + (a.ora_inizio || '')).localeCompare(b.data + (b.ora_inizio || '')) || a.evento.localeCompare(b.evento, 'it'));
  const conOre = (r) => r.durata_min !== null && r.durata_min !== undefined && r.durata_min > 0;
  const per = new Map();
  for (const r of sel) {
    const lun = lunedi(r.data);
    if (!per.has(lun)) per.set(lun, { lunedi: lun, domenica: sommaGiorni(lun, 6), n: settimanaIso(lun), righe: [], minuti: 0, date: new Set() });
    const s = per.get(lun);
    s.righe.push(r);
    if (conOre(r)) { s.minuti += r.durata_min; s.date.add(r.data); }
  }
  const settimane = [...per.values()].sort((a, b) => a.lunedi.localeCompare(b.lunedi))
    .map(s => ({ lunedi: s.lunedi, domenica: s.domenica, n: s.n, righe: s.righe, ore: s.minuti / 60, giornate: s.date.size }));
  const minuti = sel.filter(conOre).reduce((a, r) => a + r.durata_min, 0);
  const giornate = new Set(sel.filter(conOre).map(r => r.data)).size;
  const settimaneConOre = settimane.filter(s => s.ore > 0).length;
  return {
    righe: sel, settimane,
    totali: {
      ore: minuti / 60, giornate, senzaOrario: sel.filter(r => !conOre(r)).length,
      mediaGiorno: giornate ? minuti / 60 / giornate : 0,
      mediaSettimana: settimaneConOre ? minuti / 60 / settimaneConOre : 0
    }
  };
}

/** ORE_Alessio_Leo_Novembre_2026.pdf · solo lettere, cifre, punto, trattino e trattino basso. */
export function nomeFileOre(persona, periodo, estensione) {
  const pulisci = (s) => String(s || '').normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
  let p;
  if (periodo.da || periodo.a) p = [periodo.da || 'inizio', periodo.a || 'oggi'].join('_');
  else if (periodo.anno && periodo.mese) p = MESI[Number(periodo.mese) - 1] + '_' + periodo.anno;
  else p = periodo.anno || 'Tutto';
  return ['ORE', pulisci(persona) || 'Tecnico', p].join('_') + '.' + estensione;
}

export const OPZIONI_PREDEFINITE = { riepilogo: true, settimane: true, dettaglio: true, luogo: true, note: false };

/**
 * d: { persona, periodoTesto, generato, righe, settimane, totali } (da preparaOre), opz: sezioni e colonne scelte.
 * Fogli: RIEPILOGO (numeri in alto e ore per settimana) e DETTAGLIO (una riga per giornata).
 * Con il dettaglio incluso le ore sono formule: se si cambia un orario, tutto si aggiorna.
 */
export function costruisciOreXlsx(d, opz) {
  const t = (v, s) => ({ v: String(v), t: 's', ...(s ? { s } : {}) });
  const fogli = [];
  const conFormule = !!opz.dettaglio;
  const n = d.righe.length;

  // ---- DETTAGLIO ----
  const col = [['data', 'Data', 12], ['giorno', 'Giorno', 12], ['sett', 'Settimana', 11], ['evento', 'Evento', 44]];
  if (opz.luogo) col.push(['luogo', 'Luogo', 30]);
  col.push(['in', 'Load-in', 10], ['out', 'Load-out', 10], ['ore', 'Ore', 9]);
  if (opz.note) col.push(['note', 'Note', 30]);
  const L = (k) => String.fromCharCode(65 + col.findIndex(c => c[0] === k));
  const R = (k) => `DETTAGLIO!$${L(k)}$2:$${L(k)}$${n + 1}`;
  if (opz.dettaglio) {
    const righe = [col.map(c => t(c[1], 'intestazione'))];
    d.righe.forEach((r, i) => {
      const x = i + 2, durata = r.durata_min ? r.durata_min / 60 : 0;
      righe.push(col.map(([k]) => {
        switch (k) {
          case 'data': return { v: r.data, t: 'd', s: 'data' };
          case 'giorno': return t(giornoDi(r.data));
          case 'sett': return { f: `WEEKNUM(${L('data')}${x},21)`, v: settimanaIso(r.data), s: 'intero' };
          case 'evento': return t(r.evento);
          case 'luogo': return r.location ? t(r.location) : null;
          case 'in': return r.ora_inizio ? { v: r.ora_inizio, t: 't', s: 'ora' } : null;
          case 'out': return r.ora_fine ? { v: r.ora_fine, t: 't', s: 'ora' } : null;
          case 'ore': return { f: `IF(OR(${L('in')}${x}="",${L('out')}${x}=""),0,IF(${L('out')}${x}<=${L('in')}${x},${L('out')}${x}+1-${L('in')}${x},${L('out')}${x}-${L('in')}${x})*24)`, v: ore2(durata), s: 'ore' };
          default: return r.nota ? t(r.nota) : null;
        }
      }));
    });
    righe.push(col.map(([k], i) => k === 'ore'
      ? { f: `SUM(${L('ore')}2:${L('ore')}${n + 1})`, v: ore2(d.totali.ore), s: 'totale_ore' }
      : (i === 0 ? t('TOTALE', 'totale') : { v: '', t: 's', s: 'totale' })));
    righe.push([]);
    righe.push([t('Load-out a 00:00 o dopo = dopo la mezzanotte, nel giorno successivo. Giornata senza orario: elencata ma non conta nelle ore.', 'grigio')]);
    fogli.push({ nome: 'DETTAGLIO', righe, filtro: false, larghezze: col.map(c => c[2]) });
  }

  // ---- RIEPILOGO ----
  if (opz.riepilogo || opz.settimane) {
    const righe = [
      [t('Riepilogo ore di lavoro', 'intestazione'), t('', 'intestazione'), t('', 'intestazione'), t('', 'intestazione')],
      [t('Tecnico', 'grigio'), t(d.persona)], [t('Periodo', 'grigio'), t(d.periodoTesto)],
      [t('Criterio', 'grigio'), t('ore pianificate (load-in → load-out)')], [t('Generato il', 'grigio'), t(d.generato)], []
    ];
    const sett = d.settimane.filter(s => s.ore > 0);
    let rigaOre = 0, idxMedia = -1;
    if (opz.riepilogo) {
      righe.push([t('Voce', 'intestazione'), t('Valore', 'intestazione')]);
      rigaOre = righe.length + 1;
      const durata = R('ore'), data = R('data');
      const giorniF = `SUMPRODUCT((${durata}>0)/(COUNTIFS(${data},${data},${durata},">0")+(${durata}<=0)))`;
      const tab0 = righe.length + 1;       // riga Excel della prima voce
      righe.push([t('Ore totali'), conFormule ? { f: `SUM(${durata})`, v: ore2(d.totali.ore), s: 'ore' } : { v: ore2(d.totali.ore), s: 'ore' }]);
      righe.push([t('Giorni lavorativi'), conFormule ? { f: giorniF, v: d.totali.giornate, s: 'intero' } : { v: d.totali.giornate, s: 'intero' }]);
      righe.push([t('Media ore / giorno'), conFormule ? { f: `IF(B${tab0 + 1}=0,0,B${tab0}/B${tab0 + 1})`, v: ore2(d.totali.mediaGiorno), s: 'ore' } : { v: ore2(d.totali.mediaGiorno), s: 'ore' }]);
      righe.push([t('Media ore / settimana'), { v: ore2(d.totali.mediaSettimana), s: 'ore' }]);   // sistemata sotto se c'è la tabella
      righe.push([]);
      idxMedia = righe.length - 2;         // riga (0-based) con la media settimanale
    }
    if (opz.settimane) {
      righe.push([t('Ore per settimana', 'grigio')]);
      righe.push([t('Settimana', 'intestazione'), t('Dal - al', 'intestazione'), t('Giornate', 'intestazione'), t('Ore', 'intestazione')]);
      const primo = righe.length + 1;
      const durata = R('ore'), data = R('data');
      for (const s of sett) {
        const lo = serialeData(s.lunedi), hi = serialeData(s.domenica);
        righe.push([t('Sett. ' + s.n), t(intervalloSettimana(s.lunedi, s.domenica)),
          conFormule ? { f: `SUMPRODUCT((${data}>=${lo})*(${data}<=${hi})*(${durata}>0)/(COUNTIFS(${data},${data},${durata},">0")+(${durata}<=0)))`, v: s.giornate, s: 'intero' } : { v: s.giornate, s: 'intero' },
          conFormule ? { f: `SUMIFS(${durata},${data},">="&${lo},${data},"<="&${hi})`, v: ore2(s.ore), s: 'ore' } : { v: ore2(s.ore), s: 'ore' }]);
      }
      const ultimo = righe.length;
      righe.push([t('TOTALE', 'totale'), t('', 'totale'),
        { f: `SUM(C${primo}:C${Math.max(ultimo, primo)})`, v: sett.reduce((a, s) => a + s.giornate, 0), s: 'totale' },
        { f: `SUM(D${primo}:D${Math.max(ultimo, primo)})`, v: ore2(sett.reduce((a, s) => a + s.ore, 0)), s: 'totale_ore' }]);
      if (opz.riepilogo && sett.length) {
        righe[idxMedia][1] = { f: `IF(COUNTIF(D${primo}:D${ultimo},">0")=0,0,B${rigaOre}/COUNTIF(D${primo}:D${ultimo},">0"))`, v: ore2(d.totali.mediaSettimana), s: 'ore' };
      }
    }
    fogli.unshift({ nome: 'RIEPILOGO', righe, blocca: false, larghezze: [24, 26, 12, 12] });
  }
  return costruisciXlsx(fogli);
}
