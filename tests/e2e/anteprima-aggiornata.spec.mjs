/**
 * 0.13.3 · L'anteprima in elenco segue subito ogni modifica dell'evento (titolo, luogo, orari della giornata),
 * sul computer (elenco sempre visibile accanto al dettaglio) e sul telefono (al ritorno all'elenco), senza ricaricare.
 */
import { test, expect } from 'playwright/test';
import { loadBackend } from '../mocks/google.mjs';

const API = 'https://api.ctrl.test/exec';
const ADMIN = 'admin@example.com';
const cspErrors = [];
test.afterEach(() => { expect(cspErrors, 'violazioni CSP').toEqual([]); cspErrors.length = 0; });
const isoDay = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86400000));

async function setup(page, opzioni = {}) {
  await page.route(/script\.google(usercontent)?\.com/, (r) => r.abort());
  const env = loadBackend({ adminEmail: ADMIN, calendarEvents: opzioni.calendario || [] });
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused/.test(m.text())) cspErrors.push(m.text()); });
  env.ctx.setupProduzione();
  await page.addInitScript((url) => { window.__CTRL_API__ = url; }, API);
  await page.route(API, async (route) => {
    const req = JSON.parse(route.request().postData());
    const out = JSON.parse(JSON.stringify(env.ctx.handleRequest(JSON.stringify(req))));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
  return env;
}

function tokenFor(env, email) {
  env.state.cache.clear();
  env.ctx.handleRequest(JSON.stringify({ action: 'auth.requestCode', payload: { email } }));
  const code = env.state.mails.at(-1).subject.match(/(\d{6})/)[1];
  return env.ctx.handleRequest(JSON.stringify({ action: 'auth.verifyCode', payload: { email, code } })).data.token;
}
const apiCall = (env, token, action, payload) => env.ctx.handleRequest(JSON.stringify({ action, token, payload }));
const dati = (r) => { expect(r.ok, JSON.stringify(r)).toBe(true); return r.data; };

async function login(page, env, email = ADMIN) {
  env.state.cache.clear();
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Invia codice' }).click();
  await expect(page.getByText('Codice inviato a ' + email)).toBeVisible();
  const code = env.state.mails.at(-1).subject.match(/(\d{6})/)[1];
  await page.getByLabel('Codice di accesso').fill(code);
  await expect(page.getByRole('list')).toBeVisible();
}




const calendario = () => [{ id: 'b@google.com', title: 'Cantelmo: Brit', allDay: true, start: isoDay(4), end: isoDay(5), location: 'Cantelmo', description: '' }];

/** La riga dell'evento nell'elenco; sul telefono prima si torna all'elenco come farebbe una persona. */
async function rigaInElenco(page, id, isMobile) {
  if (isMobile) await page.getByRole('link', { name: 'Eventi', exact: true }).click();
  const riga = page.locator(`.ev[data-id="${id}"]`).first();
  await expect(riga).toBeVisible();
  return riga;
}

test('l\'anteprima in elenco cambia subito dopo Modifica e dopo l\'orario della giornata', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  const env = await setup(page, { calendario: calendario() });
  await login(page, env);
  const id = await page.locator('.ev', { hasText: 'Cantelmo: Brit' }).first().getAttribute('data-id');
  await page.locator(`.ev[data-id="${id}"]`).first().click();
  await expect(page.getByRole('heading', { name: 'Cantelmo: Brit' })).toBeVisible();

  // titolo e luogo corretti con Modifica
  await page.getByRole('button', { name: 'Modifica' }).click();
  const dlg = page.locator('dialog[open]');
  await dlg.getByLabel('Titolo *').fill('Cantelmo: Brit Supernova');
  await dlg.getByLabel('Luogo').fill('Officine Cantelmo, Lecce');
  await dlg.getByRole('button', { name: 'Salva' }).click();
  await expect(page.getByRole('heading', { name: 'Cantelmo: Brit Supernova' })).toBeVisible();
  let riga = await rigaInElenco(page, id, mobile);
  await expect(riga.locator('.t')).toHaveText('Cantelmo: Brit Supernova');
  await expect(riga.locator('.m')).toContainText('Officine Cantelmo, Lecce');

  // orario della giornata: compare come Load-in / Load-out
  if (mobile) await riga.click();
  const inizio = page.getByLabel(/^Inizio /).first();
  await inizio.fill('17:00');
  await page.getByLabel(/^Fine /).first().fill('01:00');
  await page.getByRole('button', { name: 'Salva giornata' }).click();
  await expect(page.getByText('Giornata salvata').or(page.locator('.toast'))).toBeVisible();
  riga = await rigaInElenco(page, id, mobile);
  await expect(riga.locator('[data-k="load-in"]')).toContainText('17:00');
  await expect(riga.locator('[data-k="load-out"]')).toContainText('01:00 +1');
  await page.screenshot({ path: `test-results/anteprima-aggiornata-${testInfo.project.name}.png` });
});

