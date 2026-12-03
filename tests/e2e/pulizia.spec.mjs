/**
 * 0.16.0 · Pulizia: elimina (solo Owner, una conferma), sovrapposizioni solo tra eventi visibili, 4 nomi in anteprima,
 * colori per calendario, icona di pericolo e compartimento Noleggio nella Material List, conferma dei doppioni.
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
  const env = loadBackend({ adminEmail: ADMIN, calendarEvents: opzioni.calendario || [], cantelmoEvents: opzioni.cantelmo || [] });
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused/.test(m.text())) cspErrors.push(m.text()); });
  env.ctx.setupProduzione();
  await page.addInitScript((url) => { window.__CTRL_API__ = url; }, API);
  await page.route(API, async (route) => {
    const out = JSON.parse(JSON.stringify(env.ctx.handleRequest(route.request().postData())));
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
const rigaEv = (page, titolo) => page.locator('.ev').filter({ has: page.locator('.t', { hasText: new RegExp('^' + titolo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }) });
const lista = (env, tok) => dati(apiCall(env, tok, 'eventi.list', {}));

const cc = () => [
  { id: 'cc-1', title: 'Jazz night', allDay: true, start: isoDay(3), end: isoDay(4), description: 'Fonte CoolClub' },
  { id: 'cc-2', title: 'Convegno Museo', allDay: true, start: isoDay(5), end: isoDay(6) }
];
function rome(day, hm) {
  for (const off of [0, 1, 2, 3]) {
    const d = new Date(`${day}T${hm}:00Z`);
    d.setUTCHours(d.getUTCHours() - off);
    const f = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    if (f.replace(' ', 'T') === `${day}T${hm}`) return d.toISOString();
  }
  throw new Error('orario');
}
const ct = () => [{ id: 'ct-1', title: 'Cantelmo: Festa Adisu', allDay: true, start: isoDay(7), end: isoDay(8) }];

test('Owner: cestino in lista, una sola conferma, l\'evento sparisce e non torna', async ({ page }, info) => {
  const env = await setup(page, { calendario: cc() });
  await login(page, env);
  const riga = rigaEv(page, 'Jazz night');
  await expect(riga).toHaveCount(1);
  const cestino = page.locator('.evw', { has: riga }).locator('.ev-del');
  await expect(cestino).toBeVisible();
  const box = await cestino.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(40); expect(box.height).toBeGreaterThanOrEqual(40);
  await cestino.click();                                   // primo tocco: arma
  await expect(cestino).toContainText('Conferma eliminazione');
  await expect(riga).toHaveCount(1);
  await page.screenshot({ path: `test-results/pulizia-conferma-${info.project.name}.png` });
  await cestino.click();                                   // secondo tocco: elimina
  await expect(rigaEv(page, 'Jazz night')).toHaveCount(0);
  await expect(rigaEv(page, 'Convegno Museo')).toHaveCount(1);
  const adm = tokenFor(env, ADMIN);
  expect(lista(env, adm).map(e => e.titolo)).not.toContain('Jazz night');
  dati(apiCall(env, adm, 'sync.run', {}));                 // il Calendar ce l'ha ancora: non deve tornare
  expect(lista(env, adm).map(e => e.titolo)).not.toContain('Jazz night');
  await page.reload();
  await expect(page.getByRole('list')).toBeVisible();
  await expect(rigaEv(page, 'Jazz night')).toHaveCount(0);
});

test('Owner: il primo tocco si disarma da solo e non elimina nulla', async ({ page }) => {
  const env = await setup(page, { calendario: cc() });
  await login(page, env);
  const cestino = page.locator('.evw', { has: rigaEv(page, 'Jazz night') }).locator('.ev-del');
  await cestino.click();
  await expect(cestino).toContainText('Conferma eliminazione');
  await expect(cestino).not.toContainText('Conferma eliminazione', { timeout: 6000 });
  await expect(rigaEv(page, 'Jazz night')).toHaveCount(1);
});

test('Owner: «Elimina evento» nel dettaglio, una sola conferma, torna all\'elenco', async ({ page }) => {
  const env = await setup(page, { calendario: cc() });
  await login(page, env);
  await rigaEv(page, 'Convegno Museo').click();
  await expect(page.getByRole('heading', { name: 'Convegno Museo' })).toBeVisible();
  const el = page.locator('[data-k="elimina-evento"]');
  await expect(page.getByRole('button', { name: 'Archivia evento' })).toHaveCount(0);
  await el.click();
  await expect(el).toHaveText('Conferma eliminazione');
  await el.click();
  await expect(rigaEv(page, 'Convegno Museo')).toHaveCount(0);
  await expect(rigaEv(page, 'Jazz night')).toHaveCount(1);
  expect(lista(env, tokenFor(env, ADMIN)).map(e => e.titolo)).toEqual(['Jazz night']);
});

test('chi non è Owner non vede il cestino e il server rifiuta', async ({ page }) => {
  const env = await setup(page, { calendario: cc() });
  const adm = tokenFor(env, ADMIN);
  dati(apiCall(env, adm, 'utenti.save', { email: 'manuel@example.com', nome: 'Manuel R.', ruolo: 'PRODUCTION' }));
  await login(page, env, 'manuel@example.com');
  await expect(rigaEv(page, 'Jazz night')).toHaveCount(1);
  await expect(page.locator('.ev-del')).toHaveCount(0);
  const tok = tokenFor(env, 'manuel@example.com');
  const id = lista(env, adm)[0].id;
  expect(apiCall(env, tok, 'eventi.elimina', { id }).ok).toBe(false);
  expect(lista(env, adm)).toHaveLength(2);
});

test('sovrapposizione: sparisce dall\'elenco quando l\'altro evento viene eliminato', async ({ page }) => {
  const g = isoDay(3);
  const env = await setup(page, { calendario: [
    { id: 'o-1', title: 'Concerto sala', start: rome(g, '20:00'), end: rome(g, '23:00') },
    { id: 'o-2', title: 'Cena sponsor', start: rome(g, '21:00'), end: rome(g, '23:30') }
  ] });
  const adm = tokenFor(env, ADMIN);
  dati(apiCall(env, adm, 'utenti.save', { email: 'manuel@example.com', nome: 'Manuel R.', ruolo: 'PRODUCTION' }));
  for (const e of lista(env, adm)) dati(apiCall(env, adm, 'staff.gestisci', { evento_id: e.id, azione: 'aggiungi', email: 'manuel@example.com' }));
  await login(page, env);
  await expect(page.locator('.ev .lv-rosso')).toHaveCount(2);
  const cestino = page.locator('.evw', { has: rigaEv(page, 'Cena sponsor') }).locator('.ev-del');
  await cestino.click(); await cestino.click();
  await expect(rigaEv(page, 'Cena sponsor')).toHaveCount(0);
  await expect(page.locator('.ev .lv-rosso')).toHaveCount(0);
  await expect(rigaEv(page, 'Concerto sala')).toHaveCount(1);
});

test('anteprima: 4 nomi senza «+», dal quinto «+N»; nessuno spezza la riga', async ({ page }, info) => {
  const env = await setup(page, { calendario: cc() });
  const adm = tokenFor(env, ADMIN);
  const ev = lista(env, adm).find(e => e.titolo === 'Jazz night');
  const persone = ['Anna Rossi', 'Bruno Verdi', 'Carla Neri', 'Dario Blu', 'Elena Gialli'];
  persone.forEach(n => dati(apiCall(env, adm, 'utenti.save', { email: n.split(' ')[0].toLowerCase() + '@example.com', nome: n, ruolo: 'PRODUCTION' })));
  const quattro = lista(env, adm).find(e => e.titolo === 'Convegno Museo');
  persone.slice(0, 4).forEach(n => dati(apiCall(env, adm, 'staff.gestisci', { evento_id: quattro.id, azione: 'aggiungi', email: n.split(' ')[0].toLowerCase() + '@example.com' })));
  persone.forEach(n => dati(apiCall(env, adm, 'staff.gestisci', { evento_id: ev.id, azione: 'aggiungi', email: n.split(' ')[0].toLowerCase() + '@example.com' })));
  await login(page, env);
  const q = rigaEv(page, 'Convegno Museo');
  await expect(q.locator('.names .nm:not(.more)')).toHaveCount(4);
  await expect(q.locator('.names .more')).toHaveCount(0);
  const c = rigaEv(page, 'Jazz night');
  await expect(c.locator('.names .nm:not(.more)')).toHaveCount(4);
  await expect(c.locator('.names .more')).toHaveText('+1');
  // niente scorrimento orizzontale della pagina
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: `test-results/pulizia-nomi-${info.project.name}.png` });
});

test('colori: Cantelmo arancione, solo CoolClub rosso, manuale col suo colore', async ({ page }, info) => {
  const env = await setup(page, { calendario: [...cc(), { id: 'cc-adisu', title: 'Cantelmo: Festa ADISU', allDay: true, start: isoDay(7), end: isoDay(8) }], cantelmo: ct() });
  const adm = tokenFor(env, ADMIN);
  dati(apiCall(env, adm, 'eventi.create', { titolo: 'Evento manuale', data: isoDay(9), data_fine: isoDay(9), colore: '#2e7d32' }));
  await login(page, env);
  const colore = (t) => rigaEv(page, t).locator('.bar').evaluate(el => getComputedStyle(el).backgroundColor);
  const css = (v) => page.evaluate((n) => { const d = document.createElement('div'); d.style.background = `var(${n})`; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }, v);
  expect(await colore('Jazz night')).toBe(await css('--src-cc'));
  expect(await colore('Cantelmo: Festa Adisu')).toBe(await css('--src-ct'));
  expect(await colore('Evento manuale')).toBe('rgb(46, 125, 50)');
  await rigaEv(page, 'Cantelmo: Festa Adisu').click();
  await expect(page.getByRole('heading', { name: 'Cantelmo: Festa Adisu' })).toBeVisible();
  const barraDett = await page.locator('.detail-head').evaluate(el => getComputedStyle(el, '::before').backgroundColor);
  expect(barraDett).toBe(await css('--src-ct'));
  await page.screenshot({ path: `test-results/pulizia-colori-${info.project.name}.png` });
});

const NOL = (voci) => ({ sezioni: [
  { id: 's1', nome: 'MAIN STAGE', righe: [{ id: 'm1', voce: 'Cassa 12"', qta: '2', note: '' }] },
  { id: 's-noleggio', nome: 'Noleggio', noleggio: true, righe: voci }
] });

test('icona di pericolo: spenta senza noleggio, accesa con le voci (tooltip), si aggiorna salvando la lista', async ({ page }, info) => {
  const env = await setup(page, { calendario: cc() });
  const adm = tokenFor(env, ADMIN);
  const ev = lista(env, adm).find(e => e.titolo === 'Jazz night');
  const pr = dati(apiCall(env, adm, 'produzione.assicura', { evento_id: ev.id }));
  await login(page, env);
  const ico = () => rigaEv(page, 'Jazz night').locator('.ind svg.rischio');
  await expect(ico()).toHaveCount(1);
  await expect(ico()).not.toHaveClass(/\bon\b/);
  // sotto l'icona del materiale (stessa colonna, riga sotto)
  const m = await rigaEv(page, 'Jazz night').locator('.ind svg.materiale').boundingBox();
  const r = await ico().boundingBox();
  expect(Math.abs((r.x + r.width / 2) - (m.x + m.width / 2))).toBeLessThan(3);
  expect(r.y).toBeGreaterThan(m.y + m.height - 2);
  // scrivo il noleggio dal foglio
  await page.goto('/#/p/' + pr.id + '/materiali');
  await expect(page.getByRole('heading', { name: 'Material List' })).toBeVisible();
  const sez = page.locator('section.sez-noleggio');
  await expect(sez).toHaveCount(1);
  await expect(sez.locator('.sez-nome.fisso')).toHaveText('Noleggio');
  await expect(sez.getByRole('button', { name: /Delete location|Duplicate/ })).toHaveCount(0);
  if (info.project.name === 'mobile') {            // sul telefono: editor a righe, un campo per volta
    await sez.getByRole('button', { name: /Aggiungi riga/ }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Item').fill('Americana 6 m');
    await dlg.getByLabel('Quantity').fill('2');
    await dlg.getByLabel('Da chi').fill('Eventi Sud srl');
    await dlg.getByRole('button', { name: 'Fatto' }).click();
    await expect(sez.locator('.rm-riga')).toContainText('Da: Eventi Sud srl');
  } else {
    await sez.getByLabel(/Noleggio · Item · riga 1/).fill('Americana 6 m');
    await sez.getByLabel(/Noleggio · Quantity · riga 1/).fill('2');
    await sez.getByLabel(/Noleggio · Da chi · riga 1/).fill('Eventi Sud srl');
  }
  await expect(sez.locator('.sez-conta')).toHaveText('1');   // il contatore segue le voci scritte
  await expect(page.locator('.save-ind')).toContainText('Salvato', { timeout: 8000 });
  const doc = dati(apiCall(env, adm, 'documento.get', { produzione_id: pr.id, tipo: 'materiali' }));
  const nol = doc.dati.sezioni.filter(s => s.noleggio);
  expect(nol).toHaveLength(1);
  expect(nol[0].righe[0]).toMatchObject({ voce: 'Americana 6 m', qta: '2', fornitore: 'Eventi Sud srl' });
  expect(doc.dati.sezioni.at(-1).noleggio).toBe(true);
  await page.screenshot({ path: `test-results/pulizia-noleggio-${info.project.name}.png`, fullPage: true });
  await page.goto('/#/');
  await expect(ico()).toHaveClass(/\bon\b/);
  await expect(ico().locator('title')).toHaveText('Materiale da noleggiare: 1 voce');
  await page.screenshot({ path: `test-results/pulizia-icona-${info.project.name}.png` });
});

test('Noleggio: nel PDF/anteprima in fondo con «Da chi», nel Ritiro «Da: …», sempre ultimo anche aggiungendo una location', async ({ page }) => {
  const env = await setup(page, { calendario: cc() });
  const adm = tokenFor(env, ADMIN);
  const ev = lista(env, adm).find(e => e.titolo === 'Jazz night');
  const pr = dati(apiCall(env, adm, 'produzione.assicura', { evento_id: ev.id }));
  dati(apiCall(env, adm, 'documento.salva', { produzione_id: pr.id, tipo: 'materiali', versione: '0', dati: NOL([{ id: 'n1', voce: 'Americana 6 m', qta: '2', note: 'con base', fornitore: 'Eventi Sud srl' }]) }));
  await login(page, env);
  await page.goto('/#/p/' + pr.id + '/materiali');
  await expect(page.getByRole('heading', { name: 'Material List' })).toBeVisible();
  // una nuova location va prima del Noleggio
  await page.getByLabel('New location name').fill('BACKLINE');
  await page.getByLabel('New location name').press('Enter');
  const ordine = await page.locator('section.sez:not(.nuova-sez)').evaluateAll(els => els.map(e => e.classList.contains('sez-noleggio') ? 'NOL' : 'LOC'));
  expect(ordine).toEqual(['LOC', 'LOC', 'NOL']);
  // Ritiro
  await page.getByRole('group', { name: 'Modalità della lista' }).getByRole('button', { name: 'Ritiro' }).click();
  await expect(page.getByRole('checkbox', { name: /Americana/ })).toContainText('Da: Eventi Sud srl');
  await page.getByRole('group', { name: 'Modalità della lista' }).getByRole('button', { name: 'Modifica' }).click();
  // documento
  await page.getByRole('button', { name: 'Generate list' }).click();
  const tabelle = page.locator('.doc-tab');
  await expect(tabelle).toHaveCount(2);
  await expect(tabelle.last().locator('th')).toHaveText(['Item', 'Qty', 'Rent from', 'Notes']);
  await expect(tabelle.last().locator('tbody tr').first()).toContainText('Eventi Sud srl');
  await expect(page.locator('h2').last()).toHaveText('Rental');
});

test('Noleggio: aprire la lista senza scrivere nulla non cambia il documento e i modelli non lo contengono', async ({ page }) => {
  const env = await setup(page, { calendario: cc() });
  const adm = tokenFor(env, ADMIN);
  const ev = lista(env, adm).find(e => e.titolo === 'Jazz night');
  const pr = dati(apiCall(env, adm, 'produzione.assicura', { evento_id: ev.id }));
  await login(page, env);
  await page.goto('/#/p/' + pr.id + '/materiali');
  await expect(page.locator('section.sez-noleggio')).toHaveCount(1);
  await expect(page.locator('.save-ind')).toContainText('Tutto salvato');
  const doc = dati(apiCall(env, adm, 'documento.get', { produzione_id: pr.id, tipo: 'materiali' }));
  expect(((doc.dati && doc.dati.sezioni) || []).filter(s => s.noleggio)).toHaveLength(0);   // nulla da salvare: la sezione vuota non entra nel documento
  expect(lista(env, adm).find(e => e.titolo === 'Jazz night').noleggio_n).toBe(0);
});

test('creare a mano un evento simile a uno esistente chiede conferma; il secondo invio crea', async ({ page }) => {
  const env = await setup(page, { calendario: cc() });
  await login(page, env);
  const adm = tokenFor(env, ADMIN);
  const data = lista(env, adm).find(e => e.titolo === 'Jazz night').data;
  await page.getByRole('button', { name: 'Nuovo evento' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Titolo *').fill('Jazz Night');
  await dlg.getByLabel('Data *').fill(data);
  await dlg.getByRole('button', { name: 'Crea evento' }).click();
  await expect(dlg).toContainText('Esiste già «Jazz night»');
  await expect(dlg.getByRole('button', { name: 'Crea comunque' })).toBeVisible();
  expect(lista(env, adm).filter(e => e.titolo.toLowerCase() === 'jazz night')).toHaveLength(1);
  await dlg.getByRole('button', { name: 'Crea comunque' }).click();
  await expect(page.getByRole('heading', { name: 'Jazz Night' })).toBeVisible();
  expect(lista(env, adm).filter(e => e.titolo.toLowerCase() === 'jazz night')).toHaveLength(2);
});
