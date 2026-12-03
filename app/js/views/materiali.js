import { h, icon } from '../ui.js';
import { creaGriglia } from '../grid.js';
import { nuovoId } from '../ids.js';
import { costruisciMateriali } from '../documento-dati.js';
import { apriFoglio } from './foglio.js';


export function renderMateriali(main, produzioneId) { return apriFoglio(main, produzioneId, 'materiali', { crea }); }

const nuovaVoce = () => ({ id: nuovoId('m'), voce: '', qta: '', note: '' });
const voceVuota = (x) => !x.voce && !x.qta && !x.note && !x.fornitore;
/** Il Noleggio ha un id fisso: due persone che lo creano insieme non ne fanno due. */
const ID_NOLEGGIO = 's-noleggio';
const copiaVoce = (x) => ({ ...x, id: nuovoId('m'), preso: '' });   // una copia non è ancora stata ritirata
const contaVoce = (x) => !!(x.voce || '').trim();

/** Modalità scelta per questa scheda su questo dispositivo: chi torna sul posto ritrova la checklist. */
const chiaveModo = (id) => 'ctrl-ritiro-' + id;
function leggiModo(id) { try { return localStorage.getItem(chiaveModo(id)) === '1'; } catch { return false; } }
function scriviModo(id, on) { try { if (on) localStorage.setItem(chiaveModo(id), '1'); else localStorage.removeItem(chiaveModo(id)); } catch { /* resta per questa apertura */ } }

