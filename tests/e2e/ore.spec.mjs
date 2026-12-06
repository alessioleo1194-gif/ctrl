/**
 * 0.17.0 · «Scarica ore» di una persona (solo Owner): scelta di periodo, sezioni e giornate, PDF ed Excel veri, nel browser vero
 * (desktop e telefono). Le date stanno nel mese corrente (giorni fissi), come negli altri test del report.
 */
import { test, expect } from 'playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadBackend } from '../mocks/google.mjs';

const API = 'https://api.ctrl.test/exec';
const ADMIN = 'admin@example.com';
const cspErrors = [];
test.afterEach(() => { expect(cspErrors, 'violazioni CSP').toEqual([]); cspErrors.length = 0; });

const OGGI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
const MESE = OGGI.slice(0, 7);
const ANNO = OGGI.slice(0, 4);
const gg = (n) => `${MESE}-${String(n).padStart(2, '0')}`;
const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const NOME_MESE = MESI[Number(MESE.slice(5)) - 1];
const MESI_EN = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

async function setup(page) {
  await page.route(/script\.google(usercontent)?\.com/, (r) => r.abort());
  const env = loadBackend({ adminEmail: ADMIN, calendarEvents: [] });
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

/** Marco: 3 giornate (10 · 12 con load-out dopo mezzanotte · 20) = 13 ore, più una giornata di evento annullato che non deve comparire. */
async function scenario(page) {
  const env = await setup(page);
  const t = tokenFor(env, ADMIN);
  dati(apiCall(env, t, 'utenti.save', { email: 'marco@example.com', nome: 'Marco Serra', ruolo: 'PRODUCTION', colore: 'blu' }));
  dati(apiCall(env, t, 'utenti.save', { email: 'paola@example.com', nome: 'Paola Neri', ruolo: 'PRODUCTION', colore: 'rosa' }));
  const crea = (titolo, data, i, f, luogo) => dati(apiCall(env, t, 'eventi.create', { titolo, data, data_fine: data, ora_inizio: i, ora_fine: f, luogo }));
  const e1 = crea('Concerto al Castello', gg(10), '10:00', '14:00', 'Castello Carlo V, Lecce');
  const e2 = crea('Notte in piazza', gg(12), '22:00', '02:00', 'Piazza Sant\'Oronzo');
  const e3 = crea('Sagra del vino', gg(20), '18:00', '23:00', 'Corte Aperta');
  const e4 = crea('Serata cancellata', gg(25), '18:00', '20:00', 'Teatro');
  const add = (e, email) => dati(apiCall(env, t, 'staff.gestisci', { evento_id: e.id, azione: 'aggiungi', email }));
  add(e1, 'marco@example.com'); add(e2, 'marco@example.com'); add(e3, 'marco@example.com'); add(e3, 'paola@example.com'); add(e4, 'marco@example.com');
  dati(apiCall(env, t, 'eventi.stato', { id: e4.id, stato: 'annullato' }));
  return env;
}

async function apriDaPopup(page, info) {
  await page.goto('/#/');
  const riga = page.locator('.ev', { hasText: 'Concerto al Castello' }).first();
  await page.waitForTimeout(300);
  if (!(await riga.count())) await page.getByRole('button', { name: 'Passati' }).click();
  await expect(riga).toBeVisible();
  const nome = riga.locator('.nm.has-stat', { hasText: 'Marco' });
  if (info.project.name === 'mobile') await nome.tap(); else await nome.hover();
  const pop = page.locator('.stat-pop');
  await expect(pop).toBeVisible();
  await pop.getByRole('button', { name: 'Scarica ore…' }).click();
  const dlg = page.locator('dialog.sheet[open] .ore');
  await expect(dlg).toBeVisible();
  return dlg;
}

const pdfTesto = (file) => execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
async function scaricaFile(page, bottone, atteso) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: bottone }).click()]);
  expect(dl.suggestedFilename()).toBe(atteso);
  const dir = mkdtempSync(join(tmpdir(), 'ctrl-ore-'));
  const file = join(dir, atteso);
  await dl.saveAs(file);
  return { dir, file };
}

