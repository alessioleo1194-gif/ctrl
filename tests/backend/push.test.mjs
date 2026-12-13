/**
 * 0.19.0 · Notifiche push: registro dei telefoni, promemoria della sera prima (evento, load-in, tecnici),
 * destinatari (tecnici del giorno + Owner + Production, sempre), eventi esclusi, esito dell'invio.
 * La funzione Netlify è simulata da UrlFetchApp: qui si prova solo ciò che parte da Apps Script.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend, call } from '../mocks/google.mjs';

const ADMIN = 'admin@example.com';
const DB = '1QULIEIzC0ckd7oZ9aeNvyObtM3vNA-5P-hEVDBQpO4I';

const isoDay = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86400000));

function rome(day, hm) {
  for (const off of [0, 1, 2, 3]) {
    const d = new Date(`${day}T${hm}:00Z`);
    d.setUTCHours(d.getUTCHours() - off);
    const f = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    if (f.replace(' ', 'T') === `${day}T${hm}`) return d.toISOString();
  }
  throw new Error('orario non trovabile');
}
const orario = (id, title, giorno, da, a, extra = {}) => ({ id, title, allDay: false, start: rome(isoDay(giorno), da), end: rome(isoDay(giorno), a), description: '', ...extra });

function boot({ cal = [], cantelmo = [], segreto = true } = {}) {
  const env = loadBackend({ adminEmail: ADMIN, calendarEvents: cal, cantelmoEvents: cantelmo });
  env.ctx.setupProduzione();
  if (segreto) { env.state.props.PUSH_SECRET = 'segreto-di-prova'; env.ctx.Config.reset(); }
  env.token = login(env);
  return env;
}
function login(env, email = ADMIN) {
  env.state.cache.clear();
  call(env.ctx, 'auth.requestCode', { email });
  const code = env.state.mails.at(-1).subject.match(/(\d{6})/)[1];
  return call(env.ctx, 'auth.verifyCode', { email, code }).data.token;
}
const piano_ = (o) => JSON.parse(JSON.stringify(o));
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const rows = (env, name) => { const [h, ...r] = env.getSS(DB).getSheetByName(name).rows(); return r.map(a => Object.fromEntries(h.map((k, i) => [k, a[i]]))); };
const sync = (env) => ok(call(env.ctx, 'sync.run', {}, env.token));
const eventi = (env) => ok(call(env.ctx, 'eventi.list', {}, env.token));
const ev = (env, titolo) => eventi(env).find(e => e.titolo.startsWith(titolo));
const utente = (env, email, nome, ruolo) => { ok(call(env.ctx, 'utenti.save', { email, nome, ruolo }, env.token)); return login(env, email); };
const assegna = (env, titolo, email) => ok(call(env.ctx, 'staff.gestisci', { evento_id: ev(env, titolo).id, azione: 'aggiungi', email }, env.token));

const sub = (n) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/telefono${n}`,
  keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM'.slice(0, 60), auth: 'tBHItJI5svbpez7KI4CCXg' },
  dispositivo: `Telefono ${n}`
});
const attiva = (env, token, n) => ok(call(env.ctx, 'push.salva', sub(n), token));
const inviatiA = (env) => env.state.fetches.flatMap(f => JSON.parse(f.opts.payload).invii.map(i => ({ ep: i.sub.endpoint, titolo: i.notifica.title, testo: i.notifica.body })));

/** Squadra di prova: Alessio (Owner), Cesare (Production), Marco e Luca (Viewer). Un telefono a testa. */
function scenario(opts) {
  const env = boot(opts);
  const cesare = utente(env, 'cesare@example.com', 'Cesare Rossi', 'PRODUCTION');
  const marco = utente(env, 'marco@example.com', 'Marco Serra', 'VIEWER');
  const luca = utente(env, 'luca@example.com', 'Luca Bianchi', 'VIEWER');
  attiva(env, env.token, 1); attiva(env, cesare, 2); attiva(env, marco, 3); attiva(env, luca, 4);
  return { env, cesare, marco, luca };
}

test('senza segreto le notifiche sono spente: nessuna sottoscrizione, nessun invio', () => {
  const env = boot({ segreto: false });
  assert.equal(ok(call(env.ctx, 'push.stato', {}, env.token)).configurato, false);
  assert.equal(call(env.ctx, 'push.salva', sub(1), env.token).error.code, 'INVALID');
  assert.equal(call(env.ctx, 'push.prova', {}, env.token).error.code, 'INVALID');
  assert.deepEqual(piano_(env.ctx.Push.promemoria()), { saltato: 'non configurato' });
  assert.equal(env.state.fetches.length, 0);
});

