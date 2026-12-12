import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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

/**
 * 0.15.0 · Due calendari (CoolClub PRODUZIONE + Cantelmo PRODUZIONE), entrambi in sola lettura. Dati veri del 1/12/2026
 * (titoli e descrizioni copiati dai calendari), spostati a giorni relativi a oggi.
 */
const impostaCal = (env, cal) => { env.state.calendar.events = cal; };
const evTitolo = (env, t, token = env.token) => eventi(env, token).filter(e => e.titolo === t);
const uno = (env, t, token) => { const l = evTitolo(env, t, token); assert.equal(l.length, 1, t + ': ' + l.length); return l[0]; };
const dettaglio = (env, id, token = env.token) => ok(call(env.ctx, 'eventi.get', { id }, token));
const cantelmo = (env, list) => { env.state.cantelmo.events = list; };
const FONTE = 'Fonte: Calendario Cantelmo 2026-2027';

const coolclub = () => [
  tutto('cc-adisu', 'Cantelmo: Festa ADISU', 3, 4, { location: 'Officine Cantelmo, Lecce', description: FONTE + '\nFederico', color: '11' }),
  tutto('cc-cecilia', 'Cantelmo: Cecilia Forastieri - standup', 5, 6, { location: 'Officine Cantelmo, Lecce', description: FONTE }),
  orario('cc-legacoop', 'Cantelmo: Legacoop', 5, '09:30', 5, '17:30', { location: 'Officine Cantelmo, Lecce', description: 'Sala Vetri. ' + FONTE }),
  orario('cc-mediateca', 'Mediateca: Legacoop', 5, '09:30', 5, '17:30', { location: 'Mediateca, Officine Cantelmo, Lecce', description: FONTE }),
  tutto('cc-intima', 'Cantelmo: Intima by HOLO', 6, 7, { location: 'Officine Cantelmo, Lecce', description: FONTE }),
  tutto('cc-semar', 'Cantelmo: Semar', 8, 9, { location: 'Officine Cantelmo, Lecce', description: FONTE }),
  tutto('cc-mercatini', 'Cantelmo: Mercatini di Natale', 7, 9, { location: 'Officine Cantelmo, Lecce', description: FONTE })
];
const ct = () => [
  orario('ct-adisu', 'Festa Adisu', 3, '19:00', 4, '00:00', { description: 'Load in: 18:00\nStart: 19:00\nFine: 00:00\n\nSet up dj set + 1 cassa spia' }),
  tutto('ct-cecilia', 'Cecilia Forastieri', 5, 6, { description: "Impianto Dap + 1 mic + asta + luci per illuminare l'artista (si esibirà davanti alle paratie nere)\nload in: 19:00\ninizio: 21:00\nfine: 00:00" }),
  tutto('ct-intima', 'Intima ', 6, 7, { description: 'Fender con 3 mic' }),
  orario('ct-coro', 'Concerto Coro', 7, '20:30', 7, '21:30', { description: '4 mic a condensatore + 2 mic plamari wireless + 1 mic ad archetto + 1 monitor da palco + mixer + luci bianche colorate [conv. tecnico: 19:00]' }),
  tutto('ct-semar', 'SEMAR', 8, 9, { description: 'Set up dj set + utilizzo proiettore\nload in: 19:00\nstart: 21:00\nfine: 02:00' })
];
function bootDue({ conCantelmo = true } = {}) {
  const env = boot(coolclub());
  utente(env, 'federico@example.com', 'Federico Bianchi');
  if (conCantelmo) cantelmo(env, ct());
  return env;
}
/**
 * Un evento CoolClub di Cantelmo che era già in CTRL prima della 0.18.0 (creato dalla vecchia sincronizzazione, senza corrispondente in
 * Cantelmo PRODUZIONE). Da 0.18.0 un evento così non nasce più: per provare il comportamento di quelli esistenti si inserisce a mano.
 */
function vecchio(env, e) {
  env.ctx.Db.insert('eventi', {
    id: 'ev_old_' + e.id, origine: 'calendar', cal_key: e.id, cal_key_cantelmo: '', titolo: e.title, data: e.start, data_fine: e.start,
    stato: 'attivo', versione: '1', fonti: 'coolclub', creato_il: '2026-12-01T10:00:00', creato_da: 'calendar', aggiornato_il: '2026-12-01T10:00:00', aggiornato_da: 'calendar'
  });
}
function utente(env, email, nome, ruolo = 'PRODUCTION') { ok(call(env.ctx, 'utenti.save', { email, nome, ruolo }, env.token)); }

