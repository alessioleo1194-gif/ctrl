import { api, session, setAuthLostHandler, ApiError } from './api.js';
import { environment, apiUrl, notificheVisibili } from './config.js';
import { h, icon, toast, loading } from './ui.js';
import { renderLogin } from './views/login.js';
import { renderList, segnaSelezionato } from './views/events.js';
import { renderEvent } from './views/event.js';
import { openEventForm } from './views/eventForm.js';

export const store = {
  user: null,
  settings: null,
  events: null,
  filter: 'prossimi',
  mine: false,
  q: ''
};

const root = document.getElementById('app');

try {
  const th = localStorage.getItem('ctrl.theme');
  if (th === 'light' || th === 'dark') document.documentElement.setAttribute('data-theme', th);
} catch { /* storage non disponibile */ }

setAuthLostHandler(() => {
  store.user = null;
  toast('Sessione scaduta: accedi di nuovo', 'err');
  start();
});

export function navigate(hash) {
  if (location.hash === hash) route(); else location.hash = hash;
}

let elencoAl = 0;          // quando l'elenco è stato letto dal server
let revalidando = false;
let mutazioni = 0;         // quante volte l'elenco locale è stato modificato da un salvataggio
const ELENCO_FRESCO_MS = 45000;

export async function loadEvents(force = false) {
  if (store.events && !force) return store.events;
  store.events = await api('eventi.list', {});
  elencoAl = Date.now();
  return store.events;
}

/**
 * L'elenco già in memoria si mostra subito; se è più vecchio di qualche decina di secondi lo si rilegge
 * in background e la lista si aggiorna solo se qualcosa è cambiato (modifiche di altri, sincronizzazione Calendar).
 */
function revalidaElenco() {
  if (revalidando || !store.events || Date.now() - elencoAl < ELENCO_FRESCO_MS) return;
  revalidando = true;
  const mut = mutazioni;
  api('eventi.list', {}).then(nuovi => {
    elencoAl = Date.now();
    // se nel frattempo si è salvato qualcosa, la risposta potrebbe essere più vecchia dei dati locali: si scarta
    if (mut !== mutazioni || !store.events) return;
    const senzaExtra = (e) => { const { allegati, produzione, storico, ...r } = e; return r; };   // documenti e file arrivano solo da eventi.get
    if (JSON.stringify(nuovi) === JSON.stringify(store.events.map(senzaExtra))) return;
    const vecchi = new Map(store.events.map(e => [e.id, e]));
    // di un evento invariato si tengono i dati completi già caricati
    store.events = nuovi.map(e => { const v = vecchi.get(e.id); return v && v.versione === e.versione ? { ...e, allegati: v.allegati, produzione: v.produzione, storico: v.storico } : e; });
    refreshList();
  }).catch(() => { /* resta l'elenco che c'è */ }).finally(() => { revalidando = false; });
}

/**
 * Rilegge l'elenco dal server e ridisegna: serve quando un evento esce dall'elenco (eliminato, archiviato),
 * perché cambiano anche gli avvisi che dipendono dagli altri eventi (sovrapposizioni).
 */
export async function rileggiElenco() {
  const mut = ++mutazioni;
  try {
    const nuovi = await api('eventi.list', {});
    elencoAl = Date.now();
    if (mut !== mutazioni || !store.events) return;
    const vecchi = new Map(store.events.map(e => [e.id, e]));
    store.events = nuovi.map(e => { const v = vecchi.get(e.id); return v && v.versione === e.versione ? { ...e, allegati: v.allegati, produzione: v.produzione, storico: v.storico } : e; });
    refreshList();
  } catch { /* resta l'elenco locale, già senza l'evento */ }
}

/** Un evento è stato eliminato: sparisce subito dall'elenco e poi si rilegge il server. */
export function rimuoviEvento(id) {
  if (!store.events) return;
  mutazioni++;
  const i = store.events.findIndex(e => e.id === id);
  if (i >= 0) store.events.splice(i, 1);
  ridisegnaElenco();
  rileggiElenco();
}

/** Aggiorna in elenco quante voci da noleggiare ha l'evento (icona di pericolo) senza rileggere nulla. */
export function noleggioAggiornato(ids, n) {
  (store.events || []).filter(x => ids.includes(x.id)).forEach(x => { x.noleggio_n = n; });
  refreshList();
}

/** Ciò che l'elenco mostra di un evento: documenti, file e storico arrivano solo col dettaglio e non contano. */
const perElenco = (e) => { const { allegati, produzione, storico, ...r } = e; return JSON.stringify(r); };

let ridisegnoInAttesa = false;
/** Più salvataggi nello stesso momento (es. evento + staff) ridisegnano l'elenco una volta sola. */
function ridisegnaElenco() {
  if (ridisegnoInAttesa) return;
  ridisegnoInAttesa = true;
  queueMicrotask(() => { ridisegnoInAttesa = false; refreshList(); });
}

