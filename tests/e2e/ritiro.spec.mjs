/**
 * 0.14.0 · Material List in modalità Ritiro: checklist da usare sul posto. Le spunte si salvano col documento
 * (anche senza rete, appena torna), si uniscono con quelle di altri, non cambiano il PDF; la modalità resta sul dispositivo.
 */
import { test, expect } from 'playwright/test';
import { loadBackend } from '../mocks/google.mjs';
const API = 'https://api.ctrl.test/exec';
const cspErrors = [];
test.afterEach(() => { expect(cspErrors, 'violazioni CSP').toEqual([]); cspErrors.length = 0; });
const ADMIN = 'admin@example.com';

function isoDay(offset) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86400000));
}
function romeIso(day, hhmm) {
  for (const off of ['+01:00', '+02:00']) {
    const d = new Date(`${day}T${hhmm}:00${off}`);
    if (new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hour12: false }).format(d) === hhmm) return d.toISOString();
  }
}

function calendar() {
  return [
    { id: 'a@google.com', title: 'Cantelmo: Maria Mazzotta', start: romeIso(isoDay(2), '21:00'), end: romeIso(isoDay(2), '23:30'), location: 'Officine Cantelmo, Lecce', description: 'Referente <b>Luca</b>', color: '6' },
    { id: 'b@google.com', title: 'Convegno Museo Castromediano', allDay: true, start: isoDay(5), end: isoDay(8), description: 'Roberto - 393 000 0000' },
    { id: 'c@google.com', title: 'Cantelmo: Swing night con un titolo molto lungo che deve andare a capo senza rompere la riga', allDay: true, start: isoDay(9), end: isoDay(10), location: 'Officine Cantelmo, Lecce' },
    { id: 'd@google.com', title: 'Evento passato', allDay: true, start: isoDay(-5), end: isoDay(-4) }
  ];
}