test('somiglianza dei titoli: i casi reali dei due calendari', () => {
  const env = boot([]);
  const s = env.ctx.CalendarSync.somiglianza;
  for (const [a, b] of [['Cantelmo: Festa ADISU', 'Festa Adisu'], ['Cantelmo: Cecilia Forastieri - standup', 'Cecilia Forastieri'],
    ['Cantelmo: Intima by HOLO', 'Intima '], ['Cantelmo: Semar', 'SEMAR'], ['Cantelmo: Angelo Amaro - standup', 'Angelo Amaro'],
    ['Cantelmo: Capodanno Mena', 'CAPODANNO MENA'], ['Cantelmo: Carmine Del Grosso', 'Carmine Del Grosso']]) {
    assert.ok(s(a, b) >= 0.75, `${a} = ${b}: ${s(a, b)}`);
  }
  for (const [a, b] of [['Cantelmo: Legacoop', 'Cecilia Forastieri'], ['Mediateca: Legacoop', 'Cecilia Forastieri'], ['Cantelmo: Mercatini di Natale', 'Concerto Coro'],
    ['Castello volante: scar', 'SEMAR'], ['Cantelmo: Legacoop', 'Intima ']]) {
    assert.ok(s(a, b) < 0.4, `${a} ≠ ${b}: ${s(a, b)}`);
  }
  const o = env.ctx.CalendarSync.oraScritta;
  assert.equal(o('Load in: 18:00\nStart: 19:00', ['\\bload\\s*-?\\s*in\\b']), '18:00');
  assert.equal(o('… luci bianche colorate [conv. tecnico: 19:00]', ['\\bload\\s*-?\\s*in\\b', '\\bconv\\.?\\s*tecnico\\b']), '19:00');
  assert.equal(o('load in: 9.30', ['\\bload\\s*-?\\s*in\\b']), '09:30');
  assert.equal(o('a fine serata', ['\\bfine\\b']), '');
});

test('unione: un evento per coppia, dati da Cantelmo (titolo con "Cantelmo: "), luogo e colore da CoolClub, descrizione CoolClub sotto', () => {
  const env = bootDue();
  const r = sync(env);
  assert.equal(r.uniti, 4);
  assert.equal(r.saltati, 3, 'Legacoop, Mediateca e Mercatini riguardano Cantelmo ma non sono in Cantelmo PRODUZIONE');
  assert.deepEqual(r.cantelmo, { letti: 5 });
  const tutti = eventi(env);
  assert.equal(tutti.length, 5, 'i quattro uniti + Concerto Coro: ' + tutti.map(e => e.titolo).join(' | '));
  for (const vecchio of ['Cantelmo: Festa ADISU', 'Cantelmo: Cecilia Forastieri - standup', 'Cantelmo: Intima by HOLO', 'Cantelmo: Semar']) assert.equal(evTitolo(env, vecchio).length, 0, vecchio);

  const adisu = uno(env, 'Cantelmo: Festa Adisu');
  assert.equal(adisu.fonti, 'coolclub+cantelmo');
  assert.equal(adisu.luogo, 'Officine Cantelmo, Lecce');
  assert.equal(adisu.colore, '#d50000', 'colore di CoolClub');
  assert.equal(adisu.descrizione, 'Load in: 18:00\nStart: 19:00\nFine: 00:00\n\nSet up dj set + 1 cassa spia\n\n— Da CoolClub PRODUZIONE —\n' + FONTE + '\nFederico');
  assert.deepEqual([adisu.ora_inizio, adisu.ora_fine], ['18:00', '00:00']);
  assert.equal(adisu.giorni.length, 1);
  assert.deepEqual([adisu.giorni[0].ora_inizio, adisu.giorni[0].ora_fine], ['18:00', '00:00']);
  assert.match(dettaglio(env, adisu.id).orari_nota, /inizia alle 19:00, la descrizione dice Load-in 18:00/);

  // tutto il giorno con orari scritti: una giornata sola anche oltre mezzanotte
  const semar = uno(env, 'Cantelmo: SEMAR');
  assert.deepEqual([semar.data, semar.data_fine, semar.ora_inizio, semar.ora_fine], [isoDay(8), isoDay(8), '19:00', '02:00']);
  assert.equal(semar.giorni.length, 1);
  assert.equal(dettaglio(env, semar.id).orari_nota, '', 'nessuna differenza: è un evento tutto il giorno');
  const cecilia = uno(env, 'Cantelmo: Cecilia Forastieri');
  assert.deepEqual([cecilia.ora_inizio, cecilia.ora_fine], ['19:00', '00:00']);
  const intima = uno(env, 'Cantelmo: Intima');
  assert.deepEqual([intima.ora_inizio, intima.ora_fine, intima.giorni[0].ora_inizio], ['', '', '']);

  // solo in Cantelmo: evento nuovo, luogo predefinito, colore del calendario Cantelmo, conv. tecnico come Load-in
  const coro = uno(env, 'Cantelmo: Concerto Coro');
  assert.equal(coro.fonti, 'cantelmo');
  assert.equal(coro.luogo, 'Officine Cantelmo, Lecce');
  assert.equal(coro.colore, '#b39ddb');
  assert.deepEqual([coro.ora_inizio, coro.ora_fine], ['19:00', '21:30']);
  assert.match(dettaglio(env, coro.id).orari_nota, /inizia alle 20:30/);

  // Legacoop, Mediateca e Mercatini sono solo in CoolClub PRODUZIONE: per Cantelmo non servono, non entrano in CTRL
  for (const t of ['Cantelmo: Legacoop', 'Mediateca: Legacoop', 'Cantelmo: Mercatini di Natale']) assert.equal(evTitolo(env, t).length, 0, t);
  assert.ok(!eventi(env).some(e => dettaglio(env, e.id).doppione), 'nessun possibile doppione');

  // lo staff nominato nella descrizione CoolClub resta proposto
  const s = ok(call(env.ctx, 'staff.evento', { evento_id: adisu.id }, env.token));
  assert.deepEqual(s.proposte.map(p => p.email), ['federico@example.com']);

  // una seconda sincronizzazione non cambia niente
  const r2 = sync(env);
  assert.deepEqual([r2.creati, r2.aggiornati, r2.uniti, r2.rimossi, r2.saltati], [0, 0, 0, 0, 3]);
});