test('registro telefoni: attiva, stesso telefono due volte = una riga, un altro utente lo riprende, disattiva', () => {
  const { env, marco, luca } = scenario();
  const st = ok(call(env.ctx, 'push.stato', {}, marco));
  assert.equal(st.configurato, true);
  assert.match(st.pubblica, /^[\w-]{80,}$/);
  assert.equal(st.dispositivi.length, 1);
  assert.equal(st.sempre, false);
  assert.equal(ok(call(env.ctx, 'push.stato', {}, env.token)).sempre, true, 'l\'Owner lo riceve sempre');

  assert.deepEqual(st.dispositivi.map(d => d.questo), [false], 'senza dire quale telefono è in uso, nessuno è «questo»');
  const conEndpoint = ok(call(env.ctx, 'push.stato', { endpoint: sub(3).endpoint }, marco));
  assert.deepEqual(conEndpoint.dispositivi.map(d => d.questo), [true]);
  assert.equal(JSON.stringify(conEndpoint).includes('p256dh'), false, 'le chiavi non tornano mai al telefono');
  assert.equal(JSON.stringify(conEndpoint).includes('fcm.googleapis.com'), false, 'nemmeno l\'indirizzo');
  attiva(env, marco, 3);
  assert.equal(rows(env, 'push').filter(r => r.endpoint.endsWith('telefono3')).length, 1);

  // il telefono passa a Luca (altro login sullo stesso telefono): non resta a Marco
  ok(call(env.ctx, 'push.salva', sub(3), luca));
  assert.equal(rows(env, 'push').find(r => r.endpoint.endsWith('telefono3')).email, 'luca@example.com');
  assert.equal(ok(call(env.ctx, 'push.stato', {}, marco)).dispositivi.length, 0);

  // chi non è il proprietario del telefono non lo disattiva
  ok(call(env.ctx, 'push.rimuovi', { endpoint: sub(3).endpoint }, marco));
  assert.equal(rows(env, 'push').find(r => r.endpoint.endsWith('telefono3')).attivo, 'TRUE');
  ok(call(env.ctx, 'push.rimuovi', { endpoint: sub(3).endpoint }, luca));
  assert.equal(rows(env, 'push').find(r => r.endpoint.endsWith('telefono3')).attivo, 'FALSE', 'la riga resta, non si cancella');
});

test('la sottoscrizione si controlla: solo servizi push noti, chiavi presenti', () => {
  const { env, marco } = scenario();
  for (const endpoint of ['http://fcm.googleapis.com/x/1', 'https://example.com/x/1', 'https://fcm.googleapis.com.evil.com/x/1', 'https://evil.com/fcm.googleapis.com/']) {
    assert.equal(call(env.ctx, 'push.salva', { ...sub(9), endpoint }, marco).error.code, 'INVALID', endpoint);
  }
  assert.equal(call(env.ctx, 'push.salva', { ...sub(9), keys: {} }, marco).error.code, 'INVALID');
  for (const endpoint of ['https://web.push.apple.com/QW123', 'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://wns2-par02p.notify.windows.com/w/?token=1']) {
    ok(call(env.ctx, 'push.salva', { ...sub(9), endpoint }, marco));
  }
});

