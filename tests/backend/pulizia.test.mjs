/**
 * 0.16.0 · Pulizia: gli eventi tolti dal sito (dal Calendar o dall'Owner) spariscono ovunque, mai doppioni,
 * le sovrapposizioni contano solo gli eventi che si vedono sul sito.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, call } from '../mocks/google.mjs';

const ADMIN = 'admin@example.com';
const DB = '1QULIEIzC0ckd7oZ9aeNvyObtM3vNA-5P-hEVDBQpO4I';

const isoDay = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86400000));

/** Istante UTC (ISO) in cui a Roma sono le `hm` del giorno `day`: i test non dipendono da ora legale o solare. */
function rome(day, hm) {
  for (const off of [0, 1, 2, 3]) {
    const d = new Date(`${day}T${hm}:00Z`);
    d.setUTCHours(d.getUTCHours() - off);
    const f = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    if (f.replace(' ', 'T') === `${day}T${hm}`) return d.toISOString();
  }
  throw new Error('orario non trovabile ' + day + ' ' + hm);
}

const tutto = (id, title, a, b, extra = {}) => ({ id, title, allDay: true, start: isoDay(a), end: isoDay(b), description: '', ...extra });
const orario = (id, title, giorno, da, dayFine, a, extra = {}) => ({ id, title, allDay: false, start: rome(isoDay(giorno), da), end: rome(isoDay(dayFine), a), description: '', ...extra });

function boot(cal = []) {
  const env = loadBackend({ adminEmail: ADMIN, calendarEvents: cal });
  env.ctx.setupProduzione();
  env.token = login(env);
  return env;
}

function login(env, email = ADMIN) {
  env.state.cache.clear();
  call(env.ctx, 'auth.requestCode', { email });
  const code = env.state.mails.at(-1).subject.match(/(\d{6})/)[1];
  return call(env.ctx, 'auth.verifyCode', { email, code }).data.token;
}

const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const grezze = (env, name) => env.getSS(DB).getSheetByName(name).rows();
const rows = (env, name) => { const [h, ...r] = grezze(env, name); return r.map(a => Object.fromEntries(h.map((k, i) => [k, a[i]]))); };
const sync = (env) => ok(call(env.ctx, 'sync.run', {}, env.token));
const eventi = (env, token = env.token) => ok(call(env.ctx, 'eventi.list', {}, token));
const ev = (env, titolo, token) => eventi(env, token).find(e => e.titolo.startsWith(titolo));
const get = (env, titolo, token = env.token) => ok(call(env.ctx, 'eventi.get', { id: ev(env, titolo, token).id }, token));
const impostaCal = (env, cal) => { env.state.calendar.events = cal; };

function utente(env, email, nome, ruolo = 'PRODUCTION') {
  ok(call(env.ctx, 'utenti.save', { email, nome, ruolo }, env.token));
  return login(env, email);
}

const aggiungi = (env, titolo, email, giorni, token = env.token) =>
  call(env.ctx, 'staff.gestisci', { evento_id: ev(env, titolo).id, azione: 'aggiungi', email, giorni }, token);
const verifica = (env, titolo, email, giorni, token = env.token) =>
  call(env.ctx, 'staff.verifica', { evento_id: ev(env, titolo).id, email, giorni }, token);
const salvaGiorno = (env, g, patch, token = env.token) => call(env.ctx, 'giorni.salva', { id: g.id, versione: g.versione, ...patch }, token);


const tutteLeRighe = (env) => rows(env, 'eventi').length;
const sparisce = (env, id) => {
  assert.equal(eventi(env).some(e => e.id === id), false, 'non in elenco');
  assert.equal(ok(call(env.ctx, 'eventi.list', { archiviati: true }, env.token)).some(e => e.id === id), false, 'nemmeno con gli archiviati');
  assert.equal(call(env.ctx, 'eventi.get', { id }, env.token).error.code, 'NOT_FOUND');
};

