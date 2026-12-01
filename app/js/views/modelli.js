import { api } from '../api.js';
import { h, icon, toast, sheet, loading } from '../ui.js';
import { shortDate, stamp } from '../format.js';
import { inSospeso } from '../app.js';

/**
 * Modelli di Production Plan e Material List: liste e piani ricorrenti.
 * - Nel foglio: "Parti da…" (i miei modelli e i documenti di altri eventi) e "Salva come modello".
 * - Pagina Modelli (#/modelli): elenco per tipo, apri e modifica il contenuto, rinomina, duplica, elimina.
 * Solo chi può modificare i documenti; il server lo verifica comunque.
 */
const NOMI = { materiali: 'Material List', plan: 'Production Plan' };
const unita = (tipo, n) => n + (tipo === 'materiali' ? (n === 1 ? ' voce' : ' voci') : (n === 1 ? ' riga' : ' righe'));

/* ── nel foglio ───────────────────────────────────────────────────────────────────────────────────── */

/** Pulsanti "Parti da…" e "Salva come modello" per il foglio aperto (`foglio` = oggetto restituito da crea di plan/materiali). */
export function strumentiModelli({ tipo, produzioneId, foglio }) {
  return [
    h('button', { class: 'btn', type: 'button', onclick: () => partiDa({ tipo, produzioneId, foglio }) }, icon('copy'), 'Parti da…'),
    h('button', { class: 'btn', type: 'button', onclick: () => salvaComeModello({ tipo, foglio }) }, 'Salva come modello')
  ];
}

async function partiDa({ tipo, produzioneId, foglio }) {
  const corpo = h('div', { class: 'mod-menu' }, loading('Modelli…'));
  const form = h('form', { novalidate: true, onsubmit: (e) => e.preventDefault() },
    h('h2', {}, 'Parti da…'),
    corpo,
    h('div', { class: 'actions' },
      h('a', { class: 'btn ghost', href: '#/modelli/' + tipo, onclick: () => dlg.close() }, 'Gestisci modelli'),
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Chiudi')));
  const dlg = sheet(form);
  let l;
  try { l = await api('modelli.lista', { tipo, escludi_produzione: produzioneId }); }
  catch (e) { corpo.replaceChildren(h('div', { class: 'banner' }, e.message)); return; }
  const voce = (titolo, dettaglio, carica) => h('button', { class: 'mod-opz', type: 'button', onclick: () => scegli(titolo, carica) },
    h('span', {}, titolo), h('small', { class: 'help mono' }, dettaglio));
  const gruppi = [];
  gruppi.push(h('div', { class: 'mod-gruppo' }, 'I miei modelli'));
  if (l.modelli.length) l.modelli.forEach(m => gruppi.push(voce(m.nome, unita(tipo, m.voci), () => api('modelli.get', { id: m.id }))));
  else gruppi.push(h('p', { class: 'help mod-vuoto' }, 'Nessun modello: usa «Salva come modello» su un foglio già compilato.'));
  gruppi.push(h('div', { class: 'mod-gruppo' }, 'Eventi passati'));
  if (l.recenti.length) l.recenti.forEach(x => gruppi.push(voce(x.titolo, shortDate(x.data) + ' · ' + unita(tipo, x.voci), () => api('modelli.get', { produzione_id: x.produzione_id, tipo }))));
  else gruppi.push(h('p', { class: 'help mod-vuoto' }, 'Nessun altro evento con ' + NOMI[tipo] + '.'));
  corpo.replaceChildren(...gruppi);

  async function scegli(titolo, carica) {
    corpo.replaceChildren(loading('Apertura di ' + titolo + '…'));
    let m;
    try { m = await carica(); } catch (e) { corpo.replaceChildren(h('div', { class: 'banner' }, e.message)); return; }
    const prova = foglio.applicaModello(m.dati, true);
    const righe = [];
    if (!prova.aggiunte) righe.push(h('p', {}, 'Tutto quello che c\'è in «' + titolo + '» è già nel foglio: non c\'è niente da aggiungere.'));
    else if (prova.vuoto) righe.push(h('p', {}, 'Il foglio è vuoto: lo riempio con ' + unita(tipo, prova.aggiunte) + ' di «' + titolo + '».'));
    else righe.push(h('p', {}, 'Aggiungo ' + unita(tipo, prova.aggiunte) + ' nuove' + (prova.saltate ? '; ' + prova.saltate + ' già presenti le salto' : '') + '.'));
    if (prova.abbinate && prova.abbinate.length) {
      righe.push(h('div', { class: 'map' }, prova.abbinate.flatMap(a => [
        h('span', { class: 'mono' }, 'Giorno ' + a.n + ' →'),
        h('span', {}, a.data ? shortDate(a.data) : (prova.giorniEvento ? 'non usato: l\'evento ha ' + prova.giorniEvento + (prova.giorniEvento === 1 ? ' giornata' : ' giornate') : 'giornata senza data'))])));
    }
    corpo.replaceChildren(h('div', { class: 'mod-conferma' }, h('b', {}, titolo), ...righe));
    const azioni = form.querySelector('.actions');
    azioni.replaceChildren(
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Annulla'),
      prova.aggiunte ? h('button', { class: 'btn primary', type: 'button', onclick: () => {
        const r = foglio.applicaModello(m.dati);
        dlg.close();
        toast(unita(tipo, r.aggiunte) + ' aggiunte da «' + titolo + '»');
      } }, prova.vuoto ? 'Usa' : 'Aggiungi') : null);
  }
}

async function salvaComeModello({ tipo, foglio }) {
  const nome = h('input', { class: 'input', name: 'nome', maxlength: 80, autocomplete: 'off', placeholder: tipo === 'materiali' ? 'es. Club piccolo · 2 casse + 4 monitor' : 'es. Festival 2 giorni' });
  const err = h('p', { class: 'help err', role: 'alert' });
  const nota = h('p', { class: 'help' }, tipo === 'materiali'
    ? 'Si salvano location, voci, quantità e note (senza le spunte del Ritiro).'
    : 'Si salvano crew e attività di ogni giornata, senza date: usandolo, le giornate si abbinano in ordine a quelle dell\'evento.');
  const save = h('button', { class: 'btn primary', type: 'submit' }, 'Salva modello');
  let esistenti = [];
  let sostituisci = null;
  const form = h('form', { novalidate: true },
    h('h2', {}, 'Salva come modello'),
    h('label', { class: 'field' }, h('span', {}, 'Nome del modello'), nome),
    nota, err,
    h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Annulla'), save));
  const dlg = sheet(form);
  nome.focus();
  const controlla = () => {
    sostituisci = esistenti.find(m => m.nome.toLowerCase() === nome.value.trim().toLowerCase()) || null;
    err.textContent = sostituisci ? 'Esiste già un modello con questo nome: salvando ne sostituisci il contenuto.' : '';
    save.textContent = sostituisci ? 'Sostituisci' : 'Salva modello';
  };
  // l'elenco può arrivare dopo che hai già scritto il nome: si ricontrolla appena arriva
  api('modelli.lista', { tipo }).then(l => { esistenti = l.modelli; controlla(); }).catch(() => {});
  nome.addEventListener('input', controlla);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!nome.value.trim()) { err.textContent = 'Dai un nome al modello.'; return; }
    save.disabled = true;
    try {
      const payload = { tipo, nome: nome.value.trim(), dati: foglio.dati() };
      if (sostituisci) Object.assign(payload, { id: sostituisci.id, versione: sostituisci.versione });
      const m = await api('modelli.salva', payload);
      dlg.close();
      toast('Modello «' + m.nome + '» salvato · ' + unita(tipo, m.voci));
    } catch (x) { err.textContent = x.message; save.disabled = false; }
  });
}