export function crea(r, modifica) {
  const prod = r.produzione, eventi = r.eventi;
  const dati = r.dati || { sezioni: [] };
  const libreria = r.suggerimenti || [];     // materiali già usati in altre produzioni: un aiuto, non un obbligo
  let lingua = 'en';
  let notifica = () => {};
  let spunta = () => {};                     // salva senza segnare il PDF da aggiornare: le spunte non sono nel PDF
  let griglie = [];                          // { sezione, griglia }
  let contenitore = null;
  let ritiro = leggiModo(prod.id);           // Modifica (foglio) o Ritiro (checklist sul posto)
  let soloDaPrendere = false;
  let rete = 'ok';                           // stato del salvataggio: le spunte non ancora salvate si segnano
  const inAttesa = new Set();                // id delle righe spuntate/tolte e non ancora salvate
  let selModo = null;

  const modello = !!r.modello;
  const fornitoriNoti = r.fornitori || [];   // da chi si è già noleggiato in altre liste: un aiuto, non un obbligo
  const sezioneVuota = () => ({ id: nuovoId('s'), nome: '', righe: [] });
  const sezioneNoleggio = () => ({ id: ID_NOLEGGIO, nome: 'Noleggio', noleggio: true, righe: [] });
  /**
   * Le sezioni sono le location, più UNA sola sezione fissa "Noleggio", sempre in fondo (non nei modelli).
   * Se per errore ce ne fosse più d'una (due modifiche insieme) le righe si riuniscono nella prima.
   */
  function sistema() {
    const nol = dati.sezioni.filter(x => x.noleggio);
    const luoghi = dati.sezioni.filter(x => !x.noleggio);
    let n = modello ? null : nol[0];
    if (n) nol.slice(1).forEach(x => n.righe.push(...x.righe));
    else if (modifica && !modello) n = sezioneNoleggio();
    if (n) { n.nome = 'Noleggio'; n.noleggio = true; }
    if (!luoghi.length) luoghi.push(sezioneVuota());
    dati.sezioni.splice(0, dati.sezioni.length, ...luoghi, ...(n ? [n] : []));
  }
  sistema();

  const unici = (valori) => { const v = new Set(); return valori.filter(x => { const k = x.toLowerCase(); if (!x || v.has(k)) return false; v.add(k); return true; }); };
  const tutte = () => dati.sezioni.flatMap(s => s.righe);

  function griglia(s) {
    const g = creaGriglia({
      etichetta: s.noleggio ? 'Noleggio' : (s.nome || 'Location'), righe: s.righe, nuovaRiga: s.noleggio ? () => ({ ...nuovaVoce(), fornitore: '' }) : nuovaVoce, autoCresci: true, minimoRighe: s.noleggio ? 3 : 5, solaLettura: !modifica,
      vuota: voceVuota, maxRighe: 500,
      riassunto: (x) => ({ testa: x.qta ? x.qta + '×' : '', titolo: x.voce || '—', sotto: [x.fornitore ? 'Da: ' + x.fornitore : '', x.note || ''].filter(Boolean).join(' · ') }),
      colonne: [
        { chiave: 'voce', titolo: 'Item', classe: 'c-voce', opzioni: (riga) => {
          const qui = unici(tutte().filter(x => x !== riga).map(x => x.voce)).map(v => ({ valore: v }));
          const nomi = new Set(qui.map(x => x.valore.toLowerCase()));
          return qui.concat(libreria.filter(l => !nomi.has(l.voce.toLowerCase())).map(l => ({ valore: l.voce, dettaglio: l.note || '', extra: l })));
        } },
        { chiave: 'qta', titolo: 'Quantity', classe: 'c-qta', modo: 'decimal' },
        ...(s.noleggio ? [{ chiave: 'fornitore', titolo: 'Da chi', classe: 'c-forn', opzioni: (riga) => {
          const qui = s.righe.filter(x => x !== riga).map(x => (x.fornitore || '').trim());
          return unici(qui.concat(fornitoriNoti)).map(v => ({ valore: v }));
        } }] : []),
        { chiave: 'note', titolo: 'Notes', classe: 'c-note' }
      ],
      onScelta: (riga, chiave, o) => {
        if (chiave !== 'voce') return;
        const ex = o.extra || tutte().find(x => x !== riga && x.voce.toLowerCase() === o.valore.toLowerCase());
        if (ex) { if (!riga.note) riga.note = ex.note || ''; }
        if (!riga.qta) riga.qta = '1';
      },
      onModifica: () => { aggiornaConta(); notifica(); }
    });
    return g;
  }

  function bandaSezione(s, g) {
    const nome = h('input', { class: 'sez-nome', type: 'text', value: s.nome, placeholder: 'Location name (e.g. MAIN STAGE)', 'aria-label': 'Location name', readonly: !modifica, autocomplete: 'off' });
    nome.addEventListener('input', () => { s.nome = nome.value; notifica(); });
    let armato = false;
    const elimina = h('button', { class: 'btn ghost sez-x', 'aria-label': 'Delete location ' + (s.nome || ''), onclick: (e) => {
      if (!armato) {
        armato = true; e.currentTarget.textContent = 'Confirm delete'; e.currentTarget.setAttribute('aria-label', 'Confirm delete location');
        setTimeout(() => { armato = false; elimina.replaceChildren(icon('x')); elimina.setAttribute('aria-label', 'Delete location ' + (s.nome || '')); }, 3500); return;
      }
      dati.sezioni.splice(dati.sezioni.indexOf(s), 1);
      sistema();
      disegna(); notifica();
    } }, icon('x'));
    const duplica = h('button', { class: 'btn ghost', title: 'Duplicate this location with all its rows', onclick: () => {
      const copia = { id: nuovoId('s'), nome: s.nome ? s.nome + ' (copy)' : '', righe: s.righe.filter(x => !voceVuota(x)).map(copiaVoce) };
      dati.sezioni.splice(dati.sezioni.indexOf(s) + 1, 0, copia);
      disegna(); notifica();
      const i = contenitore.querySelector(`[data-sez="${copia.id}"] .sez-nome`);
      if (i) { i.focus(); i.select(); }
    } }, icon('copy'), 'Duplicate');
    return h('div', { class: 'sez-banda' }, nome, modifica ? [duplica, elimina] : null);
  }

  /** Numero di voci nell'intestazione del Noleggio: segue quello che si scrive. */
  function aggiornaConta() {
    const n = dati.sezioni.filter(x => x.noleggio).reduce((t, x) => t + x.righe.filter(contaVoce).length, 0);
    const el = contenitore && contenitore.querySelector('.sez-conta');
    if (el) el.textContent = String(n);
  }

  /** Intestazione del Noleggio: nome fisso, nessun duplica/elimina/rinomina. */
  function bandaNoleggio(s) {
    return h('div', { class: 'sez-banda sez-banda-nol' },
      icon('warn', 'rischio on'),
      h('span', { class: 'sez-nome fisso' }, 'Noleggio'),
      h('span', { class: 'help sez-fisso' }, 'materiale da noleggiare · fisso, sempre in fondo'),
      h('span', { class: 'mono sez-conta' }, String(s.righe.filter(contaVoce).length)));
  }

  /* ── Ritiro: la lista come checklist da usare sul posto ─────────────────────────────────────────── */
  function disegnaRitiro() {
    griglie.forEach(x => x.griglia.distruggi()); griglie = [];
    const voci = tutte().filter(contaVoce);
    const prese = voci.filter(x => x.preso).length;
    const barra = h('div', { class: 'rit-prog' },
      h('div', { class: 'rit-conta' }, h('span', { class: 'help' }, 'Presi'), h('span', { 'aria-label': `${prese} presi su ${voci.length}` }, h('b', { class: 'mono' }, String(prese)), h('span', { class: 'mono help' }, ' / ' + voci.length))),
      h('div', { class: 'rit-track', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(voci.length), 'aria-valuenow': String(prese) },
        h('i', { style: { width: (voci.length ? Math.round(prese / voci.length * 100) : 0) + '%' } })));
    const filtro = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtro' },
      h('button', { class: 'chip-t', type: 'button', 'aria-pressed': String(!soloDaPrendere), onclick: () => { soloDaPrendere = false; disegna(); } }, 'Tutto'),
      h('button', { class: 'chip-t', type: 'button', 'aria-pressed': String(soloDaPrendere), onclick: () => { soloDaPrendere = true; disegna(); } }, 'Da prendere · ' + (voci.length - prese)));
    let armato = false;
    const azzera = modifica && prese ? h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => {
      if (!armato) {
        armato = true; e.currentTarget.textContent = 'Conferma: azzera ' + prese;
        setTimeout(() => { if (azzera.isConnected) { armato = false; azzera.textContent = 'Azzera spunte'; } }, 3500); return;
      }
      tutte().forEach(x => { if (x.preso) { x.preso = ''; inAttesa.add(x.id); } });
      spunta(); disegna();
    } }, 'Azzera spunte') : null;
    const sezioni = dati.sezioni.map(s => {
      const qui = s.righe.filter(contaVoce);
      if (!qui.length) return null;
      const mostrate = soloDaPrendere ? qui.filter(x => !x.preso) : qui;
      return h('section', { class: 'card rit-sez' },
        h('div', { class: 'rit-loc' }, h('span', {}, s.nome || 'Location'), h('span', { class: 'mono' }, qui.filter(x => x.preso).length + ' / ' + qui.length)),
        mostrate.length ? mostrate.map(x => voceRitiro(x)) : h('p', { class: 'help rit-vuoto' }, 'Tutto preso qui.'));
    }).filter(Boolean);
    const avviso = inAttesa.size && (rete === 'attesa' || rete === 'errore')
      ? h('div', { class: 'alert-lv lv-arancio rit-avviso', role: 'status' }, icon('warn'), (inAttesa.size === 1 ? '1 spunta non salvata' : inAttesa.size + ' spunte non salvate') + (rete === 'attesa' ? ': senza connessione, riprovo da solo.' : ': il salvataggio non è riuscito.'))
      : null;
    contenitore.replaceChildren(...[
      h('div', { class: 'rit-testa' }, barra, h('div', { class: 'row rit-filtri' }, filtro, azzera)),
      avviso,
      ...(sezioni.length ? sezioni : [h('div', { class: 'card' }, h('div', { class: 'in help' }, 'La lista è vuota: scrivi le voci in Modifica.'))])
    ].filter(Boolean));
  }

  function voceRitiro(x) {
    const nonSalvata = inAttesa.has(x.id) && (rete === 'attesa' || rete === 'errore');
    return h('button', {
      class: 'rit-voce' + (x.preso ? ' ok' : '') + (nonSalvata ? ' pend' : ''), type: 'button', role: 'checkbox', 'aria-checked': String(!!x.preso),
      'data-id': x.id, disabled: !modifica,
      onclick: () => { x.preso = x.preso ? '' : '1'; inAttesa.add(x.id); spunta(); disegna(); }
    },
    h('span', { class: 'rit-cb', 'aria-hidden': 'true' }),
    h('span', { class: 'rit-q mono' }, x.qta ? x.qta + '×' : ''),
    h('span', { class: 'rit-v' }, x.voce, x.fornitore ? h('small', {}, 'Da: ' + x.fornitore) : null, x.note ? h('small', {}, x.note) : null, nonSalvata ? h('small', { class: 'rit-pend' }, 'non salvato') : null));
  }

  function cambiaModo(on) {
    if (ritiro === on) return;
    ritiro = on; scriviModo(prod.id, on);
    if (selModo) selModo.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.modo === 'ritiro') === on)));
    disegna();
  }

  function disegna() {
    contenitore.classList.toggle('ritiro', ritiro);
    if (ritiro) return disegnaRitiro();
    griglie.forEach(x => x.griglia.distruggi());
    griglie = dati.sezioni.map(s => ({ sezione: s, griglia: griglia(s) }));
    const nuova = h('input', { class: 'sez-nome nuova', type: 'text', placeholder: '+ New location: write its name and press Enter', 'aria-label': 'New location name', autocomplete: 'off' });
    const crea = () => {
      const nome = nuova.value.trim();
      if (!nome) return;
      nuova.value = '';                       // il cambio di fuoco manda un "change": senza questo creerebbe la location due volte
      const s = { ...sezioneVuota(), nome };
      dati.sezioni.push(s);
      sistema();                              // la nuova location va prima del Noleggio
      disegna(); notifica();
      const g = griglie.find(x => x.sezione === s);
      if (g) g.griglia.focus(0, 0);
    };
    nuova.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); crea(); } });
    nuova.addEventListener('change', crea);
    const schede = griglie.map(({ sezione, griglia: g }) =>
      h('section', { class: 'card sez' + (sezione.noleggio ? ' sez-noleggio' : ''), 'data-sez': sezione.id }, sezione.noleggio ? bandaNoleggio(sezione) : bandaSezione(sezione, g), h('div', { class: 'in sfoglio' }, g.el)));
    const nuovaScheda = modifica ? h('section', { class: 'card sez nuova-sez' }, h('div', { class: 'sez-banda' }, nuova)) : null;
    // le location, poi "nuova location", poi il Noleggio sempre per ultimo
    const iNol = dati.sezioni.findIndex(x => x.noleggio);
    contenitore.replaceChildren(...(iNol < 0 ? [...schede, nuovaScheda] : [...schede.slice(0, iNol), nuovaScheda, ...schede.slice(iNol)]).filter(Boolean));
  }

  const pulito = () => {
    const luoghi = dati.sezioni.filter(s => !s.noleggio).map(s => ({ ...s, righe: s.righe.filter(x => !voceVuota(x)) })).filter(s => s.nome.trim() || s.righe.length);
    // il Noleggio c'è nel documento solo se ha righe: aprire la lista non crea nulla
    const nol = dati.sezioni.filter(s => s.noleggio).map(s => ({ ...s, nome: 'Noleggio', righe: s.righe.filter(x => !voceVuota(x)) })).filter(s => s.righe.length);
    return { sezioni: [...luoghi, ...nol] };
  };

  return {
    dati: pulito,
    corpo: () => { contenitore = h('div', { class: 'foglio materiali' }); disegna(); return contenitore; },
    aggancia: (f) => { notifica = f; },
    agganciaSpunta: (f) => { spunta = f; },
    /**
     * Aggiunge un modello (o la lista di un altro evento): stessa location per nome, voci già presenti saltate.
     * Con `prova` non cambia nulla e dice solo cosa farebbe. Su un foglio vuoto il modello lo riempie.
     */
    applicaModello: (m, prova = false) => {
      const vuoto = !tutte().some(contaVoce);
      const meta = prova ? JSON.parse(JSON.stringify(dati)) : dati;
      if (vuoto) meta.sezioni.splice(0, meta.sezioni.length, ...meta.sezioni.filter(x => x.noleggio));
      let aggiunte = 0, saltate = 0;
      (m.sezioni || []).forEach(ms => {
        const nome = (ms.nome || '').trim();
        let s = meta.sezioni.find(x => !x.noleggio && (x.nome || '').trim().toLowerCase() === nome.toLowerCase());
        if (!s) { s = { ...sezioneVuota(), nome }; meta.sezioni.push(s); }
        s.righe = s.righe.filter(x => !voceVuota(x));
        const voci = new Set(s.righe.filter(contaVoce).map(x => x.voce.trim().toLowerCase()));
        (ms.righe || []).forEach(x => {
          const k = (x.voce || '').trim().toLowerCase();
          if (!k) return;
          if (voci.has(k)) { saltate++; return; }
          voci.add(k); aggiunte++;
          s.righe.push({ id: nuovoId('m'), voce: x.voce, qta: x.qta || '', unita: x.unita || '', note: x.note || '', preso: '' });
        });
      });
      if (!prova) { sistema(); if (contenitore) disegna(); notifica(); }
      return { aggiunte, saltate, vuoto };
    },
    suStato: (st) => {
      const prima = rete;
      rete = st.tipo;
      if (st.tipo === 'ok') inAttesa.clear();
      if (ritiro && contenitore && (prima !== rete) && (inAttesa.size || st.tipo === 'ok')) disegna();
    },
    strumenti: () => {
      selModo = h('div', { class: 'seg', role: 'group', 'aria-label': 'Modalità della lista' },
        h('button', { type: 'button', 'data-modo': 'modifica', 'aria-pressed': String(!ritiro), onclick: () => cambiaModo(false) }, 'Modifica'),
        h('button', { type: 'button', 'data-modo': 'ritiro', 'aria-pressed': String(ritiro), onclick: () => cambiaModo(true) }, 'Ritiro'));
      return [selModo];
    },
    /** Quante voci da noleggiare ci sono ora (stesso conto del server): accende l'icona di pericolo in elenco. */
    noleggioN: () => pulito().sezioni.filter(x => x.noleggio).reduce((n, x) => n + x.righe.filter(contaVoce).length, 0),
    lingua: () => lingua,
    impostaLingua: (lg) => { lingua = lg; },
    costruisci: (lg) => costruisciMateriali(prod, eventi, pulito(), { lingua: lg }),
    ricarica: (unito) => {
      dati.sezioni.splice(0, dati.sezioni.length, ...unito.sezioni);
      sistema();
      if (contenitore) disegna();
    },
    distruggi: () => griglie.forEach(x => x.griglia.distruggi())
  };
}