test('eventi.elimina: solo Owner; sparisce da elenco, dettaglio e azioni; la riga resta come lapide; lo Storico lo ricorda', () => {
  const env = boot([tutto('a@g', 'Primo', 3, 4), tutto('b@g', 'Secondo', 5, 6)]);
  const prod = utente(env, 'prod@example.com', 'Paola Prod', 'PRODUCTION');
  const vis = utente(env, 'viewer@example.com', 'Vera Viewer', 'VIEWER');
  sync(env);
  const id = ev(env, 'Primo').id;
  assert.equal(call(env.ctx, 'eventi.elimina', { id }, prod).error.code, 'FORBIDDEN');
  assert.equal(call(env.ctx, 'eventi.elimina', { id }, vis).error.code, 'FORBIDDEN');
  assert.equal(eventi(env).length, 2, 'rifiutato: nulla è cambiato');

  ok(aggiungi(env, 'Primo', 'prod@example.com'));
  const r = ok(call(env.ctx, 'eventi.elimina', { id }, env.token));
  assert.deepEqual(r, { id, eliminato: true });
  sparisce(env, id);
  assert.deepEqual(eventi(env).map(e => e.titolo), ['Secondo']);
  assert.equal(call(env.ctx, 'eventi.get', { id }, prod).error.code, 'NOT_FOUND', 'per tutti, staff compreso');
  assert.equal(call(env.ctx, 'staff.evento', { evento_id: id }, env.token).error.code, 'NOT_FOUND');
  assert.equal(call(env.ctx, 'eventi.elimina', { id }, env.token).error.code, 'NOT_FOUND', 'già eliminato');
  assert.equal(call(env.ctx, 'eventi.stato', { id, stato: 'attivo' }, env.token).error.code, 'NOT_FOUND', 'nessun ripristino da interfaccia');
  assert.equal(call(env.ctx, 'eventi.stato', { id: ev(env, 'Secondo').id, stato: 'eliminato' }, env.token).error.code, 'INVALID', 'si elimina solo con eventi.elimina');
  const riga = rows(env, 'eventi').find(x => x.id === id);
  assert.deepEqual([riga.stato, riga.cal_key], ['eliminato', 'a@g'], 'lapide con la chiave del Calendar');
  assert.ok(rows(env, 'storico').some(s => s.evento_id === id && s.azione === 'eliminato' && s.email === ADMIN));
});

test('eliminato dall\'Owner con l\'evento ancora sul Calendar: la sincronizzazione non lo ricrea, non lo riporta, non crea doppioni (3 volte)', () => {
  const env = boot([tutto('a@g', 'Primo', 3, 4), tutto('b@g', 'Secondo', 5, 6)]);
  sync(env);
  const id = ev(env, 'Primo').id;
  const n = tutteLeRighe(env);
  ok(call(env.ctx, 'eventi.elimina', { id }, env.token));
  for (let i = 0; i < 3; i++) {
    const r = sync(env);
    assert.deepEqual([r.creati, r.riattivati, r.rimossi], [0, 0, 0], 'giro ' + i);
    assert.equal(tutteLeRighe(env), n, 'nessuna riga nuova');
    sparisce(env, id);
  }
  // anche se sul Calendar cambia
  impostaCal(env, [tutto('a@g', 'Primo (nuovo titolo)', 3, 4), tutto('b@g', 'Secondo', 5, 6)]);
  sync(env);
  assert.equal(tutteLeRighe(env), n);
  sparisce(env, id);
  assert.equal(rows(env, 'eventi').find(x => x.id === id).aggiornato_da, ADMIN, 'la sincronizzazione non tocca la lapide');
});

