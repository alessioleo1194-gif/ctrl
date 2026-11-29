/**
 * 0.14.0 · PDF di Production Plan e Material List archiviati da soli nell'evento (come un allegato) e lettura
 * degli allegati dentro CTRL (PDF con pdf.js, foto), senza doverli scaricare.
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


/** PDF vero di `n` pagine, scritto a mano con offset corretti (lo legge qualunque lettore, pdf.js compreso). */
function pdfDiProva(n = 2) {
  const oggetti = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (let i = 1; i <= n; i++) {
    const testo = `BT /F1 28 Tf 72 760 Td (Pagina ${i} di prova CTRL) Tj ET`;
    oggetti.push(`<< /Length ${testo.length} >>\nstream\n${testo}\nendstream`);
    const contenuto = oggetti.length;
    oggetti.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contenuto} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    kids.push(`${oggetti.length} 0 R`);
  }
  oggetti[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${n} >>`;
  let out = '%PDF-1.4\n';
  const offset = [];
  oggetti.forEach((o, i) => { offset.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${oggetti.length + 1}\n0000000000 65535 f \n` + offset.map(x => String(x).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${oggetti.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('lettura: un PDF si legge in CTRL con tutte le pagine e lo zoom, si scarica identico; le foto si vedono; Word si scarica soltanto', async ({ page }, info) => {
  const env = await setup(page);
  await openEvent(page, env);
  const box = page.locator('#files-scheda');
  const pdf = pdfDiProva(2);
  await box.getByLabel('Allega file a Scheda tecnica e rider').setInputFiles([
    { name: 'rider band.pdf', mimeType: 'application/pdf', buffer: pdf },
    { name: 'palco.png', mimeType: 'image/png', buffer: PNG },
    { name: 'contratto.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('PK finto') }
  ]);
  await expect(box.getByText('contratto.docx')).toBeVisible();

  // PDF: si apre a tutto schermo, due pagine disegnate
  await box.getByRole('button', { name: /^Leggi rider band\.pdf/ }).click();
  const lettore = page.locator('dialog.lettore[open]');
  await expect(lettore).toBeVisible();
  await expect(lettore.locator('.lettore-corpo[data-pronto="1"]')).toHaveCount(1, { timeout: 15000 });
  await expect(lettore.locator('canvas.lettore-pagina')).toHaveCount(2);
  await expect(lettore.locator('.lettore-info')).toHaveText('2 pagine · 100%');
  const larghezza = await lettore.locator('canvas.lettore-pagina').first().evaluate(c => c.getBoundingClientRect().width);
  await lettore.getByRole('button', { name: 'Ingrandisci' }).click();
  await expect(lettore.locator('.lettore-info')).toHaveText('2 pagine · 125%');
  await expect.poll(() => lettore.locator('canvas.lettore-pagina').first().evaluate(c => c.getBoundingClientRect().width)).toBeGreaterThan(larghezza * 1.2);
  // la prima pagina non è bianca: pdf.js ha disegnato il testo
  const inchiostro = await lettore.locator('canvas.lettore-pagina').first().evaluate(c => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, Math.floor(c.height / 5)).data;
    let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++; return n;
  });
  expect(inchiostro).toBeGreaterThan(50);
  await page.screenshot({ path: `test-results/lettore-pdf-${info.project.name}.png` });
  const [dl] = await Promise.all([page.waitForEvent('download'), lettore.getByRole('button', { name: 'Scarica' }).click()]);
  expect(dl.suggestedFilename()).toBe('rider band.pdf');
  const fs = await import('node:fs');
  expect(Buffer.compare(fs.readFileSync(await dl.path()), pdf)).toBe(0);
  await lettore.getByRole('button', { name: 'Chiudi' }).click();
  await expect(page.locator('dialog.lettore')).toHaveCount(0);

  // foto
  await box.getByRole('button', { name: /^Leggi palco\.png/ }).click();
  await expect(page.locator('dialog.lettore[open] img.lettore-img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.lettore')).toHaveCount(0);

  // Word: nessuna lettura, si scarica
  await expect(box.getByRole('button', { name: /^Leggi contratto\.docx/ })).toHaveCount(0);
  const [dl2] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: /^Scarica contratto\.docx/ }).click()]);
  expect(dl2.suggestedFilename()).toBe('contratto.docx');
  // anche il PDF si scarica dall'elenco senza aprirlo
  const [dl3] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: 'Scarica rider band.pdf', exact: true }).click()]);
  expect(dl3.suggestedFilename()).toBe('rider band.pdf');
});