/**
 * Mette nell'elenco locale la versione aggiornata di un evento e, se ciò che l'anteprima mostra è cambiato,
 * ridisegna l'elenco: sul computer è accanto al dettaglio, sul telefono è pronto al ritorno.
 */
export function upsertEvent(ev) {
  if (!store.events) return;
  mutazioni++;
  const i = store.events.findIndex(e => e.id === ev.id);
  if (ev.stato === 'archiviato') { if (i >= 0) { store.events.splice(i, 1); ridisegnaElenco(); rileggiElenco(); } return; }
  const cambiato = i < 0 || perElenco(store.events[i]) !== perElenco(ev);
  if (i >= 0) store.events[i] = ev; else store.events.push(ev);
  store.events.sort((a, b) => (a.data + (a.ora_inizio || '99:99') + a.titolo).localeCompare(b.data + (b.ora_inizio || '99:99') + b.titolo));
  if (cambiato) ridisegnaElenco();
}

/** La finestra Notifiche si carica solo quando serve. */
async function apriNotificheLazy() {
  try { (await import('./notifiche.js')).apriNotifiche(); }
  catch { toast('Notifiche non disponibili. Riprova.', 'err'); }
}

function topbar() {
  const env = environment();
  const isAdmin = store.user?.permessi?.admin;
  return h('header', { class: 'topbar' },
    h('a', { class: 'brand', href: '#/', 'aria-label': 'CTRL, torna agli eventi' }, h('span', { class: 'keycap' }, 'CTRL')),
    env === 'test' ? h('span', { class: 'env-badge', title: 'Ambiente di prova: i dati non sono quelli reali' }, 'TEST') : null,
    h('div', { class: 'grow' }),
    notificheVisibili() ? h('button', { class: 'iconbtn', title: 'Notifiche', 'aria-label': 'Notifiche', onclick: apriNotificheLazy }, icon('bell')) : null,
    store.user?.permessi?.report ? h('a', { class: 'iconbtn', href: '#/report', title: 'Staff Work Report', 'aria-label': 'Staff Work Report' }, icon('report')) : null,
    isAdmin ? h('a', { class: 'iconbtn', href: '#/impostazioni', title: 'Impostazioni', 'aria-label': 'Impostazioni' }, icon('gear')) : null,
    h('button', { class: 'iconbtn', title: 'Esci', 'aria-label': 'Esci', onclick: logout }, icon('logout'))
  );
}

/* ── Nuova versione di CTRL ──────────────────────────────────────────────────────────────────────────────
 * Il service worker scarica la versione nuova in background; la pagina aperta però ha ancora il codice vecchio.
 * Quando il nuovo service worker prende il controllo compare una barra in basso (fuori dalla testata, così non sposta
 * elenco e fogli che si agganciano sotto di essa): "Aggiorna" ricarica, ma solo se non ci sono modifiche aperte
 * (note in scrittura, finestra di modifica, foglio non ancora salvato). */
let versioneNuova = false;
let rimandata = false;   // "Più tardi": non ricompare fino alla prossima apertura
const sospesi = new Set();

/** Una schermata con salvataggi propri (es. i fogli) dice qui se ha qualcosa non ancora salvato. Restituisce la funzione per togliersi. */
export function inSospeso(fn) { sospesi.add(fn); return () => sospesi.delete(fn); }

function modificheAperte() {
  if (document.querySelector('dialog[open]:not(.lettore)')) return true;   // leggere un file non è una modifica
  const campi = [...root.querySelectorAll('main textarea, main input')].filter(el => el.type !== 'search' && el.type !== 'file' && !el.closest('.pane-list'));
  if (campi.some(el => (el.type === 'checkbox' || el.type === 'radio') ? el.checked !== el.defaultChecked : el.value !== el.defaultValue)) return true;
  return [...sospesi].some(f => { try { return !!f(); } catch { return false; } });
}

function barraVersione() {
  const msg = h('span', { class: 'grow' }, h('b', {}, 'Nuova versione di CTRL disponibile.'), ' Aggiorna per vedere le ultime modifiche.');
  const bar = h('div', { class: 'upd', role: 'status', 'aria-live': 'polite' },
    icon('sync'), msg,
    h('button', { class: 'btn sm primary', type: 'button', onclick: () => {
      if (modificheAperte()) {
        msg.replaceChildren(h('b', {}, 'Hai modifiche non salvate.'), ' Salvale (o annullale), poi premi di nuovo Aggiorna.');
        return;
      }
      location.reload();
    } }, 'Aggiorna'),
    h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { rimandata = true; bar.remove(); document.body.classList.remove('con-upd'); } }, 'Più tardi'));
  return bar;
}