test('sparito dal Calendar: tolto dal sito, non annullato; se ricompare sul Calendar non torna mai più; la sync ripetuta non duplica', () => {
  const env = boot([tutto('a@g', 'Primo', 3, 4), tutto('b@g', 'Secondo', 5, 6), tutto('c@g', 'Terzo', 7, 8)]);
  sync(env);
  const id = ev(env, 'Secondo').id;
  const n = tutteLeRighe(env);
  impostaCal(env, [tutto('a@g', 'Primo', 3, 4), tutto('c@g', 'Terzo', 7, 8)]);
  const r = sync(env);
  assert.deepEqual([r.rimossi, r.riattivati], [1, 0]);
  sparisce(env, id);
  assert.equal(rows(env, 'eventi').filter(x => x.stato === 'annullato').length, 0, 'mai "annullato"');
  assert.deepEqual(eventi(env).map(e => e.titolo), ['Primo', 'Terzo']);
  for (let i = 0; i < 3; i++) { sync(env); assert.equal(tutteLeRighe(env), n, 'giro ' + i); }
  impostaCal(env, [tutto('a@g', 'Primo', 3, 4), tutto('b@g', 'Secondo', 5, 6), tutto('c@g', 'Terzo', 7, 8)]);
  assert.equal(sync(env).riattivati, 0, '0.18.0: ciò che è stato tolto non torna');
  assert.deepEqual(eventi(env).map(e => e.titolo), ['Primo', 'Terzo']);
  assert.equal(tutteLeRighe(env), n, 'né un evento nuovo: la riga eliminata resta la lapide');
});

test('lettura sospetta: un calendario che torna vuoto con molti eventi attivi non svuota il sito', () => {
  const env = boot([tutto('a@g', 'Primo', 3, 4), tutto('b@g', 'Secondo', 5, 6), tutto('c@g', 'Terzo', 7, 8)]);
  sync(env);
  impostaCal(env, []);
  const r = sync(env);
  assert.equal(r.rimossi, 0);
  assert.match(r.avviso, /arrivato vuoto/);
  assert.equal(eventi(env).length, 3);
  let esito = ok(call(env.ctx, 'impostazioni.get', {}, env.token)).sync.esito;
  if (typeof esito === 'string') esito = JSON.parse(esito);
  assert.match(esito.avviso, /arrivato vuoto/, 'l\'Owner lo vede nello stato della sincronizzazione');
  // con pochi eventi (meno di tre) un calendario vuoto è plausibile: si toglie
  impostaCal(env, [tutto('a@g', 'Primo', 3, 4)]);
  assert.equal(sync(env).rimossi, 2);
});

test('sovrapposizioni: contano solo gli eventi che si vedono sul sito (non archiviati, eliminati o spariti dal Calendar)', () => {
  const env = boot([orario('a@g', 'Primo', 5, '18:00', 5, '22:00'), orario('b@g', 'Secondo', 5, '21:00', 5, '23:00'), orario('c@g', 'Terzo', 5, '20:00', 5, '23:30')]);
  utente(env, 'marco@example.com', 'Marco Serra');
  sync(env);
  for (const t of ['Primo', 'Secondo', 'Terzo']) ok(aggiungi(env, t, 'marco@example.com'));
  const conf = (t) => ev(env, t).conflitti;
  assert.deepEqual(['Primo', 'Secondo', 'Terzo'].map(conf), [1, 1, 1], 'ognuno ha una giornata in sovrapposizione');
  assert.equal(get(env, 'Primo').giorni[0].staff[0].conflitti.length, 2);

  // archiviato (il caso dei dati reali: due avvisi falsi per eventi archiviati)
  const idSecondo = ev(env, 'Secondo').id;
  ok(call(env.ctx, 'eventi.stato', { id: idSecondo, stato: 'archiviato' }, env.token));
  assert.deepEqual([conf('Primo'), conf('Terzo')], [1, 1]);
  assert.deepEqual(get(env, 'Primo').giorni[0].staff[0].conflitti.map(c => c.titolo), ['Terzo'], 'Secondo archiviato non conta');

  // eliminato dall'Owner
  ok(call(env.ctx, 'eventi.elimina', { id: ev(env, 'Terzo').id }, env.token));
  assert.equal(conf('Primo'), 0);
  assert.equal(get(env, 'Primo').giorni[0].staff[0].livello, null);
  assert.equal(ok(verifica(env, 'Primo', 'marco@example.com')).livello, null);
  const nuovo = tutto('n@g', 'Quarto', 9, 10);
  impostaCal(env, [orario('a@g', 'Primo', 5, '18:00', 5, '22:00'), orario('b@g', 'Secondo', 5, '21:00', 5, '23:00'), orario('c@g', 'Terzo', 5, '20:00', 5, '23:30'), nuovo]);
  sync(env);
  assert.equal(conf('Primo'), 0, 'Terzo resta eliminato');

  // sparito dal Calendar
  ok(call(env.ctx, 'eventi.stato', { id: idSecondo, stato: 'attivo' }, env.token));
  assert.equal(conf('Primo'), 1);
  assert.deepEqual(get(env, 'Primo').giorni[0].staff[0].conflitti.map(c => c.titolo), ['Secondo']);
  impostaCal(env, [orario('a@g', 'Primo', 5, '18:00', 5, '22:00'), orario('c@g', 'Terzo', 5, '20:00', 5, '23:30'), nuovo]);
  sync(env);
  assert.equal(conf('Primo'), 0);
});

