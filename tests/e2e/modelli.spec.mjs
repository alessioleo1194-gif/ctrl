/**
 * 0.14.0 · Modelli di Material List e Production Plan: "Parti da…" (modelli ed eventi passati), "Salva come modello",
 * pagina Modelli (apri e modifica, rinomina, duplica, elimina). Solo per chi può modificare i documenti.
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


const LISTA_A = { sezioni: [{ id: 's1', nome: 'MAIN STAGE', righe: [
  { id: 'm1', voce: 'Cassa attiva 12"', qta: '2', note: 'con powercon', preso: '1' },
  { id: 'm2', voce: 'Monitor wedge', qta: '4', note: '' },
  { id: 'm3', voce: 'Stage box 16/4', qta: '1', note: '' }] },
  { id: 's2', nome: 'BACKLINE', righe: [{ id: 'm4', voce: 'Amplificatore basso', qta: '1', note: '' }] }] };

function prepara(env) {
  const adm = tokenFor(env, ADMIN);
  const evs = apiCall(env, adm, 'eventi.list', {}).data;
  const a = evs.find(e => e.titolo === 'Cantelmo: Maria Mazzotta');
  const b = evs.find(e => e.titolo.startsWith('Cantelmo: Swing'));
  const pa = apiCall(env, adm, 'produzione.assicura', { evento_id: a.id }).data;
  const pb = apiCall(env, adm, 'produzione.assicura', { evento_id: b.id }).data;
  expect(apiCall(env, adm, 'documento.salva', { produzione_id: pa.id, tipo: 'materiali', versione: '0', dati: LISTA_A }).ok).toBe(true);
  return { adm, a, b, pa, pb };
}
const doc = (env, adm, pid, tipo) => apiCall(env, adm, 'documento.get', { produzione_id: pid, tipo }).data;
const voci = (d) => (d.dati ? d.dati.sezioni : []).flatMap(s => s.righe.filter(r => r.voce).map(r => s.nome + ' / ' + r.voce));

test('Parti da…: una lista di un evento passato riempie il foglio vuoto, senza spunte; poi diventa un modello', async ({ page }, info) => {
  const env = await setup(page);
  const { adm, pb } = prepara(env);
  await login(page, env);
  await page.goto('/#/p/' + pb.id + '/materiali');
  await expect(page.getByRole('heading', { name: 'Material List' })).toBeVisible();
  await page.getByRole('button', { name: 'Parti da…' }).click();
  const dlg = page.locator('dialog[open]');
  await expect(dlg.getByText('Nessun modello')).toBeVisible();
  await dlg.getByRole('button', { name: /Cantelmo: Maria Mazzotta/ }).click();
  await expect(dlg).toContainText('Il foglio è vuoto: lo riempio con 4 voci');
  await page.screenshot({ path: `test-results/modelli-parti-da-${info.project.name}.png` });
  await dlg.getByRole('button', { name: 'Usa' }).click();
  await expect(page.getByText('4 voci aggiunte da «Cantelmo: Maria Mazzotta»')).toBeVisible();
  await expect.poll(() => voci(doc(env, adm, pb.id, 'materiali')), { timeout: 15000 }).toEqual(['MAIN STAGE / Cassa attiva 12"', 'MAIN STAGE / Monitor wedge', 'MAIN STAGE / Stage box 16/4', 'BACKLINE / Amplificatore basso']);
  expect(doc(env, adm, pb.id, 'materiali').dati.sezioni[0].righe.some(r => r.preso)).toBe(false);
  // con lo stato "PDF da aggiornare" e i pulsanti in più la pagina resta larga quanto lo schermo (sul telefono si allargava)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);

  // salva come modello, poi lo stesso modello non ha più niente da aggiungere
  await page.getByRole('button', { name: 'Salva come modello' }).click();
  await page.locator('dialog[open]').getByLabel('Nome del modello').fill('Club piccolo');
  await page.screenshot({ path: `test-results/modelli-salva-${info.project.name}.png` });
  await page.locator('dialog[open]').getByRole('button', { name: 'Salva modello' }).click();
  await expect(page.getByText('Modello «Club piccolo» salvato · 4 voci')).toBeVisible();
  await page.getByRole('button', { name: 'Parti da…' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: /Club piccolo/ }).click();
  await expect(page.locator('dialog[open]')).toContainText('è già nel foglio');
  await expect(page.locator('dialog[open]').getByRole('button', { name: /Aggiungi|Usa/ })).toHaveCount(0);
  await page.locator('dialog[open]').getByRole('button', { name: 'Annulla' }).click();
  // salvare con lo stesso nome chiede di sostituire
  await page.getByRole('button', { name: 'Salva come modello' }).click();
  await page.locator('dialog[open]').getByLabel('Nome del modello').fill('club PICCOLO');
  await expect(page.locator('dialog[open]')).toContainText('salvando ne sostituisci il contenuto');
  await expect(page.locator('dialog[open]').getByRole('button', { name: 'Sostituisci' })).toBeVisible();
});

test('Salva come modello: il nome già usato si riconosce anche se l\'elenco dei modelli arriva dopo che l\'hai scritto', async ({ page }) => {
  const env = await setup(page);
  const { adm, pb } = prepara(env);
  apiCall(env, adm, 'modelli.salva', { tipo: 'materiali', nome: 'Club piccolo', dati: LISTA_A });
  await login(page, env);
  await page.goto('/#/p/' + pb.id + '/materiali');
  await expect(page.getByRole('heading', { name: 'Material List' })).toBeVisible();
  // l'elenco dei modelli arriva in ritardo (rete lenta)
  let rilascia;
  const attesa = new Promise(r => { rilascia = r; });
  await page.route(API, async (route) => {
    if (JSON.parse(route.request().postData()).action === 'modelli.lista') await attesa;
    await route.fallback();
  });
  await page.getByRole('button', { name: 'Salva come modello' }).click();
  await page.locator('dialog[open]').getByLabel('Nome del modello').fill('club PICCOLO');
  await expect(page.locator('dialog[open]').getByRole('button', { name: 'Salva modello' })).toBeVisible();
  rilascia();
  await expect(page.locator('dialog[open]')).toContainText('salvando ne sostituisci il contenuto');
  await expect(page.locator('dialog[open]').getByRole('button', { name: 'Sostituisci' })).toBeVisible();
});

test('Parti da…: su un foglio già scritto aggiunge solo le voci che mancano', async ({ page }) => {
  const env = await setup(page);
  const { adm, pb } = prepara(env);
  expect(apiCall(env, adm, 'documento.salva', { produzione_id: pb.id, tipo: 'materiali', versione: '0', dati: { sezioni: [{ id: 'x1', nome: 'main stage', righe: [{ id: 'y1', voce: 'monitor WEDGE', qta: '2' }, { id: 'y2', voce: 'Mixer', qta: '1' }] }] } }).ok).toBe(true);
  await login(page, env);
  await page.goto('/#/p/' + pb.id + '/materiali');
  await page.getByRole('button', { name: 'Parti da…' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: /Cantelmo: Maria Mazzotta/ }).click();
  await expect(page.locator('dialog[open]')).toContainText('Aggiungo 3 voci nuove; 1 già presenti le salto');
  await page.locator('dialog[open]').getByRole('button', { name: 'Aggiungi' }).click();
  await expect.poll(() => voci(doc(env, adm, pb.id, 'materiali')), { timeout: 15000 }).toEqual(['main stage / monitor WEDGE', 'main stage / Mixer', 'main stage / Cassa attiva 12"', 'main stage / Stage box 16/4', 'BACKLINE / Amplificatore basso']);
});

test('Production Plan: il modello porta crew e attività senza date; giornate abbinate in ordine', async ({ page }) => {
  const env = await setup(page);
  const { adm, pa } = prepara(env);
  const m = apiCall(env, adm, 'modelli.salva', { tipo: 'plan', nome: 'Festival 2 giorni', dati: { crew: [{ id: 'c1', nome: 'Mario Rossi', ruolo: 'FOH' }], giorni: [
    { id: 'g1', data: '2026-01-01', righe: [{ id: 'r1600', ora: '16:00', att: 'Load-in', loc: 'Main' }, { id: 'r1615', ora: '16:15', att: 'Line check' }] },
    { id: 'g2', data: '2026-01-02', righe: [{ id: 'r2100', ora: '21:00', att: 'Show Start' }] }] } });
  expect(m.ok, JSON.stringify(m)).toBe(true);
  await login(page, env);
  await page.goto('/#/p/' + pa.id + '/plan');
  await expect(page.getByRole('heading', { name: 'Production Plan' })).toBeVisible();
  await page.getByRole('button', { name: 'Parti da…' }).click();
  const dlg = page.locator('dialog[open]');
  await dlg.getByRole('button', { name: /Festival 2 giorni/ }).click();
  await expect(dlg).toContainText('Giorno 1 →');
  await expect(dlg).toContainText('Giorno 2 →');
  await expect(dlg).toContainText("non usato: l'evento ha 1 giornata");
  await dlg.getByRole('button', { name: /Usa|Aggiungi/ }).click();
  await expect.poll(() => {
    const d = doc(env, adm, pa.id, 'plan').dati;
    if (!d) return null;
    return { crew: d.crew.map(c => c.nome), righe: d.giorni[0].righe.filter(r => r.att).map(r => r.ora + ' ' + r.att), data: d.giorni[0].data };
  }, { timeout: 15000 }).toEqual({ crew: ['Mario Rossi'], righe: ['16:00 Load-in', '16:15 Line check'], data: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
});

test('pagina Modelli: elenco per tipo, rinomina, duplica, elimina con conferma, apri e modifica il contenuto', async ({ page }, info) => {
  const env = await setup(page);
  const adm = tokenFor(env, ADMIN);
  const m = apiCall(env, adm, 'modelli.salva', { tipo: 'materiali', nome: 'Cantelmo standard', dati: LISTA_A }).data;
  apiCall(env, adm, 'modelli.salva', { tipo: 'plan', nome: 'Concerto club', dati: { crew: [{ id: 'c1', nome: 'Mario Rossi', ruolo: 'FOH' }], giorni: [] } });
  await login(page, env);
  await page.getByRole('link', { name: 'Impostazioni' }).click();
  await page.getByRole('link', { name: 'Apri Modelli' }).click();
  await expect(page.getByRole('heading', { name: 'Modelli' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Material List · 1' })).toHaveAttribute('aria-pressed', 'true');
  const riga = page.locator('.mod-riga', { hasText: 'Cantelmo standard' });
  await expect(riga).toContainText('4 voci');
  await page.screenshot({ path: `test-results/modelli-pagina-${info.project.name}.png` });
  await page.getByRole('button', { name: 'Production Plan · 1' }).click();
  await expect(page.locator('.mod-riga', { hasText: 'Concerto club' })).toBeVisible();
  await page.getByRole('button', { name: 'Material List · 1' }).click();
  // rinomina
  await riga.getByRole('button', { name: 'Rinomina' }).click();
  await page.locator('dialog[open]').getByLabel('Nuovo nome').fill('Cantelmo 2026');
  await page.locator('dialog[open]').getByRole('button', { name: 'Salva' }).click();
  const r2 = page.locator('.mod-riga', { hasText: 'Cantelmo 2026' });
  await expect(r2).toBeVisible();
  // duplica ed elimina la copia (due tocchi)
  await r2.getByRole('button', { name: 'Duplica' }).click();
  const copia = page.locator('.mod-riga', { hasText: 'Cantelmo 2026 (copia)' });
  await expect(copia).toBeVisible();
  await copia.getByRole('button', { name: 'Elimina' }).click();
  await expect(copia).toBeVisible();
  await copia.getByRole('button', { name: 'Conferma elimina' }).click();
  await expect(copia).toHaveCount(0);
  expect(apiCall(env, adm, 'modelli.lista', { tipo: 'materiali' }).data.modelli.map(x => x.nome)).toEqual(['Cantelmo 2026']);
  // apri: il contenuto si modifica con lo stesso foglio e si salva
  await r2.getByRole('link', { name: 'Apri' }).click();
  await expect(page.getByRole('heading', { name: 'Modello · Material List' })).toBeVisible();
  await expect(page.locator('.save-ind')).toHaveText('Tutto salvato');
  await page.getByLabel('Nome del modello').fill('Cantelmo base');
  await expect(page.locator('.save-ind')).toHaveText('Modifiche non salvate');
  await page.getByRole('button', { name: 'Salva modello' }).click();
  await expect(page.locator('.save-ind')).toHaveText('Salvato · 4 voci');
  expect(apiCall(env, adm, 'modelli.get', { id: m.id }).data.nome).toBe('Cantelmo base');
  if (info.project.name === 'desktop') {
    await page.getByLabel('MAIN STAGE · Item · riga 4').click();
    await page.keyboard.type('Asta microfono');
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Salva modello' }).click();
    await expect(page.locator('.save-ind')).toHaveText('Salvato · 5 voci');
    expect(apiCall(env, adm, 'modelli.get', { id: m.id }).data.dati.sezioni[0].righe.map(r => r.voce)).toContain('Asta microfono');
  }
  await page.getByRole('link', { name: 'Modelli' }).click();
  await expect(page.locator('.mod-riga', { hasText: 'Cantelmo base' })).toBeVisible();
});

test('modelli: il Viewer non arriva alla pagina e non ha i pulsanti', async ({ page }) => {
  const env = await setup(page);
  const tok = tokenFor(env, ADMIN);
  apiCall(env, tok, 'utenti.save', { email: 'viewer@example.com', nome: 'Viola Viewer', ruolo: 'VIEWER' });
  await login(page, env, 'viewer@example.com');
  await page.goto('/#/modelli/materiali');
  await expect(page.getByRole('heading', { name: 'Modelli' })).toHaveCount(0);
  await expect(page).toHaveURL(/#\/$/);
});