/* ── pagina Modelli ───────────────────────────────────────────────────────────────────────────────── */

export async function renderModelli(main, tipo = 'materiali') {
  main.className = 'modelli-pagina';
  main.replaceChildren(loading('Modelli…'));
  let l;
  try { l = await api('modelli.lista', {}); }
  catch (e) { main.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'banner' }, e.message))); return; }
  let modelli = l.modelli;
  const lista = h('div', { class: 'mod-lista' });
  const schede = h('div', { class: 'seg', role: 'group', 'aria-label': 'Tipo di modello' });

  function disegna() {
    schede.replaceChildren(...['materiali', 'plan'].map(t => h('button', { type: 'button', 'aria-pressed': String(t === tipo), onclick: () => { tipo = t; history.replaceState(null, '', '#/modelli/' + t); disegna(); } },
      NOMI[t] + ' · ' + modelli.filter(m => m.tipo === t).length)));
    const qui = modelli.filter(m => m.tipo === tipo);
    lista.replaceChildren(...(qui.length ? qui.map(riga) : [h('p', { class: 'help', style: { padding: '14px' } },
      'Nessun modello di ' + NOMI[tipo] + '. Aprine una compilata e premi «Salva come modello».')]));
  }

  function riga(m) {
    let armato = false;
    const elimina = h('button', { class: 'btn sm ghost', type: 'button', onclick: async () => {
      if (!armato) { armato = true; elimina.textContent = 'Conferma elimina'; setTimeout(() => { if (elimina.isConnected) { armato = false; elimina.textContent = 'Elimina'; } }, 3500); return; }
      try { await api('modelli.elimina', { id: m.id }); modelli = modelli.filter(x => x.id !== m.id); disegna(); toast('Modello eliminato'); }
      catch (e) { toast(e.message, 'err'); }
    } }, 'Elimina');
    return h('div', { class: 'mod-riga', 'data-id': m.id },
      h('div', {}, h('div', { class: 'mod-nome' }, m.nome), h('div', { class: 'help' }, unita(m.tipo, m.voci) + ' · aggiornato ' + stamp(m.aggiornato_il))),
      h('div', { class: 'row mod-azioni' },
        h('a', { class: 'btn sm', href: '#/modello/' + m.id }, 'Apri'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => rinomina(m) }, 'Rinomina'),
        h('button', { class: 'btn sm', type: 'button', onclick: async () => {
          try { const c = await api('modelli.duplica', { id: m.id }); modelli = [...modelli, c].sort((a, b) => a.nome.localeCompare(b.nome, 'it')); disegna(); toast('Creato «' + c.nome + '»'); }
          catch (e) { toast(e.message, 'err'); }
        } }, 'Duplica'),
        elimina));
  }

  function rinomina(m) {
    const nome = h('input', { class: 'input', value: m.nome, maxlength: 80, autocomplete: 'off', 'aria-label': 'Nuovo nome' });
    const err = h('p', { class: 'help err', role: 'alert' });
    const form = h('form', { novalidate: true }, h('h2', {}, 'Rinomina modello'), nome, err,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Annulla'), h('button', { class: 'btn primary', type: 'submit' }, 'Salva')));
    const dlg = sheet(form);
    nome.select();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api('modelli.rinomina', { id: m.id, nome: nome.value, versione: m.versione });
        modelli = modelli.map(x => x.id === m.id ? r : x).sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
        dlg.close(); disegna();
      } catch (x) { err.textContent = x.message; }
    });
  }

  main.replaceChildren(
    h('div', { class: 'mod-testa' }, h('h1', {}, 'Modelli'), schede),
    h('p', { class: 'help' }, 'Liste e piani ricorrenti. Nel foglio di un evento usa «Parti da…» per richiamarli e «Salva come modello» per crearne di nuovi.'),
    h('section', { class: 'card' }, lista));
  disegna();
}