test('unione di un evento già lavorato: resta lo stesso evento (id, note, documenti); Cantelmo sostituisce le correzioni fatte prima, quelle dopo restano', () => {
  const env = bootDue({ conCantelmo: false });
  vecchio(env, coolclub()[0]);   // già in CTRL da prima della 0.18.0
  sync(env);
  const prima = uno(env, 'Cantelmo: Festa ADISU');
  const corr = ok(call(env.ctx, 'eventi.update', { id: prima.id, versione: prima.versione, luogo: 'Sala Grande, Officine Cantelmo' }, env.token));
  ok(call(env.ctx, 'eventi.update', { id: prima.id, versione: corr.versione, note: 'Carico dal retro' }, env.token));
  const prod = ok(call(env.ctx, 'produzione.assicura', { evento_id: prima.id }, env.token));
  // orario della giornata corretto a mano prima che arrivasse Cantelmo
  const g0 = dettaglio(env, prima.id).giorni[0];
  ok(call(env.ctx, 'giorni.salva', { id: g0.id, versione: g0.versione, ora_inizio: '19:00', ora_fine: '23:30' }, env.token));
  assert.equal(dettaglio(env, prima.id).giorni[0].origine_orario, 'manuale');

  cantelmo(env, ct());
  sync(env);
  const dopo = uno(env, 'Cantelmo: Festa Adisu');
  assert.equal(dopo.id, prima.id);
  const d = dettaglio(env, dopo.id);
  assert.equal(d.luogo, 'Officine Cantelmo, Lecce', 'la correzione fatta prima lascia il posto ai dati dei calendari');
  assert.deepEqual(d.correzioni, {});
  assert.deepEqual([d.giorni[0].ora_inizio, d.giorni[0].ora_fine, d.giorni[0].origine_orario], ['18:00', '00:00', 'calendario']);
  assert.ok(rows(env, 'storico').some(x => x.evento_id === prima.id && x.azione === 'orario_calendario' && x.email === 'calendar'));
  assert.equal(d.note, 'Carico dal retro', 'note, documenti e staff restano');
  assert.equal(d.produzione_id, prod.id);

  // correzioni fatte DOPO l'unione: restano anche alle sincronizzazioni successive
  ok(call(env.ctx, 'eventi.update', { id: d.id, versione: d.versione, luogo: 'Sala Grande' }, env.token));
  const g1 = dettaglio(env, d.id).giorni[0];
  ok(call(env.ctx, 'giorni.salva', { id: g1.id, versione: g1.versione, ora_inizio: '17:30', ora_fine: '00:00' }, env.token));
  sync(env);
  const fine = dettaglio(env, d.id);
  assert.equal(fine.luogo, 'Sala Grande');
  assert.equal(fine.giorni[0].ora_inizio, '17:30');
});