test('Staff Work Report: gli eventi eliminati non compaiono più', () => {
  const env = boot([orario('a@g', 'Primo', 3, '18:00', 3, '22:00'), orario('b@g', 'Secondo', 4, '18:00', 4, '22:00')]);
  utente(env, 'marco@example.com', 'Marco Serra');
  sync(env);
  ok(aggiungi(env, 'Primo', 'marco@example.com'));
  ok(aggiungi(env, 'Secondo', 'marco@example.com'));
  const rep = () => ok(call(env.ctx, 'report.righe', { annullati: true }, env.token));
  assert.equal(rep().righe.length, 2);
  ok(call(env.ctx, 'eventi.elimina', { id: ev(env, 'Primo').id }, env.token));
  const r = rep();
  assert.deepEqual(r.righe.map(x => x.evento), ['Secondo']);
  assert.equal(r.totali.giornate, 1);
});

test('creazione manuale: se c\'è già un evento simile lo stesso giorno chiede conferma; con conferma crea', () => {
  const env = boot([tutto('a@g', 'Festa della birra', 3, 4)]);
  sync(env);
  const giorno = isoDay(3);
  const r = call(env.ctx, 'eventi.create', { titolo: 'Festa della Birra 2026', data: giorno }, env.token);
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'DOPPIONE');
  assert.equal(r.error.doppione.titolo, 'Festa della birra');
  assert.equal(eventi(env).length, 1, 'niente creato');
  assert.equal(call(env.ctx, 'eventi.create', { titolo: 'Festa della Birra 2026', data: isoDay(4) }, env.token).ok, true, 'altro giorno: nessun avviso');
  assert.equal(call(env.ctx, 'eventi.create', { titolo: 'Festa della Birra 2026', data: giorno, conferma_doppione: true }, env.token).ok, true);
  assert.equal(eventi(env).length, 3);
  // un evento eliminato non fa da "simile"
  const id = ev(env, 'Festa della Birra 2026').id;
  ok(call(env.ctx, 'eventi.elimina', { id }, env.token));
  ok(call(env.ctx, 'eventi.elimina', { id: ev(env, 'Festa della birra').id }, env.token));
  assert.equal(call(env.ctx, 'eventi.create', { titolo: 'Festa della birra', data: giorno }, env.token).ok, true);
});

test('evento unito eliminato dall\'Owner: nessun doppione né evento nuovo dalle due sorgenti, nemmeno quando una cambia titolo', () => {
  const env = boot([tutto('cc-1', 'Cantelmo: Serata Jazz', 4, 5, { description: 'Fonte' })]);
  env.state.cantelmo.events = [tutto('ct-1', 'Serata Jazz', 4, 5, { description: 'load in: 19:00' })];
  const r = sync(env);
  assert.equal(r.uniti, 1);
  const id = ev(env, 'Cantelmo: Serata Jazz').id;
  const n = tutteLeRighe(env);
  ok(call(env.ctx, 'eventi.elimina', { id }, env.token));
  env.state.cantelmo.events = [tutto('ct-1', 'Serata Jazz Live', 4, 5, { description: 'load in: 19:00' })];
  for (let i = 0; i < 3; i++) sync(env);
  assert.equal(tutteLeRighe(env), n);
  assert.deepEqual(eventi(env), []);
});

// ---------- Noleggio nella Material List ----------
const produzione = (env, titolo) => ok(call(env.ctx, 'produzione.assicura', { evento_id: ev(env, titolo).id }, env.token));
const salvaMat = (env, pid, versione, dati, token = env.token) => call(env.ctx, 'documento.salva', { produzione_id: pid, tipo: 'materiali', versione, dati }, token);
const riga = (voce, extra = {}) => ({ voce, qta: '1', unita: '', note: '', ...extra });

