/**
 * Modelli di Production Plan e Material List (0.14.0). Backend vero con i servizi Google simulati.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, call } from '../mocks/google.mjs';

const ADMIN = 'admin@example.com';
const DB = '1QULIEIzC0ckd7oZ9aeNvyObtM3vNA-5P-hEVDBQpO4I';

function isoDay(offset) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86400000));
}

const CAL = [
  { id: 'a@google.com', title: 'Cantelmo: Malamore + Lumiero', start: isoDay(3) + 'T17:00:00Z', end: isoDay(3) + 'T22:00:00Z', location: 'Officine Cantelmo, Lecce' },
  { id: 'b@google.com', title: 'Festival · giorno 1', allDay: true, start: isoDay(10), end: isoDay(12), location: 'Castello Carlo V, Lecce' },
  { id: 'c@google.com', title: 'Festival · giorno 3', allDay: true, start: isoDay(12), end: isoDay(13) }
];

let seq = 0;
const nid = (p) => `${p}_${String(++seq).padStart(4, '0')}abcd${Math.random().toString(36).slice(2, 8)}`;

function boot() {
  const env = loadBackend({ adminEmail: ADMIN, calendarEvents: CAL });
  env.ctx.setupProduzione();
  env.token = login(env);
  const list = ok(call(env.ctx, 'eventi.list', {}, env.token));
  env.ev = (t) => list.find(e => e.titolo.startsWith(t));
  return env;
}

function login(env, email = ADMIN) {
  env.state.cache.clear();
  call(env.ctx, 'auth.requestCode', { email });
  const code = env.state.mails.at(-1).subject.match(/(\d{6})/)[1];
  return call(env.ctx, 'auth.verifyCode', { email, code }).data.token;
}

function utente(env, email, ruolo, extra = {}) {
  ok(call(env.ctx, 'utenti.save', { email, nome: email, ruolo, ...extra }, env.token));
  return login(env, email);
}

const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const rows = (env, name) => env.getSS(DB).getSheetByName(name).rows();


const assegna = (env, titolo, ...emails) => emails.forEach(email => ok(call(env.ctx, 'staff.gestisci', { evento_id: env.ev(titolo).id, azione: 'aggiungi', email }, env.token)));
const assicura = (env, titolo = 'Cantelmo') => ok(call(env.ctx, 'produzione.assicura', { evento_id: env.ev(titolo).id }, env.token));
const get = (env, pid, tipo, token = env.token) => call(env.ctx, 'documento.get', { produzione_id: pid, tipo }, token);
const salvaDoc = (env, pid, tipo, versione, dati, token = env.token) => call(env.ctx, 'documento.salva', { produzione_id: pid, tipo, versione, dati }, token);


const LISTA = { sezioni: [
  { id: 's1', nome: 'MAIN STAGE', righe: [
    { id: 'm1', voce: 'Mixer', qta: '1', note: 'digitale', preso: '1' },
    { id: 'm2', voce: '', qta: '', note: '' },
    { id: 'm3', voce: 'DI Box', qta: '4', note: '' }] },
  { id: 's2', nome: '', righe: [] }
] };
const PIANO = { lingua: 'it', crew: [{ id: 'c1', nome: 'Mario Rossi', ruolo: 'FOH', telefono: '', email: '' }, { id: 'c2', nome: '', ruolo: '', telefono: '', email: '' }],
  giorni: [
    { id: 'g20261121', data: isoDay(3), righe: [{ id: 'r1600', sez: '', ora: '16:00', att: 'Load-in', loc: 'Main', note: '' }, { id: 'r1630', sez: '', ora: '16:30', att: '', loc: '', note: '' }] },
    { id: 'g20261122', data: isoDay(4), righe: [{ id: 'r2100', sez: '', ora: '21:00', att: 'Show Start', loc: '', note: '' }] }
  ] };

test('modello: si crea da un foglio senza spunte, righe vuote e date; si elenca, si rilegge', () => {
  const env = boot();
  const m = ok(call(env.ctx, 'modelli.salva', { tipo: 'materiali', nome: 'Club piccolo', dati: LISTA }, env.token));
  assert.equal(m.voci, 2);
  assert.deepEqual(m.dati.sezioni.map(s => s.nome), ['MAIN STAGE']);
  assert.deepEqual(m.dati.sezioni[0].righe.map(r => [r.voce, r.preso]), [['Mixer', ''], ['DI Box', '']]);
  const p = ok(call(env.ctx, 'modelli.salva', { tipo: 'plan', nome: 'Festival 2 giorni', dati: PIANO }, env.token));
  assert.deepEqual(p.dati.giorni.map(g => [g.id, g.data, g.righe.map(r => r.att)]), [['g1', '', ['Load-in']], ['g2', '', ['Show Start']]]);
  assert.deepEqual(p.dati.crew.map(c => c.nome), ['Mario Rossi']);
  assert.equal(p.voci, 3);
  const l = ok(call(env.ctx, 'modelli.lista', { tipo: 'materiali' }, env.token));
  assert.deepEqual(l.modelli.map(x => x.nome), ['Club piccolo']);
  const tutti = ok(call(env.ctx, 'modelli.lista', {}, env.token));
  assert.equal(tutti.modelli.length, 2);
  const r = ok(call(env.ctx, 'modelli.get', { id: m.id }, env.token));
  assert.equal(r.nome, 'Club piccolo');
  assert.equal(r.dati.sezioni[0].righe[0].note, 'digitale');
  assert.equal(rows(env, 'modelli').length, 3, 'intestazione + due modelli');
  assert.ok(JSON.stringify(rows(env, 'storico')).includes('"modelli","crea"'));
});

test('modello: nome obbligatorio e unico per tipo; rinomina, aggiorna con versione, duplica, elimina (senza cancellare la riga)', () => {
  const env = boot();
  const m = ok(call(env.ctx, 'modelli.salva', { tipo: 'materiali', nome: 'Cantelmo standard', dati: LISTA }, env.token));
  assert.equal(call(env.ctx, 'modelli.salva', { tipo: 'materiali', nome: '  ', dati: LISTA }, env.token).error.code, 'INVALID');
  assert.equal(call(env.ctx, 'modelli.salva', { tipo: 'materiali', nome: 'cantelmo STANDARD', dati: LISTA }, env.token).error.code, 'INVALID');
  ok(call(env.ctx, 'modelli.salva', { tipo: 'plan', nome: 'Cantelmo standard', dati: PIANO }, env.token));   // stesso nome, altro tipo: va bene
  const rn = ok(call(env.ctx, 'modelli.rinomina', { id: m.id, nome: 'Cantelmo 2026' }, env.token));
  assert.equal(rn.nome, 'Cantelmo 2026');
  // aggiornamento del contenuto con la versione letta; una versione vecchia è rifiutata
  const agg = ok(call(env.ctx, 'modelli.salva', { id: m.id, versione: rn.versione, tipo: 'materiali', nome: 'Cantelmo 2026', dati: { sezioni: [{ id: 's1', nome: 'FOH', righe: [{ id: 'x', voce: 'Stagebox', qta: '1' }] }] } }, env.token));
  assert.equal(agg.voci, 1);
  assert.equal(call(env.ctx, 'modelli.salva', { id: m.id, versione: rn.versione, tipo: 'materiali', nome: 'Cantelmo 2026', dati: LISTA }, env.token).error.code, 'CONFLICT');
  const d1 = ok(call(env.ctx, 'modelli.duplica', { id: m.id }, env.token));
  const d2 = ok(call(env.ctx, 'modelli.duplica', { id: m.id }, env.token));
  assert.deepEqual([d1.nome, d2.nome], ['Cantelmo 2026 (copia)', 'Cantelmo 2026 (copia 2)']);
  assert.equal(ok(call(env.ctx, 'modelli.get', { id: d1.id }, env.token)).dati.sezioni[0].righe[0].voce, 'Stagebox');
  ok(call(env.ctx, 'modelli.elimina', { id: d1.id }, env.token));
  assert.equal(call(env.ctx, 'modelli.get', { id: d1.id }, env.token).error.code, 'NOT_FOUND');
  assert.ok(!ok(call(env.ctx, 'modelli.lista', { tipo: 'materiali' }, env.token)).modelli.some(x => x.id === d1.id));
  const tab = rows(env, 'modelli'), col = (k) => tab[0].indexOf(k);
  assert.equal(tab.find(x => x[col('id')] === d1.id)[col('eliminato')], 'TRUE');
});

test('eventi passati: il menu propone i documenti di altri eventi e li restituisce in forma di modello', () => {
  const env = boot();
  const a = assicura(env, 'Cantelmo');
  const b = assicura(env, 'Festival · giorno 1');
  ok(salvaDoc(env, a.id, 'materiali', '0', LISTA));
  const l = ok(call(env.ctx, 'modelli.lista', { tipo: 'materiali', escludi_produzione: b.id }, env.token));
  assert.equal(l.recenti.length, 1);
  assert.equal(l.recenti[0].produzione_id, a.id);
  assert.match(l.recenti[0].titolo, /^Cantelmo/);
  assert.equal(l.recenti[0].voci, 2);
  // dalla stessa produzione non si propone se stessa
  assert.equal(ok(call(env.ctx, 'modelli.lista', { tipo: 'materiali', escludi_produzione: a.id }, env.token)).recenti.length, 0);
  const g = ok(call(env.ctx, 'modelli.get', { produzione_id: a.id, tipo: 'materiali' }, env.token));
  assert.deepEqual(g.dati.sezioni[0].righe.map(r => [r.voce, r.preso]), [['Mixer', ''], ['DI Box', '']]);
});

test('permessi: il Viewer non vede né usa i modelli; con il permesso "modifica" sì', () => {
  const env = boot();
  const m = ok(call(env.ctx, 'modelli.salva', { tipo: 'materiali', nome: 'Base', dati: LISTA }, env.token));
  const v = utente(env, 'v@example.com', 'VIEWER');
  for (const [azione, p] of [['modelli.lista', {}], ['modelli.get', { id: m.id }], ['modelli.salva', { tipo: 'materiali', nome: 'X', dati: LISTA }],
    ['modelli.rinomina', { id: m.id, nome: 'Y' }], ['modelli.duplica', { id: m.id }], ['modelli.elimina', { id: m.id }]]) {
    assert.equal(call(env.ctx, azione, p, v).error.code, 'FORBIDDEN', azione);
  }
  const vm = utente(env, 'vm@example.com', 'VIEWER', { permessi_extra: ['modifica'] });
  assert.equal(ok(call(env.ctx, 'modelli.lista', { tipo: 'materiali' }, vm)).modelli.length, 1);
});