export function segnalaVersioneNuova() {
  if (versioneNuova) return;
  versioneNuova = true;
  if (!rimandata && !document.querySelector('.upd')) { document.body.append(barraVersione()); document.body.classList.add('con-upd'); }
}

async function logout() {
  try { await api('auth.logout', {}); } catch { /* si esce comunque */ }
  session.token = '';
  store.user = null; store.events = null; store.settings = null; store.mine = false; shell = null;
  start();
}

function fatal(err) {
  root.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'box' },
    h('span', { class: 'keycap lg' }, 'CTRL'),
    h('div', { class: 'banner' }, err.message),
    h('button', { class: 'btn', onclick: () => start() }, 'Riprova'))));
}

/**
 * Il PDF di un documento è stato archiviato negli eventi `ids` (sezione `chiave`: piano o materiale): l'icona si accende in elenco
 * e, se uno di quegli eventi è aperto, la scheda File allegati si ricarica dal server.
 */
export function documentoArchiviato(ids, chiave) {
  (store.events || []).filter(x => ids.includes(x.id)).forEach(x => {
    x.stato_doc = { ...(x.stato_doc || {}), [chiave]: true };
    x.produzione = undefined; x.allegati = undefined;   // al prossimo disegno si rileggono
  });
  refreshList();
  if (shell && shell.selected && ids.includes(shell.selected) && shell.detailPane.isConnected) renderEvent(shell.detailPane, shell.selected);
}

let current = null;
let shell = null;   // struttura della schermata eventi, riusata tra un evento e l'altro

/** Ridisegna la lista eventi (es. indicatori cambiati) senza perdere la posizione di scorrimento. */
export function refreshList() {
  if (!current || !current.listPane.isConnected || !store.events) return;
  const y = window.scrollY;
  if (current.listPane.ridisegna) current.listPane.ridisegna();
  else renderList(current.listPane, current.selected);
  window.scrollTo(0, y);
}

/** Carica una sezione solo quando serve; se non si riesce (rete assente) lo dice invece di restare bloccati. */
async function sezione(carica, main) {
  try { return await carica(); }
  catch {
    main.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'banner' }, 'Non riesco a caricare questa sezione: controlla la connessione.'),
      h('p', {}, h('a', { class: 'btn', href: '#/' }, 'Torna agli eventi'))));
    return null;
  }
}

async function route() {
  if (!store.user) return;
  const hash = location.hash || '#/';
  const bar = topbar();

  if (hash.startsWith('#/report')) {
    if (!store.user.permessi.report) return navigate('#/');
    const main = h('main', {}, loading('Apertura report…'));
    root.replaceChildren(bar, main);
    const m = await sezione(() => import('./views/report.js'), main);
    return m && m.renderReport(main);
  }

  if (hash.startsWith('#/impostazioni')) {
    if (!store.user.permessi.admin) return navigate('#/');
    const main = h('main', {}, loading('Apertura impostazioni…'));
    root.replaceChildren(bar, main);
    const m = await sezione(() => import('./views/settings.js'), main);
    return m && m.renderSettings(main);
  }

  // modelli di liste e piani: elenco (#/modelli/<tipo>) e contenuto di un modello (#/modello/<id>), per chi può modificare i documenti
  const mm = hash.match(/^#\/modelli(?:\/(plan|materiali))?\/?$/) || hash.match(/^#\/modello\/([\w-]+)\/?$/);
  if (mm) {
    if (!store.user.permessi.modificare) return navigate('#/');
    const main = h('main', {}, loading('Apertura modelli…'));
    root.replaceChildren(bar, main);
    const m = await sezione(() => import('./views/modelli.js'), main);
    if (!m) return;
    return hash.startsWith('#/modello/') ? m.renderModello(main, mm[1]) : m.renderModelli(main, mm[1] || 'materiali');
  }

  const pm = hash.match(/^#\/p\/([\w-]+)(?:\/(plan|materiali))?\/?$/);
  if (pm) {
    const main = h('main', {}, loading('Apertura documento…'));
    root.replaceChildren(bar, main);
    // fogli di piano e materiale (griglia, PDF, importazioni) si caricano solo quando servono
    if (pm[2] === 'materiali') { const m = await sezione(() => import('./views/materiali.js'), main); return m && m.renderMateriali(main, pm[1]); }
    const m = await sezione(() => import('./views/plan.js'), main);
    return m && m.renderPlan(main, pm[1]);
  }

  const m = hash.match(/^#\/e\/([\w-]+)/);
  const selected = m ? m[1] : null;

  // Già nella schermata eventi: si cambia solo il dettaglio, senza ricostruire barra, lista e filtri.
  if (shell && shell.main.isConnected && root.contains(shell.main) && store.events) {
    mostraSelezione(selected);
    revalidaElenco();
    return;
  }

  const listPane = h('section', { class: 'pane-list', 'aria-label': 'Eventi' });
  const detailPane = h('section', { class: 'pane-detail', 'aria-label': 'Dettaglio evento' });
  const main = h('main', { class: 'shell' + (selected ? ' has-detail' : '') }, listPane, detailPane);
  const fab = store.user.permessi.creareEventi
    ? h('button', { class: 'fab', onclick: () => openEventForm(null) }, icon('plus'), 'Nuovo evento')
    : null;
  shell = { main, listPane, detailPane, fab, selected: null, listY: 0 };
  root.replaceChildren(bar, main, !selected && fab ? fab : '');

  if (!store.events) {
    listPane.append(loading('Caricamento eventi…'));
    try {
      await loadEvents();
    } catch (e) {
      listPane.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'banner' }, e.message), h('p', {}, h('button', { class: 'btn', onclick: () => { store.events = null; shell = null; route(); } }, 'Riprova'))));
      return;
    }
  }
  current = { listPane, selected };
  renderList(listPane, selected);
  shell.selected = selected;
  if (selected) renderEvent(detailPane, selected);
  else vuoto(detailPane);
  revalidaElenco();
}

