/**
 * Funzione Netlify push-invia: autorizzazione, controllo dei dati, esito per ogni telefono.
 * L'invio vero (web-push) è sostituito da una funzione finta: qui non esce nulla in rete.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gestisci, segretoValido, hostPushValido, erroreInvio } from '../../netlify/functions/push-invia.mjs';

const ENV = { PUSH_SECRET: 'segreto', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:a@example.com' };
const sub = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'p', auth: 'a' } });
const notifica = { title: 'Domani · Concerto', body: 'Load-in 16:00\nTecnici: Marco', url: '/#/e/ev_1', tag: 'ctrl-ev_1' };
const richiesta = (corpo, { segreto = 'segreto', metodo = 'POST' } = {}) =>
  new Request('https://ctrl-leo.netlify.app/.netlify/functions/push-invia', {
    method: metodo, headers: segreto === null ? {} : { 'x-ctrl-secret': segreto }, body: metodo === 'POST' ? JSON.stringify(corpo) : undefined
  });
const dammi = async (res) => ({ status: res.status, corpo: await res.json() });

test('senza il segreto giusto non parte nulla', async () => {
  let chiamate = 0;
  const deps = { env: ENV, send: async () => { chiamate++; } };
  for (const segreto of [null, '', 'sbagliato']) {
    assert.equal((await gestisci(richiesta({ invii: [{ sub: sub(1), notifica }] }, { segreto }), deps)).status, 401);
  }
  assert.equal((await gestisci(richiesta({}, { metodo: 'GET' }), deps)).status, 405);
  assert.equal(chiamate, 0);
});

test('senza configurazione la funzione risponde errore e non invia', async () => {
  const r = await gestisci(richiesta({ invii: [{ sub: sub(1), notifica }] }), { env: { ...ENV, VAPID_PRIVATE_KEY: '' }, send: async () => { throw new Error('non deve partire'); } });
  assert.equal(r.status, 500);
});

test('invia a ogni telefono e riporta l\'esito nello stesso ordine: ok, gone (404/410), errore', async () => {
  const inviati = [];
  const deps = {
    env: ENV,
    send: async (s, payload, opz) => {
      inviati.push({ ep: s.endpoint, payload: JSON.parse(payload), opz });
      if (s.endpoint.endsWith('/2')) { const e = new Error('gone'); e.statusCode = 410; throw e; }
      if (s.endpoint.endsWith('/3')) { const e = new Error('boh'); e.statusCode = 503; throw e; }
      if (s.endpoint.endsWith('/4')) { const e = new Error('non trovato'); e.statusCode = 404; throw e; }
    }
  };
  const r = await dammi(await gestisci(richiesta({ invii: [1, 2, 3, 4, 5].map(n => ({ sub: sub(n), notifica })) }), deps));
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.risultati.map(x => x.stato), ['ok', 'gone', 'errore', 'gone', 'ok']);
  assert.equal(r.corpo.risultati[2].codice, 503);
  assert.deepEqual(inviati[0].payload, { title: notifica.title, body: notifica.body, url: notifica.url, tag: notifica.tag });
  assert.equal(inviati[0].opz.vapidDetails.subject, 'mailto:a@example.com');
  assert.equal(inviati[0].opz.TTL, 43200);
});

test('dati non validi: servizi push sconosciuti, testi troppo lunghi, indirizzi esterni, elenchi vuoti o enormi', async () => {
  const deps = { env: ENV, send: async () => { throw new Error('non deve partire'); } };
  const casi = [
    { invii: [] },
    { invii: Array.from({ length: 201 }, () => ({ sub: sub(1), notifica })) },
    { invii: [{ sub: { ...sub(1), endpoint: 'https://example.com/x/1' }, notifica }] },
    { invii: [{ sub: { ...sub(1), endpoint: 'http://fcm.googleapis.com/x/1' }, notifica }] },
    { invii: [{ sub: { endpoint: sub(1).endpoint }, notifica }] },
    { invii: [{ sub: sub(1), notifica: { ...notifica, title: '' } }] },
    { invii: [{ sub: sub(1), notifica: { ...notifica, body: 'x'.repeat(301) } }] },
    { invii: [{ sub: sub(1), notifica: { ...notifica, url: 'https://evil.com' } }] },
    { invii: 'no' }
  ];
  for (const c of casi) assert.equal((await gestisci(richiesta(c), deps)).status, 400, JSON.stringify(c).slice(0, 80));
});

test('funzioni di controllo', () => {
  assert.equal(segretoValido('a', 'a'), true);
  assert.equal(segretoValido('a', 'b'), false);
  assert.equal(segretoValido('a', ''), false);
  assert.equal(hostPushValido('https://web.push.apple.com/abc'), true);
  assert.equal(hostPushValido('https://web.push.apple.com.evil.com/abc'), false);
  assert.equal(erroreInvio({ sub: sub(1), notifica }), '');
});