test('noleggio: sezione speciale sempre in fondo e con nome fisso, "da chi" per riga, una sola; i documenti senza noleggio restano identici', () => {
  const env = boot([tutto('a@g', 'Concerto', 3, 4)]);
  sync(env);
  const p = produzione(env, 'Concerto');
  // un documento di prima: nessun campo nuovo
  const vecchio = ok(salvaMat(env, p.id, '0', { sezioni: [{ id: 's1', nome: 'MAIN STAGE', righe: [riga('Cassa')] }] }));
  assert.deepEqual(Object.keys(vecchio.dati.sezioni[0]), ['id', 'nome', 'righe']);
  assert.deepEqual(Object.keys(vecchio.dati.sezioni[0].righe[0]), ['id', 'voce', 'qta', 'unita', 'note', 'preso']);
  const n = ok(salvaMat(env, p.id, vecchio.versione, { sezioni: [
    { id: 'n1', nome: 'cosa scrivo', noleggio: true, righe: [riga('Luci LED', { fornitore: 'Rental Srl' }), riga('')] },
    { id: 's1', nome: 'MAIN STAGE', righe: [riga('Cassa', { fornitore: 'non conta' })] },
    { id: 'n2', nome: 'Seconda', noleggio: true, righe: [riga('Truss', { fornitore: 'X' })] }
  ] }));
  assert.deepEqual(n.dati.sezioni.map(s => [s.nome, !!s.noleggio]), [['MAIN STAGE', false], ['Seconda', false], ['Noleggio', true]], 'una sola sezione di noleggio (la seconda diventa una location), in fondo, nome fisso');
  assert.equal(n.dati.sezioni[0].righe[0].fornitore, undefined, 'il fornitore è solo del noleggio');
  assert.equal(n.dati.sezioni[2].righe[0].fornitore, 'Rental Srl');
  assert.equal(n.dati.sezioni[1].righe[0].fornitore, undefined);
  const letto = ok(call(env.ctx, 'documento.get', { produzione_id: p.id, tipo: 'materiali' }, env.token));
  assert.equal(letto.dati.sezioni[2].noleggio, true);
  assert.deepEqual(letto.fornitori, [], 'nessun altro documento: nessun suggerimento (il proprio non conta)');
});

test('noleggio: il conteggio sull\'evento (icona di pericolo) segue il documento, per tutti gli eventi della produzione, e lo vede solo chi può vedere l\'evento', () => {
  const env = boot([tutto('a@g', 'Festival 1', 3, 4), tutto('b@g', 'Festival 2', 5, 6), tutto('c@g', 'Altro', 8, 9)]);
  const staff = utente(env, 'staff@example.com', 'Sara Staff', 'VIEWER');
  const fuori = utente(env, 'fuori@example.com', 'Franco Fuori', 'VIEWER');
  sync(env);
  const p = produzione(env, 'Festival 1');
  ok(call(env.ctx, 'produzione.collega', { id: p.id, evento_id: ev(env, 'Festival 2').id }, env.token));
  ok(aggiungi(env, 'Festival 1', 'staff@example.com'));
  const n = (t, tok) => { const e = ev(env, t, tok); return [e.noleggio_n, e.noleggio_n > 0]; };
  assert.deepEqual(n('Festival 1'), [0, false]);
  let v = ok(salvaMat(env, p.id, '0', { sezioni: [{ id: 'n', noleggio: true, righe: [riga('Luci', { fornitore: 'A' }), riga('Truss', { fornitore: 'B' }), riga('', { fornitore: 'C' })] }] }));
  assert.deepEqual([n('Festival 1'), n('Festival 2'), n('Altro')], [[2, true], [2, true], [0, false]], 'righe senza voce non contano');
  assert.deepEqual(n('Festival 1', staff), [2, true]);
  const nonStaff = ev(env, 'Festival 1', fuori);
  assert.equal(nonStaff, undefined, 'il viewer non assegnato non vede nemmeno l\'evento');
  // fuori dalla produzione: un evento collegato dopo prende il conteggio; scollegato torna a zero
  ok(call(env.ctx, 'produzione.collega', { id: p.id, evento_id: ev(env, 'Altro').id }, env.token));
  assert.deepEqual(n('Altro'), [2, true]);
  ok(call(env.ctx, 'produzione.scollega', { id: p.id, evento_id: ev(env, 'Altro').id }, env.token));
  assert.deepEqual(n('Altro'), [0, false]);
  // tolgo le voci: l'icona si spegne
  v = ok(salvaMat(env, p.id, v.versione, { sezioni: [{ id: 'n', noleggio: true, righe: [riga('')] }] }));
  assert.deepEqual([n('Festival 1'), n('Festival 2')], [[0, false], [0, false]]);
});