async function setup(page, { calendarEvents = calendar() } = {}) {
  await page.route(/script\.google(usercontent)?\.com/, (r) => r.abort()); // mai i server veri
  const env = loadBackend({ adminEmail: ADMIN, calendarEvents });
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused/.test(m.text())) cspErrors.push(m.text()); });
  env.ctx.setupProduzione();
  await page.addInitScript((url) => { window.__CTRL_API__ = url; }, API);
  env.failSalva = 0; // simula la rete che cade sui salvataggi della scheda
  await page.route(API, async (route) => {
    const body = route.request().postData();
    const azione = JSON.parse(body).action;
    if (env.failSalva > 0 && azione === 'documento.salva') { env.failSalva--; return route.abort('internetdisconnected'); }
    if (env.failPdf && azione === 'documento.pdf') return route.abort('internetdisconnected');
    if (env.primaDelSalvataggio && azione === 'documento.salva') { const f = env.primaDelSalvataggio; env.primaDelSalvataggio = null; f(); }
    const out = JSON.parse(JSON.stringify(env.ctx.handleRequest(body)));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
  return env;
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

function tokenFor(env, email) {
  env.state.cache.clear();
  env.ctx.handleRequest(JSON.stringify({ action: 'auth.requestCode', payload: { email } }));
  const code = env.state.mails.at(-1).subject.match(/(\d{6})/)[1];
  return env.ctx.handleRequest(JSON.stringify({ action: 'auth.verifyCode', payload: { email, code } })).data.token;
}
const apiCall = (env, token, action, payload) => env.ctx.handleRequest(JSON.stringify({ action, token, payload }));

async function openEvent(page, env, title = 'Cantelmo: Maria Mazzotta') {
  await login(page, env);
  await page.getByText(title).first().click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}


const LISTA = { sezioni: [
  { id: 's1', nome: 'MAIN STAGE', righe: [
    { id: 'm1', voce: 'Cassa attiva 12"', qta: '2', note: 'con powercon' },
    { id: 'm2', voce: 'Monitor wedge', qta: '4', note: '' },
    { id: 'm3', voce: 'Stage box 16/4', qta: '1', note: '' }] },
  { id: 's2', nome: 'BACKLINE', righe: [{ id: 'm4', voce: 'Amplificatore basso', qta: '1', note: '' }] }
] };

/** Evento con una Material List già scritta; restituisce id evento e produzione. */
function preparaLista(env) {
  const adm = tokenFor(env, ADMIN);
  const ev = apiCall(env, adm, 'eventi.list', {}).data.find(e => e.titolo === 'Cantelmo: Maria Mazzotta');
  const pr = apiCall(env, adm, 'produzione.assicura', { evento_id: ev.id }).data;
  const r = apiCall(env, adm, 'documento.salva', { produzione_id: pr.id, tipo: 'materiali', versione: '0', dati: LISTA });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return { adm, ev, pr };
}
const docServer = (env, adm, pr) => apiCall(env, adm, 'documento.get', { produzione_id: pr.id, tipo: 'materiali' }).data;
const presiServer = (env, adm, pr) => docServer(env, adm, pr).dati.sezioni.flatMap(s => s.righe).filter(x => x.preso).map(x => x.id).sort();

async function apriRitiro(page, ev, pr) {
  await page.goto('/#/p/' + pr.id + '/materiali');
  await expect(page.getByRole('heading', { name: 'Material List' })).toBeVisible();
  await page.getByRole('group', { name: 'Modalità della lista' }).getByRole('button', { name: 'Ritiro' }).click();
  await expect(page.getByRole('checkbox', { name: /Cassa attiva/ })).toBeVisible();
}

test('Ritiro: spunto quello che prendo, contatore e filtro; resta dopo il ricaricamento; il PDF non cambia', async ({ page }, info) => {
  const env = await setup(page);
  const { adm, ev, pr } = preparaLista(env);
  await login(page, env);
  await apriRitiro(page, ev, pr);
  const conta = page.locator('.rit-conta');
  await expect(conta).toContainText('0');
  await expect(conta).toContainText('/ 4');
  await page.getByRole('checkbox', { name: /Cassa attiva/ }).click();
  await page.getByRole('checkbox', { name: /Amplificatore basso/ }).click();
  await expect(page.getByRole('checkbox', { name: /Cassa attiva/ })).toHaveAttribute('aria-checked', 'true');
  await expect(conta.locator('b')).toHaveText('2');
  await expect(page.locator('.rit-loc', { hasText: 'BACKLINE' })).toContainText('1 / 1');
  // filtro: solo quello che manca
  await page.getByRole('button', { name: /Da prendere · 2/ }).click();
  await expect(page.getByRole('checkbox', { name: /Cassa attiva/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /Monitor wedge/ })).toBeVisible();
  await expect(page.getByText('Tutto preso qui.')).toBeVisible();
  await page.screenshot({ path: `test-results/ritiro-${info.project.name}.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  // salvato sul server, e il PDF non risulta da aggiornare
  await expect(page.locator('.save-ind')).toHaveText(/Salvato alle/, { timeout: 15000 });
  await expect(page.locator('.save-ind')).not.toContainText('PDF');
  expect(presiServer(env, adm, pr)).toEqual(['m1', 'm4']);
  // uscendo non si crea nessun PDF (solo spunte)
  await page.getByRole('link', { name: 'Event', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Cantelmo: Maria Mazzotta' })).toBeVisible();
  await page.waitForTimeout(800);
  expect(apiCall(env, adm, 'eventi.get', { id: ev.id }).data.allegati.materiale).toHaveLength(0);
  // si torna sul posto: la lista si riapre già in Ritiro, con le spunte
  await page.goto('/#/p/' + pr.id + '/materiali');
  await expect(page.getByRole('checkbox', { name: /Cassa attiva/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('checkbox', { name: /Monitor wedge/ })).toHaveAttribute('aria-checked', 'false');
  // tolgo una spunta e azzero tutto con conferma
  await page.getByRole('checkbox', { name: /Cassa attiva/ }).click();
  await expect(page.locator('.rit-conta b')).toHaveText('1');
  await page.getByRole('button', { name: 'Azzera spunte' }).click();
  await page.getByRole('button', { name: /Conferma: azzera 1/ }).click();
  await expect(page.locator('.rit-conta b')).toHaveText('0');
  await expect(page.locator('.save-ind')).toHaveText(/Salvato alle/, { timeout: 15000 });
  expect(presiServer(env, adm, pr)).toEqual([]);
  // Modifica: il foglio normale, con le voci intatte
  await page.getByRole('group', { name: 'Modalità della lista' }).getByRole('button', { name: 'Modifica' }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  expect(docServer(env, adm, pr).dati.sezioni[0].righe.map(x => x.voce)).toEqual(['Cassa attiva 12"', 'Monitor wedge', 'Stage box 16/4']);
});

test('Ritiro: senza rete la spunta resta segnata come non salvata e si salva da sola quando la rete torna', async ({ page }) => {
  const env = await setup(page);
  const { adm, pr } = preparaLista(env);
  await login(page, env);
  await apriRitiro(page, null, pr);
  env.failSalva = 2;   // i primi due tentativi di salvataggio cadono
  await page.getByRole('checkbox', { name: /Monitor wedge/ }).click();
  await expect(page.getByText(/1 spunta non salvata: senza connessione, riprovo da solo/)).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('checkbox', { name: /Monitor wedge/ })).toContainText('non salvato');
  await expect(page.locator('.save-ind')).toHaveText(/Salvato alle/, { timeout: 30000 });
  await expect(page.getByText(/spunta non salvata/)).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /Monitor wedge/ })).not.toContainText('non salvato');
  expect(presiServer(env, adm, pr)).toEqual(['m2']);
});

test('Ritiro: due persone spuntano insieme, nessuna spunta si perde', async ({ page }) => {
  const env = await setup(page);
  const { adm, pr } = preparaLista(env);
  await login(page, env);
  await apriRitiro(page, null, pr);
  // un collega spunta lo stage box dal suo telefono mentre io spunto le casse
  env.primaDelSalvataggio = () => {
    const d = docServer(env, adm, pr);
    d.dati.sezioni[0].righe[2].preso = '1';
    expect(apiCall(env, adm, 'documento.salva', { produzione_id: pr.id, tipo: 'materiali', versione: d.versione, dati: d.dati }).ok).toBe(true);
  };
  await page.getByRole('checkbox', { name: /Cassa attiva/ }).click();
  await expect(page.getByRole('checkbox', { name: /Stage box/ })).toHaveAttribute('aria-checked', 'true', { timeout: 15000 });
  await expect(page.locator('.save-ind')).toHaveText(/Salvato alle/, { timeout: 15000 });
  expect(presiServer(env, adm, pr)).toEqual(['m1', 'm3']);
});