/** Service worker finto: l'app lo usa al posto di quello vero (`window.__CTRL_SW__`), il test decide quando arriva la versione nuova. */
async function swFinto(page) {
  await page.addInitScript(() => {
    const ascolta = {};
    window.__CTRL_SW__ = {
      controller: {},
      addEventListener: (tipo, fn) => { ascolta[tipo] = fn; },
      register: async () => ({ update: async () => {} })
    };
    window.__nuovaVersione = () => ascolta.controllerchange && ascolta.controllerchange();
  });
}

test('versione nuova: compare la barra, aspetta le modifiche aperte, Aggiorna ricarica, Più tardi la chiude', async ({ page }, testInfo) => {
  await swFinto(page);
  const env = await setup(page, { calendario: calendario() });
  await login(page, env);
  await page.locator('.ev', { hasText: 'Cantelmo: Brit' }).first().click();
  await expect(page.getByRole('heading', { name: 'Cantelmo: Brit' })).toBeVisible();
  const barra = page.locator('.upd');
  await expect(barra).toHaveCount(0);

  await page.evaluate(() => window.__nuovaVersione());
  await expect(barra).toContainText('Nuova versione di CTRL disponibile');
  await page.screenshot({ path: `test-results/versione-nuova-${testInfo.project.name}.png` });
  // una nota in scrittura non va persa: Aggiorna non ricarica e lo spiega
  await page.getByLabel('Note di produzione').fill('Carico dal retro');
  await barra.getByRole('button', { name: 'Aggiorna' }).click();
  await expect(barra).toContainText('Hai modifiche non salvate');
  await expect(page.getByLabel('Note di produzione')).toHaveValue('Carico dal retro');
  // salvata la nota, Aggiorna ricarica la pagina
  await page.getByRole('button', { name: 'Salva note' }).click();
  await expect(page.getByText('Note salvate')).toBeVisible();
  const ricarica = page.waitForEvent('load');
  await page.locator('.upd').getByRole('button', { name: 'Aggiorna' }).click();
  await ricarica;
  await expect(page.getByRole('heading', { name: 'Cantelmo: Brit' })).toBeVisible();
  await expect(page.locator('.upd')).toHaveCount(0);

  // Più tardi: la barra sparisce e non torna cambiando schermata
  await page.evaluate(() => window.__nuovaVersione());
  await page.locator('.upd').getByRole('button', { name: 'Più tardi' }).click();
  await expect(page.locator('.upd')).toHaveCount(0);
  await page.goto('/#/');
  await expect(page.locator('.upd')).toHaveCount(0);
});

test('prima installazione: nessuna barra (non c\'era una versione vecchia aperta)', async ({ page }) => {
  await page.addInitScript(() => {
    const ascolta = {};
    window.__CTRL_SW__ = { controller: null, addEventListener: (t, fn) => { ascolta[t] = fn; }, register: async () => ({ update: async () => {} }) };
    window.__nuovaVersione = () => ascolta.controllerchange && ascolta.controllerchange();
  });
  const env = await setup(page, { calendario: calendario() });
  await login(page, env);
  await page.evaluate(() => window.__nuovaVersione());
  await expect(page.locator('.upd')).toHaveCount(0);
});
