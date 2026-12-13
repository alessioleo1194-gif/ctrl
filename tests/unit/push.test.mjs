import { test } from 'node:test';
import assert from 'node:assert/strict';

// push.js usa window/navigator solo dentro le funzioni: qui si prova la parte che decide cosa dire alla persona
const { motivoNonDisponibile, chiaveInBinario, registrazione, sottoscrizioneCorrente } = await import('../../app/js/push.js');

test('iPhone fuori dall\'app: si spiega come aggiungere CTRL alla Home; app installata o Android: nessun ostacolo', () => {
  assert.match(motivoNonDisponibile({ ios: true, installata: false, supportata: false }), /Aggiungi alla schermata Home/);
  assert.match(motivoNonDisponibile({ ios: true, installata: false, supportata: true }), /Aggiungi alla schermata Home/);
  assert.equal(motivoNonDisponibile({ ios: true, installata: true, supportata: true }), '');
  assert.equal(motivoNonDisponibile({ ios: false, installata: false, supportata: true }), '');
  assert.match(motivoNonDisponibile({ ios: false, installata: false, supportata: false }), /non supporta/);
});

test('la chiave VAPID si converte in 65 byte (punto EC non compresso)', () => {
  const chiave = 'BIRn79s8lzweKuwM_ooubet31Rgq4UFuR6Q3EEjfHpDsSskmaHt4DNiG4iCcV8Oi6I_PW6Z4sp0ruQGDgWTOSAo';
  const b = chiaveInBinario(chiave);
  assert.equal(b.length, 65);
  assert.equal(b[0], 4);
});

test('service worker che non si registra mai: si smette di aspettare (la finestra non resta in «Caricamento…»)', async () => {
  globalThis.window = { __CTRL_PUSH__: { attesaMs: 30, registrazione: () => new Promise(() => {}) } };
  try {
    await assert.rejects(registrazione(), /non è ancora pronta/);
    assert.equal(await sottoscrizioneCorrente(), null, 'senza service worker: nessuna sottoscrizione, non un errore');
    globalThis.window.__CTRL_PUSH__.registrazione = async () => ({ pushManager: { getSubscription: async () => ({ endpoint: 'x' }) } });
    assert.deepEqual(await sottoscrizioneCorrente(), { endpoint: 'x' });
  } finally { delete globalThis.window; }
});