test('scarica ore: dal popup sul nome, scelta delle giornate, PDF vero con i totali giusti', async ({ page }, info) => {
  const env = await scenario(page);
  await login(page, env);
  const dlg = await apriDaPopup(page, info);
  await expect(dlg).toContainText('Scarica ore · Marco Serra');
  const righe = dlg.locator('.ore-riga');
  await expect(righe).toHaveCount(3);                                   // l'evento annullato non c'è
  await expect(dlg).not.toContainText('Serata cancellata');
  await expect(dlg.locator('[data-k="ore-sel"]')).toHaveText('13,0');
  await expect(dlg.locator('[data-k="gg-sel"]')).toHaveText('3');
  await expect(righe.filter({ hasText: 'Notte in piazza' })).toContainText('22:00 – 02:00 (+1)');
  expect(await dlg.innerText()).not.toMatch(/\b(null|undefined|NaN)\b/);
  await page.screenshot({ path: `test-results/ore-dialog-${info.project.name}.png` });

  // totale vivo: togliendo una giornata, Nessuna, Tutte
  await righe.filter({ hasText: 'Notte in piazza' }).locator('input').uncheck();
  await expect(dlg.locator('[data-k="ore-sel"]')).toHaveText('9,0');
  await expect(dlg.locator('[data-k="gg-sel"]')).toHaveText('2');
  await dlg.locator('[data-k="nessuna"]').click();
  await expect(dlg.locator('[data-k="ore-sel"]')).toHaveText('0,0');
  await dlg.locator('[data-k="tutte"]').click();
  await expect(dlg.locator('[data-k="ore-sel"]')).toHaveText('13,0');
  await righe.filter({ hasText: 'Notte in piazza' }).locator('input').uncheck();

  // PDF: nome, contenuto, solo le giornate scelte
  const { file } = await scaricaFile(page, 'Scarica PDF', `ORE_Marco_Serra_${NOME_MESE}_${ANNO}.pdf`);
  expect(execFileSync('head', ['-c', '4', file]).toString()).toBe('%PDF');
  const testo = pdfTesto(file);
  expect(testo).toContain('Marco Serra');
  expect(testo).toContain('Concerto al Castello');
  expect(testo).toContain('Sagra del vino');
  expect(testo).not.toContain('Notte in piazza');
  expect(testo).not.toContain('Serata cancellata');
  expect(testo).toMatch(/9,0\s+ORE TOTALI|ORE TOTALI/);
  expect(testo).toContain('9,0');
  expect(testo).not.toMatch(/\b(null|undefined|NaN)\b/);
  expect(testo).toContain('Load-in');
  await expect(page.locator('#toast')).toContainText('File scaricato');
});