function vuoto(detailPane) {
  detailPane.replaceChildren(h('div', { class: 'empty desk-only', style: { paddingTop: '120px' } }, h('span', { class: 'label' }, 'Nessun evento selezionato'), h('p', {}, 'Scegli un evento dalla lista.')));
}

/** Cambia l'evento aperto senza ricostruire la schermata: la lista resta dov'è, con la sua posizione di scorrimento. */
function mostraSelezione(selected) {
  const { main, listPane, detailPane, fab } = shell;
  const prima = shell.selected;
  if (prima === selected) return;
  if (!prima && selected) shell.listY = window.scrollY;
  shell.selected = selected;
  current = { listPane, selected };
  main.classList.toggle('has-detail', !!selected);
  segnaSelezionato(listPane, selected);
  if (fab) { if (selected) fab.remove(); else root.append(fab); }
  if (selected) {
    renderEvent(detailPane, selected);
    window.scrollTo(0, 0);
  } else {
    vuoto(detailPane);
    window.scrollTo(0, shell.listY || 0);
  }
}

/**
 * Avvio in una sola chiamata (profilo + impostazioni + elenco eventi). Se il server è ancora una versione
 * precedente e non conosce l'azione, si ripiega sulle chiamate separate.
 */
async function avvia() {
  try {
    const a = await api('app.avvio', {});
    store.user = a.utente; store.settings = a.impostazioni; store.events = a.eventi; elencoAl = Date.now();
  } catch (e) {
    if (e.code !== 'INVALID' || !/sconosciut/i.test(e.message)) throw e;
    store.user = await api('auth.me', {});
    try { store.settings = await api('impostazioni.get', {}); } catch { store.settings = null; }
  }
}

export async function start() {
  shell = null;
  if (!apiUrl()) {
    return fatal(new ApiError('NOT_CONFIGURED', 'CTRL non è ancora collegato al server (API non configurata). Completa l\'installazione descritta in docs/INSTALLAZIONE.md.'));
  }
  if (!session.token) {
    store.user = null;
    return renderLogin(root, async (user) => { store.user = user; await afterLogin(); });
  }
  root.replaceChildren(loading('Avvio di CTRL…'));
  try {
    await avvia();
    route();
  } catch (e) {
    if (e.code === 'AUTH_REQUIRED') return renderLogin(root, async (user) => { store.user = user; await afterLogin(); });
    fatal(e);
  }
}

async function afterLogin() {
  try { await avvia(); } catch { /* si prosegue con quanto già noto: route() carica l'elenco */ }
  route();
}

window.addEventListener('hashchange', route);

/**
 * Service worker: cache dell'interfaccia e avviso di versione nuova. Il browser controlla sw.js a ogni apertura;
 * un'app tenuta aperta (telefono) lo ricontrolla quando torna in primo piano e ogni 30 minuti.
 * `window.__CTRL_SW__` sostituisce il service worker vero nei test (come `__CTRL_API__` per il server).
 */
const sw = window.__CTRL_SW__ || ('serviceWorker' in navigator && location.protocol === 'https:' ? navigator.serviceWorker : null);
if (sw) {
  const giaControllata = !!sw.controller;   // alla prima installazione non c'è nulla di vecchio da aggiornare
  sw.addEventListener('controllerchange', () => { if (giaControllata) segnalaVersioneNuova(); });
  sw.register('/sw.js').then(reg => {
    const controlla = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') controlla(); });
    setInterval(controlla, 30 * 60 * 1000);
  }).catch(() => {});
}

start();