test('Unisci a mano un evento CoolClub già lavorato con uno di Cantelmo: le correzioni fatte prima cadono anche qui', () => {
  const env = boot([tutto('cc-k1', 'Cantelmo: Karaoke Indie', 4, 5), tutto('cc-k2', 'Cantelmo: Karaoke Indie', 4, 5, { description: 'Seconda sala' })]);
  env.state.calendar.events.forEach(e => vecchio(env, e));
  sync(env);
  const [k1] = evTitolo(env, 'Cantelmo: Karaoke Indie');
  const g = dettaglio(env, k1.id).giorni[0];
  ok(call(env.ctx, 'giorni.salva', { id: g.id, versione: g.versione, ora_inizio: '21:00', ora_fine: '23:00' }, env.token));
  const e = dettaglio(env, k1.id);
  ok(call(env.ctx, 'eventi.update', { id: e.id, versione: e.versione, note: 'tecnico: Luca' }, env.token));
  cantelmo(env, [tutto('ct-k', 'Karaoke Indie', 4, 5, { description: 'load in: 20:00\nfine: 01:00' })]);
  sync(env);
  const doppio = evTitolo(env, 'Cantelmo: Karaoke Indie').find(x => x.fonti === 'cantelmo');
  const u = ok(call(env.ctx, 'eventi.unisci', { id: doppio.id, con: k1.id }, env.token));
  assert.equal(u.id, k1.id, 'resta l\'evento CoolClub con le note');
  assert.deepEqual([u.giorni[0].ora_inizio, u.giorni[0].ora_fine, u.giorni[0].origine_orario], ['20:00', '01:00', 'calendario']);
});

test('un evento sparisce dai calendari: Cantelmo PRODUZIONE comanda e ciò che è eliminato non torna mai più', () => {
  const env = bootDue();
  vecchio(env, coolclub()[6]);   // Mercatini: solo CoolClub, già in CTRL da prima della 0.18.0
  sync(env);
  const id = uno(env, 'Cantelmo: Festa Adisu').id;
  ok(call(env.ctx, 'staff.gestisci', { evento_id: id, azione: 'aggiungi', email: 'federico@example.com' }, env.token));
  // tolto solo da CoolClub: resta, con i dati di Cantelmo
  impostaCal(env, coolclub().filter(x => x.id !== 'cc-adisu'));
  sync(env);
  let e = dettaglio(env, id);
  assert.deepEqual([e.stato, e.titolo, e.fonti], ['attivo', 'Cantelmo: Festa Adisu', 'cantelmo']);
  assert.equal(e.descrizione.includes('Da CoolClub'), false);
  impostaCal(env, coolclub());
  sync(env);
  assert.equal(dettaglio(env, id).fonti, 'coolclub+cantelmo');

  // tolto da Cantelmo PRODUZIONE: CoolClub lo ha ancora, ma per Cantelmo non serve più. Sparisce anche se ha tecnici assegnati
  cantelmo(env, ct().filter(x => x.id !== 'ct-adisu'));
  assert.equal(sync(env).rimossi, 1);
  assert.equal(evTitolo(env, 'Cantelmo: Festa Adisu').length, 0);
  assert.equal(evTitolo(env, 'Cantelmo: Festa ADISU').length, 0, 'e CoolClub non lo ricrea');
  assert.equal(call(env.ctx, 'eventi.get', { id }, env.token).error.code, 'NOT_FOUND');
  assert.ok(rows(env, 'storico').some(s => s.evento_id === id && s.azione === 'eliminato'));
  assert.equal(sync(env).rimossi, 0, 'la lapide non si tocca più');

  // ricompare in Cantelmo PRODUZIONE: eliminato resta eliminato, per sempre
  cantelmo(env, ct());
  const r3 = sync(env);
  assert.equal(r3.riattivati, 0);
  assert.deepEqual([r3.creati, r3.uniti], [0, 0]);
  assert.equal(call(env.ctx, 'eventi.get', { id }, env.token).error.code, 'NOT_FOUND');
  assert.equal(evTitolo(env, 'Cantelmo: Festa Adisu').length, 0);

  // sparito da tutti i calendari da cui arrivava (qui solo Cantelmo): tolto, e se ricompare non torna
  const coro = uno(env, 'Cantelmo: Concerto Coro').id;
  cantelmo(env, ct().filter(x => x.id !== 'ct-coro'));
  assert.equal(sync(env).rimossi, 1);
  cantelmo(env, ct());
  assert.equal(sync(env).riattivati, 0);
  assert.equal(call(env.ctx, 'eventi.get', { id: coro }, env.token).error.code, 'NOT_FOUND');

  // un evento solo CoolClub già in CTRL: sparito dal calendario, tolto; ricompare, non torna
  assert.equal(uno(env, 'Cantelmo: Mercatini di Natale').fonti, 'coolclub');
  impostaCal(env, coolclub().filter(x => x.id !== 'cc-mercatini'));
  assert.equal(sync(env).rimossi, 1);
  assert.equal(evTitolo(env, 'Cantelmo: Mercatini di Natale').length, 0);
  impostaCal(env, coolclub());
  const r4 = sync(env);
  assert.equal(r4.riattivati, 0);
  assert.equal(evTitolo(env, 'Cantelmo: Mercatini di Natale').length, 0);

  // eliminato dall'Owner dal sito: resta eliminato
  const cec = uno(env, 'Cantelmo: Cecilia Forastieri').id;
  ok(call(env.ctx, 'eventi.elimina', { id: cec }, env.token));
  sync(env);
  assert.equal(call(env.ctx, 'eventi.get', { id: cec }, env.token).error.code, 'NOT_FOUND');
});

