/**
 * 0.19.0 · Notifiche push: campanella per tutti, finestra Notifiche (attiva, prova, disattiva), spiegazione su iPhone fuori dall'app,
 * server senza segreto = spento, anteprima della sera per l'Owner. Il browser è simulato con window.__CTRL_PUSH__.
 */
import { test, expect } from 'playwright/test';
import { loadBackend } from '../mocks/google.mjs';

const API = 'https://api.ctrl.test/exec';
const ADMIN = 'admin@example.com';
const cspErrors = [];
test.afterEach(() => { expect(cspErrors, 'violazioni CSP').toEqual([]); cspErrors.length = 0; });
const isoDay = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86400000));

async function setup(page, { segreto = true, calendario = [] } = {}) {
  await page.route(/script\.google(usercontent)?\.com/, (r) => r.abort());
  const env = loadBackend({ adminEmail: ADMIN, calendarEvents: calendario });
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused/.test(m.text())) cspErrors.push(m.text()); });
  env.ctx.setupProduzione();
  if (segreto) { env.state.props.PUSH_SECRET = 'segreto-di-prova'; env.ctx.Config.reset(); }
  await page.addInitScript((url) => { window.__CTRL_API__ = url; }, API);
  await page.route(API, async (route) => {
    const out = JSON.parse(JSON.stringify(env.ctx.handleRequest(route.request().postData())));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
  return env;
}

/** Telefono simulato: permesso, sottoscrizione e service worker sotto il controllo del test. */
async function telefono(page, ambiente) {
  await page.addInitScript((amb) => {
    let sub = null;
    let permesso = 'default';
    window.__CTRL_PUSH__ = {
      ambiente: amb,
      permessoAttuale: () => permesso,
      richiediPermesso: async () => { permesso = 'granted'; return permesso; },
      registrazione: async () => ({
        pushManager: {
          getSubscription: async () => sub,
          subscribe: async (o) => {
            window.__sottoscritto = { userVisibleOnly: o.userVisibleOnly, chiave: o.applicationServerKey.length };
            sub = {
              endpoint: 'https://fcm.googleapis.com/fcm/send/e2e-telefono',
              toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0', auth: 'tBHItJI5svbpez7KI4CCXg' } }; },
              unsubscribe: async () => { sub = null; return true; }
            };
            return sub;
          }
        }
      })
    };
  }, ambiente);
}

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

const campanella = (page) => page.getByRole('button', { name: 'Notifiche' });
const finestra = (page) => page.locator('dialog.sheet .notifiche');

test('attiva, prova e disattiva le notifiche su questo telefono', async ({ page }, info) => {
  const env = await setup(page);
  await telefono(page, { ios: false, installata: false, supportata: true });
  await login(page, env);

  await campanella(page).click();
  await expect(finestra(page).getByText('Non attive su questo telefono')).toBeVisible();
  await expect(finestra(page).getByText('Come Owner o Production li ricevi sempre')).toBeVisible();
  await expect(finestra(page).getByText('Domani non ci sono eventi')).toBeVisible();
  await page.screenshot({ path: `test-results/notifiche-spente-${info.project.name}.png` });

  await finestra(page).getByRole('button', { name: 'Attiva notifiche' }).click();
  await expect(finestra(page).getByText('Attive su questo telefono')).toBeVisible();
  expect(await page.evaluate(() => window.__sottoscritto)).toEqual({ userVisibleOnly: true, chiave: 65 });
  await expect(finestra(page).getByText('I tuoi telefoni con le notifiche attive')).toBeVisible();
  await page.screenshot({ path: `test-results/notifiche-attive-${info.project.name}.png` });

  await finestra(page).getByRole('button', { name: 'Invia notifica di prova' }).click();
  await expect(page.locator('#toast')).toHaveText('Notifica inviata');
  expect(env.state.fetches).toHaveLength(1);
  expect(JSON.parse(env.state.fetches[0].opts.payload).invii[0].notifica.title).toBe('CTRL · prova');

  await finestra(page).getByRole('button', { name: 'Disattiva' }).click();
  await expect(finestra(page).getByText('Non attive su questo telefono')).toBeVisible();
  const [intest, ...righe] = env.getSS('1QULIEIzC0ckd7oZ9aeNvyObtM3vNA-5P-hEVDBQpO4I').getSheetByName('push').rows();
  expect(righe.map(r => r[intest.indexOf('attivo')])).toEqual(['FALSE']);
});

test('iPhone fuori dall\'app: spiegazione, nessun pulsante che non funzionerebbe', async ({ page }, info) => {
  const env = await setup(page);
  await telefono(page, { ios: true, installata: false, supportata: false });
  await login(page, env);
  await campanella(page).click();
  await expect(finestra(page).getByText('Aggiungi alla schermata Home')).toBeVisible();
  await expect(finestra(page).getByRole('button', { name: 'Attiva notifiche' })).toHaveCount(0);
  await page.screenshot({ path: `test-results/notifiche-iphone-${info.project.name}.png` });
});

test('server senza segreto: notifiche spente, lo dice chiaro', async ({ page }) => {
  const env = await setup(page, { segreto: false });
  await telefono(page, { ios: false, installata: false, supportata: true });
  await login(page, env);
  await campanella(page).click();
  await expect(finestra(page).getByText('non sono ancora attive su questo server')).toBeVisible();
  await expect(finestra(page).getByRole('button', { name: 'Attiva notifiche' })).toHaveCount(0);
});

test('un tecnico (Viewer) ha la campanella; non vede l\'anteprima della sera', async ({ page }) => {
  const env = await setup(page);
  await telefono(page, { ios: false, installata: false, supportata: true });
  env.ctx.handleRequest(JSON.stringify({ action: 'utenti.save', payload: { email: 'marco@example.com', nome: 'Marco Serra', ruolo: 'VIEWER' },
    token: (() => { env.ctx.handleRequest(JSON.stringify({ action: 'auth.requestCode', payload: { email: ADMIN } })); const c = env.state.mails.at(-1).subject.match(/(\d{6})/)[1]; return env.ctx.handleRequest(JSON.stringify({ action: 'auth.verifyCode', payload: { email: ADMIN, code: c } })).data.token; })() }));
  await login(page, env, 'marco@example.com');
  await campanella(page).click();
  await expect(finestra(page).getByText('ricevi un avviso con load-in e tecnici')).toBeVisible();
  await expect(finestra(page).getByText('Domani non ci sono eventi')).toHaveCount(0);
  await expect(finestra(page).getByRole('button', { name: 'Attiva notifiche' })).toBeVisible();
});

test('l\'Owner vede cosa partirebbe stasera, evento per evento', async ({ page }, info) => {
  const d = isoDay(1);
  const env = await setup(page, { calendario: [{ id: 'cc-1', title: 'Jazz night', allDay: false, start: `${d}T19:00:00Z`, end: `${d}T21:00:00Z`, description: 'Load-in 18:00' }] });
  await telefono(page, { ios: false, installata: false, supportata: true });
  await login(page, env);
  await campanella(page).click();
  await expect(finestra(page).getByText('Alle 18:00 partono 1 avvisi per domani')).toBeVisible();
  await expect(finestra(page).getByText('Domani · Jazz night')).toBeVisible();
  await expect(finestra(page).getByText('Load-in 18:00')).toBeVisible();
  await expect(finestra(page).getByText('Nessun tecnico assegnato')).toBeVisible();
  await page.screenshot({ path: `test-results/notifiche-anteprima-${info.project.name}.png` });
});

test('service worker non pronto: la finestra si apre comunque e il pulsante spiega cosa fare', async ({ page }) => {
  const env = await setup(page);
  await page.addInitScript(() => {
    window.__CTRL_PUSH__ = { ambiente: { ios: false, installata: false, supportata: true }, attesaMs: 300, permessoAttuale: () => 'default',
      richiediPermesso: async () => 'granted', registrazione: () => new Promise(() => {}) };
  });
  await login(page, env);
  await campanella(page).click();
  await expect(finestra(page).getByText('Non attive su questo telefono')).toBeVisible();
  await finestra(page).getByRole('button', { name: 'Attiva notifiche' }).click();
  await expect(page.locator('#toast')).toContainText('non è ancora pronta');
});

test('0.19.2 · campanella nascosta: nella barra non c\'è, il resto della barra resta', async ({ page }) => {
  const env = await setup(page);
  await login(page, env);
  await expect(page.getByRole('button', { name: 'Esci' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Impostazioni' })).toBeVisible();
  await expect(campanella(page)).toHaveCount(0);
});