test('noleggio: i fornitori già usati si suggeriscono; il noleggio non entra nei modelli', () => {
  const env = boot([tutto('a@g', 'Uno', 3, 4), tutto('b@g', 'Due', 5, 6)]);
  sync(env);
  const p1 = produzione(env, 'Uno'), p2 = produzione(env, 'Due');
  ok(salvaMat(env, p1.id, '0', { sezioni: [{ id: 's', nome: 'MAIN', righe: [riga('Cassa')] }, { id: 'n', noleggio: true, righe: [riga('Luci', { fornitore: 'Rental Srl' }), riga('Truss', { fornitore: 'rental srl' }), riga('Fumo', { fornitore: 'Fog Lab' })] }] }));
  const due = ok(call(env.ctx, 'documento.get', { produzione_id: p2.id, tipo: 'materiali' }, env.token));
  assert.deepEqual(due.fornitori, ['Rental Srl', 'Fog Lab']);
  const m = ok(call(env.ctx, 'modelli.salva', { tipo: 'materiali', nome: 'Base', dati: { sezioni: [{ id: 's', nome: 'MAIN', righe: [riga('Cassa')] }, { id: 'n', noleggio: true, righe: [riga('Luci', { fornitore: 'Rental Srl' })] }] } }, env.token));
  const modello = ok(call(env.ctx, 'modelli.get', { id: m.id }, env.token));
  assert.deepEqual(modello.dati.sezioni.map(s => s.nome), ['MAIN'], 'solo le location');
  assert.equal(modello.voci, 1);
});

test('migrazione 0.16.0: gli "annullato" della sincronizzazione vengono tolti dal sito; quelli scelti da una persona restano; si può ripetere', () => {
  const env = boot([tutto('a@g', 'Primo', 3, 4), tutto('b@g', 'Secondo', 5, 6), tutto('c@g', 'Terzo', 7, 8)]);
  sync(env);
  const id = (t) => ev(env, t).id;
  // come i dati di prima: Primo annullato dalla sincronizzazione (non è più sul Calendar), Secondo annullato a mano dall'Owner
  ok(call(env.ctx, 'eventi.stato', { id: id('Secondo'), stato: 'annullato' }, env.token));
  const idPrimo = id('Primo');
  env.ctx.Db.update('eventi', 'id', idPrimo, { stato: 'annullato', aggiornato_da: 'calendar' }, null, true);
  impostaCal(env, [tutto('b@g', 'Secondo', 5, 6), tutto('c@g', 'Terzo', 7, 8)]);
  env.ctx.Db.clearCache();
  const log = env.ctx.setupProduzione();
  assert.ok(log.some(l => /tolti dal sito: 1/.test(l)), log.join('\n'));
  const stati = Object.fromEntries(rows(env, 'eventi').map(r => [r.titolo, r.stato]));
  assert.equal(stati.Primo, 'eliminato');
  assert.notEqual(stati.Terzo, 'eliminato');
  assert.equal(eventi(env).some(e => e.id === idPrimo), false);
  assert.ok(rows(env, 'storico').some(s => s.evento_id === idPrimo && s.azione === 'eliminato'));
  const log2 = env.ctx.setupProduzione();
  assert.ok(!log2.some(l => /tolti dal sito/.test(l)), 'seconda volta: nulla da fare');
});