test('promemoria: un messaggio per evento di domani con load-in e tecnici; arriva a tecnici, Owner e Production (anche non assegnati)', () => {
  const { env, marco, luca } = scenario({
    cal: [
      orario('a@g', 'Concerto Piazza', 1, '21:00', '23:30', { location: 'Piazza' }),
      orario('b@g', 'Convegno', 1, '09:00', '13:00'),
      orario('c@g', 'Sala prove', 1, '20:00', '23:00', { description: 'Load-in 14:30, soundcheck 18:00' }),
      orario('d@g', 'Dopodomani', 2, '21:00', '23:00')
    ],
    cantelmo: [orario('k@g', 'Jazz', 1, '18:00', '23:00', { description: 'Load-in 15:00\nFine 23:30' })]
  });
  sync(env);
  assegna(env, 'Concerto Piazza', 'marco@example.com');
  assegna(env, 'Concerto Piazza', 'luca@example.com');
  assegna(env, 'Cantelmo: Jazz', 'luca@example.com');

  const r = env.ctx.Push.promemoria();
  assert.equal(r.eventi, 4);
  const inviati = inviatiA(env);
  const per = (ep) => inviati.filter(i => i.ep.endsWith(ep)).map(i => i.titolo).sort();

  // Alessio (telefono1) e Cesare (telefono2) ricevono tutti i 4 eventi
  assert.equal(per('telefono1').length, 4);
  assert.equal(per('telefono2').length, 4);
  // Marco solo il suo; Luca i suoi due
  assert.deepEqual(per('telefono3'), ['Domani · Concerto Piazza']);
  assert.deepEqual(per('telefono4'), ['Domani · Cantelmo: Jazz', 'Domani · Concerto Piazza']);
  assert.equal(inviati.some(i => /Dopodomani/.test(i.titolo)), false);

  const testo = (titolo) => inviati.find(i => i.titolo === 'Domani · ' + titolo).testo;
  assert.equal(testo('Concerto Piazza'), 'Inizio 21:00\nTecnici: Luca Bianchi, Marco Serra');
  assert.equal(testo('Cantelmo: Jazz'), 'Load-in 15:00\nTecnici: Luca Bianchi');
  assert.equal(testo('Sala prove'), 'Load-in 14:30\nNessun tecnico assegnato');
  assert.equal(testo('Convegno'), 'Inizio 09:00\nNessun tecnico assegnato');

  // l'invio porta il segreto e la funzione giusta
  const f = env.state.fetches[0];
  assert.equal(f.url, 'https://ctrl-leo.netlify.app/.netlify/functions/push-invia');
  assert.equal(f.opts.headers['x-ctrl-secret'], 'segreto-di-prova');
  const unico = JSON.parse(f.opts.payload).invii.find(i => i.notifica.title === 'Domani · Convegno').notifica;
  assert.match(unico.url, /^\/#\/e\//);
  assert.equal(unico.tag.startsWith('ctrl-'), true);
});

test('load-in: il Production Plan vale più del Calendar', () => {
  const { env } = scenario({ cal: [orario('a@g', 'Concerto', 1, '21:00', '23:00', { description: 'Load-in 18:00' })] });
  sync(env);
  const e = ev(env, 'Concerto');
  const pr = ok(call(env.ctx, 'produzione.assicura', { evento_id: e.id }, env.token));
  ok(call(env.ctx, 'documento.salva', { produzione_id: pr.id, tipo: 'plan', versione: '0', dati: { crew: [], giorni: [{ data: isoDay(1), righe: [{ att: 'Load-in', ora: '9:30' }] }] } }, env.token));
  env.ctx.Push.promemoria();
  assert.equal(inviatiA(env)[0].testo.split('\n')[0], 'Load-in 09:30');
});

test('eventi che non devono partire: archiviati ed eliminati; nessun evento domani = nessun invio', () => {
  const { env } = scenario({ cal: [orario('a@g', 'Archiviato', 1, '21:00', '23:00'), orario('b@g', 'Eliminato', 1, '21:00', '23:00'), orario('c@g', 'Resta', 1, '10:00', '12:00')] });
  sync(env);
  ok(call(env.ctx, 'eventi.stato', { id: ev(env, 'Archiviato').id, stato: 'archiviato', versione: ev(env, 'Archiviato').versione }, env.token));
  ok(call(env.ctx, 'eventi.elimina', { id: ev(env, 'Eliminato').id, versione: ev(env, 'Eliminato').versione }, env.token));
  const r = env.ctx.Push.promemoria();
  assert.equal(r.eventi, 1);
  assert.deepEqual([...new Set(inviatiA(env).map(i => i.titolo))], ['Domani · Resta']);

  const vuoto = boot({ cal: [orario('x@g', 'Fra una settimana', 7, '21:00', '23:00')] });
  attiva(vuoto, vuoto.token, 1);
  sync(vuoto);
  assert.equal(vuoto.ctx.Push.promemoria().invii, 0);
  assert.equal(vuoto.state.fetches.length, 0);
});

test('persone non più attive o scadute non figurano tra i tecnici né ricevono', () => {
  const { env } = scenario({ cal: [orario('a@g', 'Concerto', 1, '21:00', '23:00')] });
  sync(env);
  assegna(env, 'Concerto', 'marco@example.com');
  assegna(env, 'Concerto', 'luca@example.com');
  ok(call(env.ctx, 'utenti.save', { email: 'luca@example.com', nome: 'Luca Bianchi', ruolo: 'VIEWER', scade_il: isoDay(-1) }, env.token));
  ok(call(env.ctx, 'utenti.save', { email: 'marco@example.com', nome: 'Marco Serra', ruolo: 'VIEWER', attivo: false }, env.token));
  env.ctx.Push.promemoria();
  const i = inviatiA(env);
  assert.equal(i[0].testo, 'Inizio 21:00\nNessun tecnico assegnato');
  assert.equal(i.some(x => x.ep.endsWith('telefono3')), false, 'Marco disattivato non riceve');
});

test('una sola volta per giorno: il secondo trigger non reinvia, ma riprova se il primo è fallito', () => {
  const { env } = scenario({ cal: [orario('a@g', 'Concerto', 1, '21:00', '23:00')] });
  sync(env);
  env.state.fetchHandler = () => ({ code: 500, text: 'errore' });
  assert.throws(() => env.ctx.Push.promemoria(), /non risponde/);
  assert.equal(ok(call(env.ctx, 'push.anteprima', {}, env.token)).gia_inviato, false, 'fallito: si può riprovare');

  env.state.fetchHandler = null;
  const n = env.state.fetches.length;
  const r = env.ctx.Push.promemoria();
  assert.equal(r.ok, 2, 'nessun tecnico: solo Owner e Production');
  assert.deepEqual(piano_(env.ctx.Push.promemoria()), { saltato: 'già inviato', per: isoDay(1) });
  assert.equal(env.state.fetches.length, n + 1, 'il terzo giro non invia');
  assert.equal(ok(call(env.ctx, 'push.anteprima', {}, env.token)).gia_inviato, true);
  assert.equal(rows(env, 'storico').filter(s => s.sezione === 'push' && s.azione === 'promemoria').length, 1);
});

test('telefoni non più validi (gone) si disattivano; gli altri errori restano registrati senza disattivare', () => {
  const { env } = scenario({ cal: [orario('a@g', 'Concerto', 1, '21:00', '23:00')] });
  sync(env);
  assegna(env, 'Concerto', 'marco@example.com');
  assegna(env, 'Concerto', 'luca@example.com');
  env.state.fetchHandler = (url, opts) => {
    const invii = JSON.parse(opts.payload).invii;
    return { code: 200, text: JSON.stringify({ risultati: invii.map(i => i.sub.endpoint.endsWith('telefono1') ? { stato: 'gone', codice: 410 } : i.sub.endpoint.endsWith('telefono2') ? { stato: 'errore', codice: 503 } : { stato: 'ok' }) }) };
  };
  const r = env.ctx.Push.promemoria();
  assert.deepEqual({ ok: r.ok, gone: r.gone, errori: r.errori }, { ok: 2, gone: 1, errori: 1 });
  const p = Object.fromEntries(rows(env, 'push').map(x => [x.endpoint.slice(-9), x]));
  assert.equal(p['telefono1'].attivo, 'FALSE');
  assert.equal(p['telefono2'].attivo, 'TRUE');
  assert.match(p['telefono2'].errore, /503/);
  assert.equal(p['telefono3'].ultimo_invio.length > 0, true);
});

test('notifica di prova: solo ai telefoni di chi la chiede, con una pausa tra una prova e l\'altra', () => {
  const { env, marco } = scenario();
  const r = ok(call(env.ctx, 'push.prova', {}, marco));
  assert.equal(r.ok, 1);
  const i = inviatiA(env);
  assert.deepEqual(i.map(x => x.ep.slice(-9)), ['telefono3']);
  assert.equal(call(env.ctx, 'push.prova', {}, marco).error.code, 'INVALID');
  const senza = utente(env, 'nuovo@example.com', 'Nuovo', 'VIEWER');
  assert.equal(call(env.ctx, 'push.prova', {}, senza).error.code, 'INVALID');
});

test('anteprima per l\'Owner: cosa partirebbe e a quanti telefoni; gli altri non la vedono', () => {
  const { env, marco } = scenario({ cal: [orario('a@g', 'Concerto', 1, '21:00', '23:00')] });
  sync(env);
  assegna(env, 'Concerto', 'marco@example.com');
  const a = ok(call(env.ctx, 'push.anteprima', {}, env.token));
  assert.equal(a.data, isoDay(1));
  assert.deepEqual(a.messaggi.map(m => [m.titolo, m.testo, m.destinatari, m.telefoni]), [['Domani · Concerto', 'Inizio 21:00\nTecnici: Marco Serra', 3, 3]]);
  assert.equal(env.state.fetches.length, 0, 'l\'anteprima non invia');
  assert.equal(call(env.ctx, 'push.anteprima', {}, marco).error.code, 'FORBIDDEN');
});

test('il trigger della sera esiste (18 e 19) e non si duplica rieseguendo il setup', () => {
  const env = boot();
  env.ctx.setupProduzione();
  const t = env.state.triggers.filter(x => x.fn === 'pushPromemoria');
  assert.deepEqual(t.map(x => x.hour).sort(), [18, 19]);
});

test('lettura load-in dalla descrizione: formati e valori impossibili', () => {
  const { loadInDescrizione: l } = loadBackend({ adminEmail: ADMIN }).ctx.Push;
  assert.equal(l('Load-in 16:00'), '16:00');
  assert.equal(l('load in: 9.30'), '09:30');
  assert.equal(l('Convocazione. LOAD-IN ore 7:05, poi pranzo'), '07:05');
  assert.equal(l('Load-in 25:00'), '');
  assert.equal(l('niente orari'), '');
});
