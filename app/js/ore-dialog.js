import { api } from './api.js';
import { h, icon, sheet, toast, loading } from './ui.js';
import { today } from './format.js';
import { preparaOre, costruisciOreXlsx, nomeFileOre, testoPeriodo, OPZIONI_PREDEFINITE, ore1, dataIt, giornoDi } from './ore-persona.js';

/**
 * Finestra «Scarica ore» di una persona (solo Owner): si sceglie il periodo, le sezioni del file e le singole giornate,
 * poi si scarica il PDF o l'Excel con gli stessi dati. Si apre dal popup sul nome e dallo Staff Work Report.
 * Le giornate di eventi annullati non sono in elenco. Quelle senza orario partono deselezionate.
 */
const opzioni = { ...OPZIONI_PREDEFINITE };      // le scelte restano per la sessione

const conOre = (r) => r.durata_min !== null && r.durata_min !== undefined && r.durata_min > 0;

export async function apriOre(persona, periodoIniziale) {
  const oggi = today();
  const f = { tipo: 'mese', mese: oggi.slice(0, 7), anno: oggi.slice(0, 4), da: '', a: '' };
  if (periodoIniziale && periodoIniziale.anno && periodoIniziale.mese) { f.mese = periodoIniziale.anno + '-' + periodoIniziale.mese; f.anno = periodoIniziale.anno; }
  let email = persona.email || '';
  let nome = persona.nome || '';
  let righe = [];
  let scelte = new Set();
  let periodo = {};
  let seq = 0;

  const corpo = h('div', { class: 'ore-corpo' }, loading('Caricamento…'));
  const dlg = sheet(h('div', { class: 'ore' },
    h('div', { class: 'ore-testa' },
      h('h2', {}, 'Scarica ore · ', h('span', { 'data-k': 'ore-nome' }, nome)),
      h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Chiudi', onclick: () => dlg.close() }, icon('x'))),
    corpo));

  try {
    if (!email) {
      const utenti = await api('utenti.list', {});
      const u = utenti.find(x => x.id === persona.id);
      if (u) { email = u.email; nome = u.nome || nome; }
    }
    if (!email) throw new Error('Persona non trovata');
  } catch (e) { corpo.replaceChildren(h('div', { class: 'banner' }, e.message || 'Persona non trovata')); return; }
  dlg.querySelector('[data-k="ore-nome"]').textContent = nome;

  async function leggi() {
    const mio = ++seq;
    const lista = corpo.querySelector('.ore-lista');
    if (lista) lista.replaceChildren(loading('Caricamento giornate…'));
    const p = { email, annullati: false };
    if (f.tipo === 'mese') { p.anno = f.mese.slice(0, 4); p.mese = f.mese.slice(5, 7); }
    else if (f.tipo === 'anno') { p.anno = f.anno; p.mese = ''; }
    else { p.anno = ''; p.mese = ''; if (f.da) p.da = f.da; if (f.a) p.a = f.a; }
    try {
      const r = await api('report.righe', p);
      if (mio !== seq) return;
      righe = r.righe.filter(x => !x.annullato);
      periodo = r.periodo;
      scelte = new Set(righe.filter(conOre).map(x => x.id));
      disegnaLista();
    } catch (e) {
      if (mio === seq && lista) lista.replaceChildren(h('div', { class: 'banner' }, e.message || 'Giornate non disponibili'));
    }
  }

  const dati = () => ({
    persona: nome, periodoTesto: testoPeriodo(periodo), generato: dataIt(today()) + ' da CTRL',
    ...preparaOre(righe, scelte)
  });

  function aggiornaTotale() {
    const t = preparaOre(righe, scelte).totali;
    const el = corpo.querySelector('.ore-tot');
    if (!el) return;
    el.querySelector('[data-k="ore-sel"]').textContent = ore1(t.ore);
    el.querySelector('[data-k="gg-sel"]').textContent = String(t.giornate);
    el.querySelector('[data-k="senza"]').textContent = t.senzaOrario ? ` · ${t.senzaOrario} senza orario` : '';
  }

  function rigaGiornata(r) {
    const hh = conOre(r);
    const orario = r.ora_inizio && r.ora_fine ? `${r.ora_inizio} – ${r.ora_fine}${r.dopo_mezzanotte ? ' (+1)' : ''}` : '';
    const cb = h('input', { type: 'checkbox', checked: scelte.has(r.id), 'aria-label': `${r.evento}, ${dataIt(r.data)}`, onchange: (e) => { if (e.target.checked) scelte.add(r.id); else scelte.delete(r.id); aggiornaTotale(); } });
    return h('label', { class: 'ore-riga', 'data-id': r.id },
      cb,
      h('span', { class: 'ore-data mono' }, giornoDi(r.data).slice(0, 3) + ' ' + dataIt(r.data).slice(0, 5)),
      h('span', { class: 'ore-ev' }, r.evento),
      h('span', { class: 'ore-or mono' }, orario || h('i', {}, 'orario non impostato')),
      h('span', { class: 'ore-n mono' }, hh ? ore1(r.durata_min / 60) : '-'));
  }

  function disegnaLista() {
    const lista = corpo.querySelector('.ore-lista');
    lista.replaceChildren(...(righe.length ? righe.map(rigaGiornata) : [h('div', { class: 'empty' }, h('p', {}, 'Nessuna giornata nel periodo scelto.'))]));
    aggiornaTotale();
  }

  function controlliPeriodo() {
    const anni = [...new Set([oggi.slice(0, 4), f.anno, String(Number(oggi.slice(0, 4)) - 1)])].sort();
    const campi = [];
    if (f.tipo === 'mese') campi.push(h('input', { class: 'input', type: 'month', value: f.mese, 'aria-label': 'Mese', onchange: (e) => { if (e.target.value) { f.mese = e.target.value; leggi(); } } }));
    if (f.tipo === 'anno') campi.push(h('select', { class: 'input', 'aria-label': 'Anno', onchange: (e) => { f.anno = e.target.value; leggi(); } }, anni.map(a => h('option', { value: a, selected: a === f.anno }, a))));
    if (f.tipo === 'date') campi.push(
      h('input', { class: 'input', type: 'date', value: f.da, 'aria-label': 'Dal', onchange: (e) => { f.da = e.target.value; leggi(); } }),
      h('input', { class: 'input', type: 'date', value: f.a, 'aria-label': 'Al', onchange: (e) => { f.a = e.target.value; leggi(); } }));
    const tipo = h('select', { class: 'input', 'aria-label': 'Periodo', onchange: (e) => { f.tipo = e.target.value; ridisegnaPeriodo(); leggi(); } },
      [['mese', 'Mese'], ['anno', 'Anno intero'], ['date', 'Date libere']].map(([v, t]) => h('option', { value: v, selected: v === f.tipo }, t)));
    return [tipo, ...campi];
  }
  function ridisegnaPeriodo() { corpo.querySelector('.ore-periodo').replaceChildren(...controlliPeriodo()); }

  function casella(chiave, testo) {
    const cb = h('input', { type: 'checkbox', checked: opzioni[chiave], 'data-opz': chiave, onchange: (e) => { opzioni[chiave] = e.target.checked; sincronizza(); } });
    return h('label', { class: 'ore-opz' }, cb, testo);
  }
  function sincronizza() {
    for (const k of ['luogo', 'note']) {
      const cb = corpo.querySelector(`[data-opz="${k}"]`);
      cb.disabled = !opzioni.dettaglio;
    }
  }

  async function scarica(tipo, btn) {
    if (!righe.length || !scelte.size) { toast('Seleziona almeno una giornata', 'err'); return; }
    if (!opzioni.riepilogo && !opzioni.settimane && !opzioni.dettaglio) { toast('Scegli almeno una sezione da includere', 'err'); return; }
    const d = dati();
    const nomeFile = nomeFileOre(nome, periodo, tipo === 'pdf' ? 'pdf' : 'xlsx');
    btn.disabled = true;
    try {
      if (tipo === 'pdf') {
        const { creaPdfOre } = await import('./pdf.js');
        await creaPdfOre(d, nomeFile, opzioni);
      } else {
        const bytes = costruisciOreXlsx(d, opzioni);
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        const a = h('a', { href: url, download: nomeFile });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
      toast('File scaricato: ' + nomeFile);
    } catch (e) { toast(e.message || 'Download non riuscito', 'err'); }
    btn.disabled = false;
  }

  corpo.replaceChildren(
    h('div', { class: 'ore-periodo' }, ...controlliPeriodo()),
    h('div', { class: 'label' }, 'Cosa includere nel file'),
    h('div', { class: 'ore-opzioni' },
      casella('riepilogo', 'Numeri in alto'), casella('settimane', 'Ore per settimana'), casella('dettaglio', 'Dettaglio giornate'),
      casella('luogo', 'Colonna luogo'), casella('note', 'Colonna note')),
    h('div', { class: 'ore-lista-testa' },
      h('span', { class: 'label' }, 'Giornate da inserire'),
      h('span', { class: 'ore-tutte' },
        h('button', { class: 'link', type: 'button', 'data-k': 'tutte', onclick: () => { scelte = new Set(righe.map(r => r.id)); disegnaLista(); } }, 'Tutte'), ' · ',
        h('button', { class: 'link', type: 'button', 'data-k': 'nessuna', onclick: () => { scelte = new Set(); disegnaLista(); } }, 'Nessuna'))),
    h('div', { class: 'ore-lista' }, loading('Caricamento giornate…')),
    h('div', { class: 'ore-piede' },
      h('div', { class: 'ore-tot' }, h('b', { 'data-k': 'ore-sel' }, '0,0'), ' ore · ', h('b', { 'data-k': 'gg-sel' }, '0'), ' giornate selezionate', h('span', { class: 'help', 'data-k': 'senza' })),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', 'data-k': 'pdf', onclick: (e) => scarica('pdf', e.currentTarget) }, icon('download'), 'Scarica PDF'),
        h('button', { class: 'btn', type: 'button', 'data-k': 'xlsx', onclick: (e) => scarica('xlsx', e.currentTarget) }, icon('download'), 'Scarica Excel'))));
  sincronizza();
  leggi();
}