test('lettura: il Viewer assegnato legge il PDF in CTRL', async ({ page }) => {
  const env = await setup(page);
  const adm = tokenFor(env, ADMIN);
  const ev = apiCall(env, adm, 'eventi.list', {}).data.find(e => e.titolo === 'Cantelmo: Maria Mazzotta');
  expect(apiCall(env, adm, 'utenti.save', { email: 'ospite@example.com', ruolo: 'VIEWER', nome: 'Ospite Prova' }).ok).toBe(true);
  const staff = apiCall(env, adm, 'staff.gestisci', { evento_id: ev.id, azione: 'aggiungi', email: 'ospite@example.com' });
  expect(staff.ok, JSON.stringify(staff)).toBe(true);
  expect(apiCall(env, adm, 'allegati.carica', { evento_id: ev.id, sezione: 'scheda', nome: 'rider.pdf', mime: 'application/pdf', dati: pdfDiProva(1).toString('base64') }).ok).toBe(true);
  await login(page, env, 'ospite@example.com');
  await page.goto('/#/e/' + ev.id);
  await page.locator('#files-scheda').getByRole('button', { name: /^Leggi rider\.pdf/ }).click();
  const lettore = page.locator('dialog.lettore[open]');
  await expect(lettore.locator('.lettore-corpo[data-pronto="1"]')).toHaveCount(1, { timeout: 15000 });
  await expect(lettore.locator('.lettore-info')).toHaveText('1 pagina · 100%');
});

test('PDF automatico: generare il documento lo archivia nell\'evento e accende l\'icona; uscire dopo una modifica lo aggiorna da solo', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'foglio a tastiera: sul telefono c\'è l\'editor a righe, provato a parte');
  const env = await setup(page);
  await openEvent(page, env);
  await page.getByRole('button', { name: /Material List/ }).click();
  await expect(page.getByRole('heading', { name: 'Material List' })).toBeVisible();
  await page.getByLabel('Location · Item · riga 1').click();
  await page.keyboard.type('Mixing Console'); await page.keyboard.press('Tab'); await page.keyboard.type('2');
  await expect(page.locator('.save-ind')).toHaveText(/PDF da aggiornare/, { timeout: 15000 });
  const adm = tokenFor(env, ADMIN);
  const evId = apiCall(env, adm, 'eventi.list', {}).data.find(e => e.titolo === 'Cantelmo: Maria Mazzotta').id;
  const pdfMateriale = () => apiCall(env, adm, 'eventi.get', { id: evId }).data.allegati.materiale;
  expect(pdfMateriale()).toHaveLength(0);

  // Generate list: il documento si vede e il PDF va nell'evento senza premere altro
  await page.getByRole('button', { name: 'Generate list' }).click();
  await expect(page.getByText('Material List: PDF aggiornato nell\'evento')).toBeVisible({ timeout: 20000 });
  expect(pdfMateriale()).toHaveLength(1);
  // tornando all'evento: file nella sezione Lista materiale, icona accesa in elenco, senza ricaricare
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'Event', exact: true }).click();
  await expect(page.locator('#files-materiale')).toContainText(/Material List - Cantelmo Maria Mazzotta/);
  await expect(page.locator('.ev', { hasText: 'Cantelmo: Maria Mazzotta' }).locator('.ind .materiale.on')).toHaveCount(1);
  // il PDF archiviato si legge in CTRL
  await page.locator('#files-materiale').getByRole('button', { name: /^Leggi Material List/ }).click();
  await expect(page.locator('dialog.lettore[open] .lettore-corpo[data-pronto="1"]')).toHaveCount(1, { timeout: 15000 });
  await page.keyboard.press('Escape');

  // modifica e uscita senza generare: il PDF si aggiorna da solo (sostituisce, non accumula)
  const primo = pdfMateriale()[0];
  await page.locator('.doc-btn', { hasText: 'Material List' }).click();
  await expect(page.getByRole('heading', { name: 'Material List' })).toBeVisible();
  await page.getByLabel('Location · Item · riga 2').click();
  await page.keyboard.type('DI Box');
  await page.getByRole('link', { name: 'Event', exact: true }).click();
  await expect(page.getByText('Material List: PDF aggiornato nell\'evento')).toBeVisible({ timeout: 20000 });
  await expect.poll(() => pdfMateriale()[0].id).not.toBe(primo.id);
  expect(pdfMateriale()).toHaveLength(1);
  await expect(page.locator('#files-materiale .file')).toHaveCount(1);
});

test('PDF automatico: il Production Plan generato accende l\'icona del piano', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'foglio a tastiera: sul telefono c\'è l\'editor a righe, provato a parte');
  const env = await setup(page);
  await openEvent(page, env);
  await page.getByRole('button', { name: /Production Plan/ }).click();
  await expect(page.getByRole('heading', { name: 'Production Plan' })).toBeVisible();
  await page.getByRole('button', { name: 'Generate PdP' }).click();
  await expect(page.getByText('Production Plan: PDF aggiornato nell\'evento')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'Event', exact: true }).click();
  await expect(page.locator('#files-piano')).toContainText(/Production Plan/);
  await expect(page.locator('.ev', { hasText: 'Cantelmo: Maria Mazzotta' }).locator('.ind .piano.on')).toHaveCount(1);
});