test('Cantelmo non raggiungibile o non configurato: CoolClub si sincronizza, nulla di Cantelmo si annulla, l\'errore è nello stato', () => {
  const env = bootDue();
  sync(env);
  const id = uno(env, 'Cantelmo: Festa Adisu').id;
  const coro = uno(env, 'Cantelmo: Concerto Coro').id;
  env.state.cantelmo.errore = 'Servizio non disponibile';
  impostaCal(env, coolclub().concat([tutto('cc-nuovo', 'Cantelmo: Ricercatori alla Spina', 10, 11), tutto('cc-prove', 'Prove audio', 10, 11)]));
  const r = sync(env);
  assert.match(r.cantelmo.errore, /non riuscita: Servizio non disponibile/);
  assert.equal(r.creati, 1, 'CoolClub continua con gli eventi che non riguardano Cantelmo');
  assert.equal(evTitolo(env, 'Prove audio').length, 1);
  assert.equal(evTitolo(env, 'Cantelmo: Ricercatori alla Spina').length, 0, 'con Cantelmo non leggibile non si sa se serve: non entra');
  assert.equal(r.saltati, 4, 'Legacoop, Mediateca, Mercatini e Ricercatori');
  assert.deepEqual([dettaglio(env, id).titolo, dettaglio(env, id).stato, dettaglio(env, coro).stato], ['Cantelmo: Festa Adisu', 'attivo', 'attivo']);
  env.state.cantelmo.errore = '';
  env.state.cantelmo.irraggiungibile = true;
  assert.match(sync(env).cantelmo.errore, /non raggiungibile/);
  assert.equal(dettaglio(env, coro).stato, 'attivo');
  env.ctx.Config.setAll({ CALENDAR_ID_CANTELMO: '' });
  assert.match(sync(env).cantelmo.errore, /non configurato/);
  assert.equal(dettaglio(env, coro).stato, 'attivo');
});

