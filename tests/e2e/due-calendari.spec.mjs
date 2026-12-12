/**
 * 0.15.0 · Due calendari: CoolClub PRODUZIONE + Cantelmo PRODUZIONE. Lo stesso evento è uno solo con i dati di Cantelmo,
 * la scheda dice da dove arriva; all'Owner gli avvisi (orari diversi, possibile doppione) con Unisci / Separa.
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
  // `vecchi`: eventi CoolClub di Cantelmo già in CTRL da prima della 0.18.0 (da allora un evento così non nasce più senza il suo corrispondente)
  const env = loadBackend({ adminEmail: ADMIN, calendarEvents: opzioni.calendario || [], cantelmoEvents: opzioni.vecchi ? [] : (opzioni.cantelmo || []) });
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused/.test(m.text())) cspErrors.push(m.text()); });
  env.ctx.setupProduzione();
  if (opzioni.vecchi) {
    for (const e of (opzioni.calendario || []).filter(x => opzioni.vecchi.includes(x.id))) {
      env.ctx.Db.insert('eventi', { id: 'ev_old_' + e.id, origine: 'calendar', cal_key: e.id, cal_key_cantelmo: '', titolo: e.title, data: e.start, data_fine: e.start,
        stato: 'attivo', versione: '1', fonti: 'coolclub', creato_il: '2026-12-01T10:00:00', creato_da: 'calendar', aggiornato_il: '2026-12-01T10:00:00', aggiornato_da: 'calendar' });
    }
    env.state.cantelmo.events = opzioni.cantelmo || [];
    dati(apiCall(env, tokenFor(env, ADMIN), 'sync.run', {}));
  }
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




function rome(day, hm) {
  for (const off of [0, 1, 2, 3]) {
    const d = new Date(`${day}T${hm}:00Z`);
    d.setUTCHours(d.getUTCHours() - off);
    const f = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    if (f.replace(' ', 'T') === `${day}T${hm}`) return d.toISOString();
  }
  throw new Error('orario');
}
const FONTE = 'Fonte: Calendario Cantelmo 2026-2027';
const coolclub = () => [
  { id: 'cc-adisu', title: 'Cantelmo: Festa ADISU', allDay: true, start: isoDay(3), end: isoDay(4), location: 'Officine Cantelmo, Lecce', description: FONTE + '\nFederico' },
  { id: 'cc-k1', title: 'Cantelmo: Karaoke Indie', allDay: true, start: isoDay(5), end: isoDay(6), location: 'Officine Cantelmo, Lecce', description: FONTE },
  { id: 'cc-k2', title: 'Cantelmo: Karaoke Indie', allDay: true, start: isoDay(5), end: isoDay(6), location: 'Officine Cantelmo, Lecce', description: 'Seconda sala' }
];
const cantelmo = () => [
  { id: 'ct-adisu', title: 'Festa Adisu', allDay: false, start: rome(isoDay(3), '19:00'), end: rome(isoDay(4), '00:00'), description: 'Load in: 18:00\nStart: 19:00\nFine: 00:00\n\nSet up dj set + 1 cassa spia' },
  { id: 'ct-k', title: 'Karaoke Indie', allDay: true, start: isoDay(5), end: isoDay(6), description: 'load in: 20:00\nfine: 01:00' }
];

/** Riga dell'elenco con il titolo esatto (hasText con una stringa non distingue maiuscole e minuscole). */
const rigaEv = (page, titolo) => page.locator('.ev').filter({ has: page.locator('.t', { hasText: new RegExp('^' + titolo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }) });

test('evento unito: dati di Cantelmo, fonte, descrizione CoolClub sotto, avviso orari; Separa lo divide', async ({ page }, info) => {
  const env = await setup(page, { calendario: coolclub(), cantelmo: cantelmo(), vecchi: ['cc-k1', 'cc-k2'] });
  await login(page, env);
  const riga = rigaEv(page, 'Cantelmo: Festa Adisu');
  await expect(riga).toHaveCount(1);
  await expect(rigaEv(page, 'Cantelmo: Festa ADISU')).toHaveCount(0);
  await expect(riga.locator('[data-k="load-in"]')).toContainText('18:00');
  await expect(riga.locator('[data-k="load-out"]')).toContainText('00:00');
  await riga.click();
  await expect(page.getByRole('heading', { name: 'Cantelmo: Festa Adisu' })).toBeVisible();
  const card = page.locator('section.card', { hasText: 'Informazioni' }).first();
  await expect(card.locator('.src-cal.ct')).toHaveText('Cantelmo PRODUZIONE');
  await expect(card.locator('.src-cal.cc')).toHaveText('CoolClub PRODUZIONE');
  await expect(card).toContainText('Stesso evento nei due calendari: i dati vengono da Cantelmo PRODUZIONE');
  await expect(card.locator('.desc-cc')).toContainText('Da CoolClub PRODUZIONE');
  await expect(card.locator('.desc-cc')).toContainText('Federico');
  await expect(card).toContainText('Set up dj set + 1 cassa spia');
  await expect(card.locator('.avviso-cal')).toContainText('Orari diversi nel calendario Cantelmo');
  await expect(card.locator('.avviso-cal')).toContainText('inizia alle 19:00, la descrizione dice Load-in 18:00');
  await page.screenshot({ path: `test-results/due-calendari-${info.project.name}.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);

  // Separa (due tocchi): torna l'evento di CoolClub, quello di Cantelmo diventa un evento a sé
  await card.getByRole('button', { name: 'Separa' }).click();
  await card.getByRole('button', { name: 'Conferma: separa' }).click();
  await expect(page.getByText('Eventi separati')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cantelmo: Festa ADISU' })).toBeVisible();
  await expect(page.locator('section.card', { hasText: 'Informazioni' }).first().locator('.src-cal')).toHaveText(['CoolClub PRODUZIONE']);
  if (info.project.name === 'mobile') await page.getByRole('link', { name: 'Eventi', exact: true }).click();
  await expect(rigaEv(page, 'Cantelmo: Festa Adisu')).toHaveCount(1);
  await expect(rigaEv(page, 'Cantelmo: Festa ADISU')).toHaveCount(1);
});

test('possibile doppione: l\'Owner unisce; il Viewer assegnato vede la fonte ma nessun avviso né pulsante', async ({ page }, info) => {
  const env = await setup(page, { calendario: coolclub(), cantelmo: cantelmo(), vecchi: ['cc-k1', 'cc-k2'] });
  const t = tokenFor(env, ADMIN);
  dati(apiCall(env, t, 'utenti.save', { email: 'viewer@example.com', nome: 'Vera Viewer', ruolo: 'VIEWER' }));
  const lista = dati(apiCall(env, t, 'eventi.list', {}));
  const doppio = lista.find(e => e.titolo === 'Cantelmo: Karaoke Indie' && e.fonti === 'cantelmo');
  expect(doppio.doppione && doppio.doppione.titolo).toBe('Cantelmo: Karaoke Indie');
  const adisu = lista.find(e => e.titolo === 'Cantelmo: Festa Adisu');
  dati(apiCall(env, t, 'staff.gestisci', { evento_id: adisu.id, azione: 'aggiungi', email: 'viewer@example.com' }));

  await login(page, env);
  await page.goto('/#/e/' + doppio.id);
  const card = page.locator('section.card', { hasText: 'Informazioni' }).first();
  await expect(card.locator('.avviso-cal')).toContainText('Possibile doppione');
  await expect(card.locator('.src-cal')).toHaveText(['Cantelmo PRODUZIONE']);
  await page.screenshot({ path: `test-results/due-calendari-doppione-${info.project.name}.png`, fullPage: true });
  await card.getByRole('button', { name: 'Unisci' }).click();
  await expect(page.getByText('Eventi uniti')).toBeVisible();
  await expect(page.locator('section.card', { hasText: 'Informazioni' }).first().locator('.src-cal')).toHaveText(['Cantelmo PRODUZIONE', 'CoolClub PRODUZIONE']);
  await expect(page.locator('.avviso-cal')).toHaveCount(0);
  expect(dati(apiCall(env, t, 'eventi.get', { id: doppio.id })).stato).toBe('archiviato');

  // Viewer: vede da dove arriva e la descrizione, nessun avviso, nessun pulsante
  await page.getByRole('button', { name: 'Esci' }).click();
  await login(page, env, 'viewer@example.com');
  await page.goto('/#/e/' + adisu.id);
  const cv = page.locator('section.card', { hasText: 'Informazioni' }).first();
  await expect(cv.locator('.src-cal')).toHaveText(['Cantelmo PRODUZIONE', 'CoolClub PRODUZIONE']);
  await expect(cv.locator('.desc-cc')).toContainText('Federico');
  await expect(cv.locator('.avviso-cal')).toHaveCount(0);
  await expect(cv.getByRole('button', { name: 'Separa' })).toHaveCount(0);
});