test('scarica ore: Excel vero, sezioni e colonne scelte, la notte oltre mezzanotte è una sola giornata', async ({ page }, info) => {
  const env = await scenario(page);
  await login(page, env);
  const dlg = await apriDaPopup(page, info);
  await expect(dlg.locator('.ore-riga')).toHaveCount(3);
  const { dir, file } = await scaricaFile(page, 'Scarica Excel', `ORE_Marco_Serra_${NOME_MESE}_${ANNO}.xlsx`);
  writeFileSync(join(dir, 'check.py'), `
import sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1])
assert wb.sheetnames == ['RIEPILOGO', 'DETTAGLIO'], wb.sheetnames
d = wb['DETTAGLIO']
assert [c.value for c in d[1]] == ['Data','Giorno','Settimana','Evento','Luogo','Load-in','Load-out','Ore'], [c.value for c in d[1]]
assert d.max_row == 7, d.max_row           # intestazione + 3 giornate + totale + riga vuota + nota
assert str(d['H2'].value).startswith('=IF(') and str(d['H5'].value) == '=SUM(H2:H4)', (d['H2'].value, d['H5'].value)
ev = [d.cell(r,4).value for r in range(2,5)]
assert ev == ['Concerto al Castello','Notte in piazza','Sagra del vino'], ev
r = wb['RIEPILOGO']
voci = {row[0].value: row[1].value for row in r.iter_rows(min_row=1, max_row=12) if row[0].value}
assert voci['Tecnico'] == 'Marco Serra' and voci['Ore totali'].startswith('=SUM(DETTAGLIO!')
print('OK')
`);
  expect(execFileSync('python3', ['-I', join(dir, 'check.py'), file], { encoding: 'utf8' }).trim()).toBe('OK');
  // ricalcolo vero con LibreOffice: ore 13, 3 giorni, nessun errore di formula
  const conv = join(dir, 'conv');
  execFileSync('soffice', ['--headless', '--convert-to', 'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,1', '--outdir', conv, file], { stdio: 'ignore', timeout: 90000 });
  const csv = execFileSync('cat', [join(conv, `ORE_Marco_Serra_${NOME_MESE}_${ANNO}-RIEPILOGO.csv`)], { encoding: 'utf8' });
  expect(csv).toMatch(/Ore totali,13/);
  expect(csv).toMatch(/Giorni lavorativi,3/);
  expect(csv).not.toMatch(/#(NAME|VALUE|DIV|REF|N\/A)|Err:/);

  // sezioni: tolto il dettaglio, il file ha solo il riepilogo e le colonne luogo/note si spengono
  await dlg.getByLabel('Dettaglio giornate').uncheck();
  await expect(dlg.locator('[data-opz="luogo"]')).toBeDisabled();
  await expect(dlg.locator('[data-opz="note"]')).toBeDisabled();
  const { dir: d2, file: f2 } = await scaricaFile(page, 'Scarica Excel', `ORE_Marco_Serra_${NOME_MESE}_${ANNO}.xlsx`);
  writeFileSync(join(d2, 'check.py'), `
import sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1]); assert wb.sheetnames == ['RIEPILOGO'], wb.sheetnames
print('OK')
`);
  expect(execFileSync('python3', ['-I', join(d2, 'check.py'), f2], { encoding: 'utf8' }).trim()).toBe('OK');
});

test('scarica ore: controlli — nessuna giornata, nessuna sezione, altro mese, date libere', async ({ page }, info) => {
  const env = await scenario(page);
  await login(page, env);
  const dlg = await apriDaPopup(page, info);
  const righe = dlg.locator('.ore-riga');
  await expect(righe).toHaveCount(3);
  await dlg.locator('[data-k="nessuna"]').click();
  await page.getByRole('button', { name: 'Scarica PDF' }).click();
  await expect(page.locator('#toast')).toContainText('Seleziona almeno una giornata');
  await dlg.locator('[data-k="tutte"]').click();
  for (const s of ['Numeri in alto', 'Ore per settimana', 'Dettaglio giornate']) await dlg.getByLabel(s).uncheck();
  await page.getByRole('button', { name: 'Scarica Excel' }).click();
  await expect(page.locator('#toast')).toContainText('Scegli almeno una sezione');
  await dlg.getByLabel('Numeri in alto').check();
  // altro mese: nessuna giornata
  await dlg.getByLabel('Mese', { exact: true }).fill(`${Number(ANNO) - 1}-01`);
  await expect(dlg).toContainText('Nessuna giornata nel periodo scelto');
  // date libere: solo il 10
  await dlg.getByLabel('Periodo').selectOption('date');
  await dlg.getByLabel('Dal', { exact: true }).fill(gg(10));
  await dlg.getByLabel('Al', { exact: true }).fill(gg(10));
  await expect(righe).toHaveCount(1);
  await expect(dlg.locator('[data-k="ore-sel"]')).toHaveText('4,0');
  // anno intero
  await dlg.getByLabel('Periodo').selectOption('anno');
  await expect(righe).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.sheet[open]')).toHaveCount(0);
});

test('scarica ore: dal Staff Work Report, filtrando un tecnico; il telefono non va in scroll orizzontale', async ({ page }, info) => {
  const env = await scenario(page);
  await login(page, env);
  await page.goto('/#/report');
  await expect(page.locator('table.rp tbody tr').first()).toBeVisible();
  await expect(page.locator('[data-k="ore-persona"]')).toHaveCount(0);   // nessun tecnico scelto
  await page.locator('.rp-tec[data-email="marco@example.com"]').click();
  await page.locator('[data-k="ore-persona"]').click();
  const dlg = page.locator('dialog.sheet[open] .ore');
  await expect(dlg).toContainText('Scarica ore · Marco Serra');
  await expect(dlg.locator('.ore-riga')).toHaveCount(3);
  await expect(dlg.locator('[data-k="ore-sel"]')).toHaveText('13,0');
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(w[0]).toBeLessThanOrEqual(w[1]);
  if (info.project.name === 'mobile') {
    for (const b of await dlg.locator('.btn, .ore-riga, .ore-opz').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(43.5);
  }
  await page.screenshot({ path: `test-results/ore-report-${info.project.name}.png` });
});

test('solo Owner: il popup di Production non c\'è, né il pulsante; il backend rifiuta il report ad altri', async ({ page }) => {
  const env = await scenario(page);
  await login(page, env, 'marco@example.com');
  await expect(page.locator('.nm.has-stat')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Scarica ore…' })).toHaveCount(0);
  const prod = tokenFor(env, 'marco@example.com');
  expect(apiCall(env, prod, 'report.righe', { email: 'marco@example.com' }).error.code).toBe('FORBIDDEN');
  expect(apiCall(env, prod, 'utenti.list', {}).error.code).toBe('FORBIDDEN');
});

test('permesso «report»: un utente senza altri permessi vede lo Staff Work Report e scarica ore, ma non le Impostazioni', async ({ page }, info) => {
  const env = await scenario(page);
  const t = tokenFor(env, ADMIN);
  dati(apiCall(env, t, 'utenti.save', { email: 'osp@example.com', nome: 'Ospite', ruolo: 'VIEWER', colore: 'verde', permessi_extra: ['report'] }));
  dati(apiCall(env, t, 'utenti.save', { email: 'vito@example.com', nome: 'Vito Bruni', ruolo: 'VIEWER', colore: 'rosa' }));
  // Vito, senza il permesso: niente icona e il link diretto lo rimanda indietro
  await login(page, env, 'vito@example.com');
  await expect(page.locator('a[href="#/report"]')).toHaveCount(0);
  await page.goto('/#/report');
  await expect(page.getByRole('heading', { name: 'Staff Work Report' })).toHaveCount(0);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  // l'Ospite con il permesso
  await page.goto('/');
  await login(page, env, 'osp@example.com');
  await expect(page.locator('a[href="#/report"]')).toBeVisible();
  await expect(page.locator('a[href="#/impostazioni"]')).toHaveCount(0);
  await page.locator('a[href="#/report"]').click();
  await expect(page.getByRole('heading', { name: 'Staff Work Report' })).toBeVisible();
  await expect(page.locator('table.rp tbody tr').first()).toBeVisible();
  await page.screenshot({ path: `test-results/ore-ospite-report-${info.project.name}.png`, fullPage: true });
  await page.locator('.rp-tec[data-email="marco@example.com"]').click();
  await page.locator('[data-k="ore-persona"]').click();
  const dlg = page.locator('dialog.sheet[open] .ore');
  await expect(dlg).toContainText('Scarica ore · Marco Serra');
  await expect(dlg.locator('.ore-riga')).toHaveCount(3);
  await expect(dlg.locator('[data-k="ore-sel"]')).toHaveText('13,0');
  const { file } = await scaricaFile(page, 'Scarica PDF', `ORE_Marco_Serra_${NOME_MESE}_${ANNO}.pdf`);
  expect(execFileSync('head', ['-c', '4', file]).toString()).toBe('%PDF');
  await scaricaFile(page, 'Scarica Excel', `ORE_Marco_Serra_${NOME_MESE}_${ANNO}.xlsx`);
  await page.keyboard.press('Escape');
  // l'esportazione mensile dello Staff Work Report funziona anche per lui
  await scaricaFile(page, 'Esporta report mensile (.xlsx)', `STAFF_WORK_REPORT_${MESI_EN[Number(MESE.slice(5)) - 1]}_${ANNO}.xlsx`);
  // niente popup di statistiche sui nomi (restano dell'Owner)
  await expect(page.locator('.nm.has-stat')).toHaveCount(0);
  await page.goto('/#/impostazioni');
  await expect(page.getByRole('heading', { name: 'Impostazioni' })).toHaveCount(0);
});