test('abbinamento: un solo candidato simile si unisce da solo; più candidati uguali → separato e possibile doppione (solo Owner); Unisci e "Sono eventi diversi"', () => {
  const env = boot([
    tutto('cc-k1', 'Cantelmo: Karaoke Indie', 4, 5, { description: FONTE }),
    tutto('cc-k2', 'Cantelmo: Karaoke Indie', 4, 5, { description: 'Seconda sala' }),
    tutto('cc-m1', 'Cantelmo: Magic Show', 8, 9, { description: FONTE }),
    tutto('cc-m2', 'Cantelmo: Magic Show', 8, 9, { description: 'Seconda sala' }),
    tutto('cc-serata', 'Cantelmo: Serata Karaoke Notte', 6, 7, { description: FONTE }),
    tutto('cc-opz', 'Cantelmo: Opzione Coolclub (TBC)', 10, 11, { description: 'Da confermare. ' + FONTE })
  ]);
  utente(env, 'viewer@example.com', 'Vera Viewer', 'VIEWER');
  env.state.calendar.events.forEach(e => vecchio(env, e));   // tutti già in CTRL da prima della 0.18.0
  cantelmo(env, [tutto('ct-k', 'Karaoke Indie', 4, 5, { description: 'load in: 20:00\nfine: 01:00' }),
    tutto('ct-m', 'Magic Show', 8, 9, { description: 'load in: 19:00' }),
    tutto('ct-serata', 'Karaoke Notte Indie', 6, 7, { description: 'load in: 19:30' }),
    tutto('ct-cc', 'Coolclub party', 10, 11, { description: 'load in: 19:00' })]);
  const r = sync(env);
  // titoli non identici ma stesso giorno e un solo candidato: stesso evento, nessun doppione da controllare
  assert.equal(r.uniti, 1);
  assert.equal(uno(env, 'Cantelmo: Karaoke Notte Indie').fonti, 'coolclub+cantelmo');
  assert.equal(evTitolo(env, 'Cantelmo: Serata Karaoke Notte').length, 0);
  // "coolclub" non è una parola che distingue: "Opzione Coolclub" e "Coolclub party" non si abbinano né si segnalano
  assert.equal(uno(env, 'Cantelmo: Coolclub party').fonti, 'cantelmo');
  assert.equal(uno(env, 'Cantelmo: Opzione Coolclub (TBC)').fonti, 'coolclub');
  assert.ok(!dettaglio(env, uno(env, 'Cantelmo: Coolclub party').id).doppione);
  // due candidati uguali: non si sa quale, separato e segnalato
  assert.equal(r.doppioni, 2);
  const k = evTitolo(env, 'Cantelmo: Karaoke Indie').find(e => e.fonti === 'cantelmo');
  assert.equal(evTitolo(env, 'Cantelmo: Karaoke Indie').length, 3, 'due CoolClub + uno Cantelmo, non uniti');
  const d = dettaglio(env, k.id);
  assert.ok(d.doppione && /Karaoke Indie/.test(d.doppione.titolo));
  const viewer = login(env, 'viewer@example.com');
  ok(call(env.ctx, 'staff.gestisci', { evento_id: k.id, azione: 'aggiungi', email: 'viewer@example.com' }, env.token));
  const dv = dettaglio(env, k.id, viewer);
  assert.equal(dv.doppione, undefined);
  assert.equal(dv.orari_nota, undefined);
  assert.equal(call(env.ctx, 'eventi.unisci', { id: k.id, con: d.doppione.id }, viewer).error.code, 'FORBIDDEN');

  // Unisci: resta l'evento CoolClub (k.id ha staff: resta k.id), l'altro si archivia; dati da Cantelmo
  const u = ok(call(env.ctx, 'eventi.unisci', { id: k.id, con: d.doppione.id }, env.token));
  assert.equal(u.id, k.id, 'resta quello con lo staff');
  assert.equal(u.fonti, 'coolclub+cantelmo');
  assert.deepEqual([u.ora_inizio, u.ora_fine], ['20:00', '01:00']);
  assert.equal(dettaglio(env, d.doppione.id).stato, 'archiviato');
  assert.ok(!dettaglio(env, u.id).doppione);
  sync(env);
  assert.equal(evTitolo(env, 'Cantelmo: Karaoke Indie').filter(e => e.stato !== 'archiviato').length, 2, 'niente rinasce');

  // "Sono eventi diversi" toglie la segnalazione per sempre
  const magic = evTitolo(env, 'Cantelmo: Magic Show').find(e => e.fonti === 'cantelmo');
  assert.ok(dettaglio(env, magic.id).doppione);
  ok(call(env.ctx, 'eventi.diversi', { id: magic.id }, env.token));
  sync(env);
  assert.ok(!dettaglio(env, magic.id).doppione);
  assert.equal(evTitolo(env, 'Cantelmo: Magic Show').length, 3);
});

