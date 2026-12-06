/** Ore di una persona: settimane, totali, scelta delle giornate, nome del file ed Excel. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { preparaOre, costruisciOreXlsx, nomeFileOre, settimanaIso, lunedi, ore1, testoPeriodo, intervalloSettimana, OPZIONI_PREDEFINITE } from '../../app/js/ore-persona.js';
import { crc32 } from '../../app/js/xlsx.js';

// novembre 2026 di Alessio: orari pianificati; load-out a mezzanotte = giorno dopo
const g = (id, data, evento, i, f, min, extra = {}) => ({ id, data, evento, location: '', ora_inizio: i, ora_fine: f, durata_min: min, dopo_mezzanotte: !!(i && f && f <= i), nota: '', annullato: false, ...extra });
const RIGHE = [
  g('t0', '2026-11-01', 'Salento Jazz Koreja', '', '', null, { location: 'Koreja' }),
  g('t1', '2026-11-05', 'Salento Jazz', '08:30', '00:00', 930), g('t2', '2026-11-06', 'Salento Jazz', '08:30', '00:00', 930),
  g('t3', '2026-11-08', 'Salento Jazz', '08:30', '00:00', 930), g('t4', '2026-11-09', 'Salento Jazz', '08:30', '00:00', 930),
  g('t5', '2026-11-10', 'Salento Jazz', '08:30', '00:00', 930), g('t6', '2026-11-14', 'Hey Man', '18:00', '00:00', 360),
  g('t7', '2026-11-18', 'Convegno Teatrino', '15:00', '21:30', 390), g('t8', '2026-11-20', 'Brancaleone Project', '15:30', '23:30', 480),
  g('t9', '2026-11-21', 'Brit Supernova', '16:00', '01:00', 540), g('t10', '2026-11-25', 'Carico e scarico', '09:30', '13:30', 240),
  g('t11', '2026-11-26', 'Maria Mazzotta', '16:00', '23:30', 450, { nota: 'Officine Cantelmo' })
];
const conOre = new Set(RIGHE.filter(r => r.durata_min).map(r => r.id));

test('settimane ISO e lunedì (stessi valori di Excel WEEKNUM(data;21))', () => {
  assert.equal(lunedi('2026-11-01'), '2026-10-26');           // domenica → lunedì precedente
  assert.equal(lunedi('2026-11-02'), '2026-11-02');
  assert.deepEqual(['2026-11-05', '2026-11-09', '2026-11-21', '2026-11-29'].map(settimanaIso), [45, 46, 47, 48]);
  assert.equal(settimanaIso('2026-12-31'), 53);
  assert.equal(settimanaIso('2027-01-03'), 53);               // ancora la settimana 53 del 2026
  assert.equal(settimanaIso('2027-01-04'), 1);
});

test('totali: 118,5 ore su 11 giornate, ore per settimana, medie', () => {
  const d = preparaOre(RIGHE, conOre);
  assert.equal(d.totali.ore, 118.5);
  assert.equal(d.totali.giornate, 11);
  assert.equal(d.totali.senzaOrario, 0);
  assert.deepEqual(d.settimane.map(s => [s.n, s.giornate, s.ore]), [[45, 3, 46.5], [46, 3, 37], [47, 3, 23.5], [48, 2, 11.5]]);
  assert.equal(ore1(d.totali.mediaGiorno), '10,8');
  assert.equal(ore1(d.totali.mediaSettimana), '29,6');
  assert.equal(ore1(d.totali.ore), '118,5');
});

test('scegliere le giornate cambia i totali; senza orario si elenca ma non conta', () => {
  const tutte = preparaOre(RIGHE, new Set(RIGHE.map(r => r.id)));
  assert.equal(tutte.totali.ore, 118.5);
  assert.equal(tutte.totali.senzaOrario, 1);
  assert.equal(tutte.totali.giornate, 11);
  assert.equal(tutte.settimane[0].n, 44);                    // 1 novembre: settimana senza ore
  assert.equal(tutte.settimane[0].ore, 0);
  const due = preparaOre(RIGHE, new Set(['t1', 't6']));
  assert.equal(due.totali.ore, 21.5);
  assert.equal(due.totali.giornate, 2);
  assert.deepEqual(due.righe.map(r => r.id), ['t1', 't6']);
  const nessuna = preparaOre(RIGHE, new Set());
  assert.equal(nessuna.totali.ore, 0);
  assert.equal(nessuna.totali.mediaGiorno, 0);
});

test('due eventi nello stesso giorno: una sola giornata lavorativa, ore sommate', () => {
  const r = [g('a', '2026-11-10', 'Mattina', '09:00', '12:00', 180), g('b', '2026-11-10', 'Sera', '20:00', '23:00', 180)];
  const d = preparaOre(r, new Set(['a', 'b']));
  assert.equal(d.totali.giornate, 1);
  assert.equal(d.totali.ore, 6);
});

test('nome del file e testi del periodo', () => {
  assert.equal(nomeFileOre('Alessio Leo', { anno: '2026', mese: '11' }, 'pdf'), 'ORE_Alessio_Leo_Novembre_2026.pdf');
  assert.equal(nomeFileOre('Niccolò D\'Amico', { anno: '2026', mese: '' }, 'xlsx'), 'ORE_Niccolò_D_Amico_2026.xlsx');
  assert.equal(nomeFileOre('Luca', { da: '2026-11-01', a: '2026-11-15' }, 'xlsx'), 'ORE_Luca_2026-11-01_2026-11-15.xlsx');
  assert.match(nomeFileOre('A/B:C*?', {}, 'pdf'), /^[\p{L}\p{N}._-]+$/u);
  assert.equal(testoPeriodo({ anno: '2026', mese: '11' }), 'Novembre 2026');
  assert.equal(intervalloSettimana('2026-11-09', '2026-11-15'), '9-15 nov');
  assert.equal(intervalloSettimana('2026-10-26', '2026-11-01'), '26 ott - 1 nov');
});

function leggiZip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const eocd = b.length - 22;
  const n = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = {};
  for (let i = 0; i < n; i++) {
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 24, true), ln = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
    const nome = new TextDecoder().decode(b.subarray(p + 46, p + 46 + ln));
    const lnl = v.getUint16(off + 26, true), lel = v.getUint16(off + 28, true);
    const dati = b.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + size);
    assert.equal(crc32(dati), crc);
    out[nome] = new TextDecoder().decode(dati);
    p += 46 + ln;
  }
  return out;
}
void inflateRawSync;
const dati = (o = {}) => ({ persona: 'Alessio Leo', periodoTesto: 'Novembre 2026', generato: '06/12/2026 da CTRL', ...preparaOre(RIGHE, conOre), ...o });

test('Excel completo: fogli RIEPILOGO e DETTAGLIO, ore e totale come formule', () => {
  const z = leggiZip(costruisciOreXlsx(dati(), OPZIONI_PREDEFINITE));
  const wb = z['xl/workbook.xml'];
  assert.match(wb, /name="RIEPILOGO"[^>]*sheetId="1"/);
  assert.match(wb, /name="DETTAGLIO"[^>]*sheetId="2"/);
  const dett = z['xl/worksheets/sheet2.xml'];
  assert.match(dett, /<f>IF\(OR\(F2="",G2=""\),0,IF\(G2&lt;=F2,G2\+1-F2,G2-F2\)\*24\)<\/f><v>15\.5<\/v>/);
  assert.match(dett, /<f>SUM\(H2:H12\)<\/f><v>118\.5<\/v>/);
  assert.match(dett, /<f>WEEKNUM\(A2,21\)<\/f><v>45<\/v>/);
  const riep = z['xl/worksheets/sheet1.xml'];
  assert.match(riep, /<f>SUM\(DETTAGLIO!\$H\$2:\$H\$12\)<\/f><v>118\.5<\/v>/);
  assert.match(riep, /SUMIFS\(DETTAGLIO!\$H\$2:\$H\$12,DETTAGLIO!\$A\$2:\$A\$12,"&gt;="&amp;/);
  assert.ok(!/NaN|undefined|null/.test(riep + dett));
});

test('Excel: sezioni e colonne scelte (senza luogo, con note, solo dettaglio, solo riepilogo)', () => {
  const solo = leggiZip(costruisciOreXlsx(dati(), { riepilogo: false, settimane: false, dettaglio: true, luogo: false, note: true }));
  assert.ok(!solo['xl/worksheets/sheet2.xml'], 'un solo foglio');
  assert.match(solo['xl/workbook.xml'], /name="DETTAGLIO"/);
  assert.ok(!/RIEPILOGO/.test(solo['xl/workbook.xml']));
  assert.match(solo['xl/sharedStrings.xml'], />Note</);
  assert.ok(!/>Luogo</.test(solo['xl/sharedStrings.xml']));
  // senza luogo la colonna Ore scivola in G: la formula deve seguirla
  assert.match(solo['xl/worksheets/sheet1.xml'], /<f>IF\(OR\(E2="",F2=""\),0,IF\(F2&lt;=E2,F2\+1-E2,F2-E2\)\*24\)<\/f>/);
  const riep = leggiZip(costruisciOreXlsx(dati(), { riepilogo: true, settimane: true, dettaglio: false, luogo: true, note: false }));
  assert.match(riep['xl/workbook.xml'], /name="RIEPILOGO"/);
  assert.ok(!/DETTAGLIO/.test(riep['xl/workbook.xml'] + riep['xl/worksheets/sheet1.xml']), 'nessun riferimento a un foglio assente');
  assert.match(riep['xl/worksheets/sheet1.xml'], /<v>118\.5<\/v>/);
});

test('Excel: giornata senza orario elencata, non conta; nessun "null"', () => {
  const z = leggiZip(costruisciOreXlsx(dati({ ...preparaOre(RIGHE, new Set(RIGHE.map(r => r.id))) }), OPZIONI_PREDEFINITE));
  assert.match(z['xl/sharedStrings.xml'], /Salento Jazz Koreja/);
  assert.match(z['xl/worksheets/sheet2.xml'], /<f>SUM\(H2:H13\)<\/f><v>118\.5<\/v>/);
  assert.ok(!/null|undefined|NaN/.test(Object.values(z).join('')));
});