/** Contenuto di un modello, modificabile con lo stesso foglio degli eventi. Si salva con "Salva modello". */
export async function renderModello(main, id) {
  main.className = 'foglio-pagina';
  main.replaceChildren(loading('Apertura del modello…'));
  let m;
  try { m = await api('modelli.get', { id }); }
  catch (e) { main.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'banner' }, e.message), h('p', {}, h('a', { class: 'btn', href: '#/modelli' }, 'Torna ai modelli')))); return; }
  const mod = m.tipo === 'plan' ? await import('./plan.js') : await import('./materiali.js');
  const foglio = mod.crea({ modello: true, produzione: { id: 'modello-' + m.id, nome: m.nome }, eventi: [], dati: m.dati, suggerimenti: [], catalogo_attivita: m.catalogo_attivita || [] }, true);
  let sporco = false, versione = m.versione;
  const stato = h('span', { class: 'save-ind', 'data-stato': 'ok', role: 'status' }, 'Tutto salvato');
  const nome = h('input', { class: 'input mod-nome-in', value: m.nome, maxlength: 80, 'aria-label': 'Nome del modello', autocomplete: 'off' });
  const segna = () => { sporco = true; stato.dataset.stato = 'modifiche'; stato.textContent = 'Modifiche non salvate'; };
  foglio.aggancia(segna);
  nome.addEventListener('input', segna);
  const togli = inSospeso(() => sporco);
  const finestra = (e) => { if (sporco) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', finestra);
  window.addEventListener('hashchange', () => { togli(); window.removeEventListener('beforeunload', finestra); foglio.distruggi && foglio.distruggi(); }, { once: true });
  const salva = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    salva.disabled = true; stato.dataset.stato = 'salvataggio'; stato.textContent = 'Salvataggio…';
    try {
      const r = await api('modelli.salva', { id: m.id, versione, tipo: m.tipo, nome: nome.value, dati: foglio.dati() });
      versione = r.versione; sporco = false;
      stato.dataset.stato = 'ok'; stato.textContent = 'Salvato · ' + unita(m.tipo, r.voci);
    } catch (e) { stato.dataset.stato = 'errore'; stato.textContent = e.message; }
    salva.disabled = false;
  } }, 'Salva modello');
  main.replaceChildren(
    h('nav', { class: 'foglio-nav' }, h('a', { class: 'btn ghost', href: '#/modelli/' + m.tipo, style: { marginLeft: '-8px' } }, icon('back'), 'Modelli')),
    h('div', { class: 'foglio-barra' },
      h('div', { class: 'foglio-titolo' }, h('h1', {}, 'Modello · ' + NOMI[m.tipo])),
      h('div', { class: 'row foglio-azioni' }, stato, salva)),
    h('label', { class: 'field mod-nome-campo' }, h('span', {}, 'Nome'), nome),
    foglio.corpo());
  foglio.dopoMostra && foglio.dopoMostra();
}