test('regola Cantelmo: un evento CoolClub che riguarda Cantelmo entra solo se è anche in Cantelmo PRODUZIONE', () => {
  const R = (titolo, luogo = '') => dopo.ctx.CalendarSync.riguardaCantelmo({ titolo, luogo });
  const dopo = boot([
    tutto('cc-a', 'Cantelmo: Poetry Slam', 3, 4, { location: 'Officine Cantelmo, Lecce' }),
    tutto('cc-b', 'Mediateca: Legacoop', 3, 4),
    tutto('cc-c', 'Cantelmo Maria Mazzotta', 5, 6),
    tutto('cc-d', 'Serata privata', 5, 6, { location: 'Officine Cantelmo, Lecce' }),
    tutto('cc-e', 'Cena con Delitto', 5, 6),
    tutto('cc-f', 'Brancaleone Project', 7, 8, { location: 'MAITO, Via Matteotti, Maglie' }),
    tutto('cc-g', 'Cantelmo: Concerto Coro', 9, 10, { location: 'Officine Cantelmo, Lecce' }),
    tutto('cc-h', 'Cantelmo: Magic Show', 12, 13, { location: 'Officine Cantelmo, Lecce' })
  ]);
  // il criterio: titolo che inizia con Cantelmo o Mediateca, oppure luogo con Cantelmo
  for (const [t, l, atteso] of [['Cantelmo: Poetry Slam', '', true], ['Cantelmo Maria Mazzotta', '', true], ['Mediateca: Legacoop', '', true], ['mediateca ordine avv.', '', true],
    ['Cantelmo: Winterparty CoolClub', 'Officine Cantelmo, Lecce', true], ['Serata privata', 'Officine Cantelmo, Lecce', true],
    ['Cena con Delitto', '', false], ['Brancaleone Projext (Imaie Uasc)', 'MAITO, Maglie', false], ['Tagliatelle: yaraka', '', false], ['Convegno MUSEO CASTROMEDIANO', '', false], ['Festa a Cantelmo', '', false]]) {
    assert.equal(R(t, l), atteso, t + ' / ' + l);
  }
  cantelmo(dopo, [tutto('ct-g', 'Concerto Coro', 9, 10, { description: 'load in: 19:00' }),
    tutto('ct-h1', 'Magic Show', 12, 13, { description: 'load in: 19:00' }), tutto('ct-h2', 'Magic Show', 12, 13, { description: 'load in: 20:00' })]);
  const r = sync(dopo);
  // Cena con Delitto e Brancaleone (non riguardano Cantelmo) sono già entrati alla prima lettura; ora Concerto Coro e i due Magic Show di Cantelmo
  assert.equal(r.creati, 3);
  assert.equal(r.uniti, 1, 'Concerto Coro: CoolClub e Cantelmo sono lo stesso evento');
  assert.equal(r.saltati, 5, 'Poetry Slam, Legacoop, Maria Mazzotta, Serata privata, Magic Show (due candidati: non si sa quale)');
  for (const t of ['Cena con Delitto', 'Brancaleone Project']) assert.equal(uno(dopo, t).fonti, 'coolclub', t);
  assert.equal(uno(dopo, 'Cantelmo: Concerto Coro').fonti, 'coolclub+cantelmo');
  for (const t of ['Cantelmo: Poetry Slam', 'Mediateca: Legacoop', 'Cantelmo Maria Mazzotta', 'Serata privata']) assert.equal(evTitolo(dopo, t).length, 0, t);
  assert.equal(evTitolo(dopo, 'Cantelmo: Magic Show').length, 2, 'solo i due di Cantelmo, mai quello di CoolClub');
  assert.ok(evTitolo(dopo, 'Cantelmo: Magic Show').every(e => e.fonti === 'cantelmo'));

  // quando l'evento compare anche in Cantelmo PRODUZIONE entra, unito, al primo giro
  cantelmo(dopo, [tutto('ct-g', 'Concerto Coro', 9, 10, { description: 'load in: 19:00' }), tutto('ct-a', 'Poetry Slam', 3, 4, { description: 'load in: 20:00' })]);
  const r2 = sync(dopo);
  assert.equal(r2.saltati, 4, 'Poetry Slam non è più saltato');
  assert.equal(uno(dopo, 'Cantelmo: Poetry Slam').fonti, 'coolclub+cantelmo');

  // gli eventi di CoolClub già in CTRL da prima (con tecnici) restano e continuano a sincronizzarsi dal loro calendario
  const vecchioEv = tutto('cc-k', 'Cantelmo: Karaoke Indie', 14, 15, { location: 'Officine Cantelmo, Lecce' });
  vecchio(dopo, vecchioEv);
  impostaCal(dopo, dopo.state.calendar.events.concat([vecchioEv]));
  sync(dopo);
  const k = uno(dopo, 'Cantelmo: Karaoke Indie');
  utente(dopo, 'federico@example.com', 'Federico Bianchi');
  ok(call(dopo.ctx, 'staff.gestisci', { evento_id: k.id, azione: 'aggiungi', email: 'federico@example.com' }, dopo.token));
  impostaCal(dopo, dopo.state.calendar.events.map(e => e.id === 'cc-k' ? { ...e, title: 'Cantelmo: Karaoke Indie Night' } : e));
  const r3 = sync(dopo);
  assert.equal(r3.rimossi, 0);
  const k2 = dettaglio(dopo, k.id);
  assert.deepEqual([k2.stato, k2.titolo, k2.staff.length], ['attivo', 'Cantelmo: Karaoke Indie Night', 1]);
});

test('0.18.1 · un evento già staccato da Cantelmo prima della 0.18.0 (chiave Cantelmo rimasta nella riga, fonti = coolclub) non viene tolto', () => {
  const env = boot([tutto('cc-p', 'Cantelmo: Poetry Slam', 5, 6, { location: 'Officine Cantelmo, Lecce', description: FONTE })]);
  // la vecchia sincronizzazione, quando Cantelmo aveva tolto l'evento, lasciava cal_key_cantelmo nella riga e portava fonti a "coolclub"
  env.ctx.Db.insert('eventi', { id: 'ev_poetry', origine: 'calendar', cal_key: 'cc-p', cal_key_cantelmo: 'ct-vecchio', titolo: 'Cantelmo: Poetry Slam', data: isoDay(5), data_fine: isoDay(5),
    stato: 'attivo', versione: '1', fonti: 'coolclub', creato_il: '2026-12-01T10:00:00', creato_da: 'calendar', aggiornato_il: '2026-12-01T10:00:00', aggiornato_da: 'calendar' });
  utente(env, 'federico@example.com', 'Federico Bianchi');
  ok(call(env.ctx, 'staff.gestisci', { evento_id: 'ev_poetry', azione: 'aggiungi', email: 'federico@example.com' }, env.token));
  const r = sync(env);
  assert.equal(r.rimossi, 0);
  assert.deepEqual([dettaglio(env, 'ev_poetry').stato, dettaglio(env, 'ev_poetry').staff.length], ['attivo', 1]);
  assert.equal(sync(env).rimossi, 0, 'neanche alla sincronizzazione dopo');
});

test('Unisci rifiuta se tutti e due gli eventi hanno già lavoro dentro; Separa divide un evento unito e non si riunisce da solo', () => {
  const env = bootDue();
  sync(env);
  const adisu = uno(env, 'Cantelmo: Festa Adisu');
  const s = ok(call(env.ctx, 'eventi.separa', { id: adisu.id }, env.token));
  assert.equal(s.titolo, 'Cantelmo: Festa ADISU');
  assert.equal(s.fonti, 'coolclub');
  const nuovo = uno(env, 'Cantelmo: Festa Adisu');
  assert.notEqual(nuovo.id, adisu.id);
  assert.equal(nuovo.fonti, 'cantelmo');
  assert.ok(!dettaglio(env, nuovo.id).doppione, 'separati a mano: non si segnala come doppione');
  sync(env);
  assert.equal(uno(env, 'Cantelmo: Festa Adisu').id, nuovo.id);
  assert.equal(uno(env, 'Cantelmo: Festa ADISU').id, adisu.id);
  // tutti e due con note: Unisci si rifiuta
  for (const id of [adisu.id, nuovo.id]) { const e = dettaglio(env, id); ok(call(env.ctx, 'eventi.update', { id, versione: e.versione, note: 'x' }, env.token)); }
  const r = call(env.ctx, 'eventi.unisci', { id: nuovo.id, con: adisu.id }, env.token);
  assert.equal(r.error.code, 'INVALID');
  assert.match(r.error.message, /archiviane uno a mano/);
});

test('i calendari si leggono soltanto: nessun metodo di scrittura viene chiamato', () => {
  const env = bootDue();
  sync(env);
  const cal = env.ctx.CalendarApp.getCalendarById(env.state.props.CALENDAR_ID_CANTELMO);
  assert.deepEqual(Object.keys(cal).sort(), ['getColor', 'getEvents']);
  const codice = fs.readFileSync(new URL('../../backend/src/21_CalendarSync.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../../backend/src/20_Events.js', import.meta.url), 'utf8');
  assert.ok(!/createEvent|createAllDayEvent|deleteEvent|setTitle|setDescription|setTime|setLocation|setColor/.test(codice), 'nessuna scrittura sui calendari nel codice');
});
