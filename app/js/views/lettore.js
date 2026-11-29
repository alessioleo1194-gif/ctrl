import { api } from '../api.js';
import { h, icon, loading } from '../ui.js';
import { ePdf, eImmagine, daBase64, salvaFile } from './allegati.js';

/**
 * Lettura degli allegati dentro CTRL, senza scaricarli: PDF (tutte le pagine, con zoom) e foto, a tutto schermo.
 * Il PDF si disegna con pdf.js (app/vendor, versione bloccata) perché su iPhone un PDF in una cornice mostra solo
 * la prima pagina e non si scorre. pdf.js si carica solo alla prima lettura; il service worker lo tiene poi in cache.
 * "Scarica" resta come azione in più. Altri tipi (Word, Excel…) si scaricano soltanto.
 */
const PDFJS = '/vendor/pdfjs-4.10.38.min.js';
const PDFJS_WORKER = '/vendor/pdfjs-4.10.38.worker.min.js';
let pdfjs = null;
function caricaPdfjs() {
  if (!pdfjs) {
    pdfjs = import(PDFJS).then(m => { m.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; return m; });
    pdfjs.catch(() => { pdfjs = null; });   // rete assente: si riprova alla prossima apertura
  }
  return pdfjs;
}

/** Apre l'allegato `a` ({ id, nome, mime }) in lettura. Il file arriva dal server una volta sola e serve anche per "Scarica". */
export function apriLettore(a) {
  let file = null;            // { nome, mime, dati (base64) }
  let doc = null;             // documento pdf.js
  let zoom = 1;
  let giro = 0;               // ogni nuovo disegno annulla quello precedente
  const ZOOM = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

  const corpo = h('div', { class: 'lettore-corpo', tabindex: '0' }, loading('Apertura di ' + a.nome + '…'));
  const info = h('span', { class: 'lettore-info mono' });
  const meno = h('button', { class: 'lbtn', type: 'button', 'aria-label': 'Riduci', disabled: true, onclick: () => cambiaZoom(-1) }, '−');
  const piu = h('button', { class: 'lbtn', type: 'button', 'aria-label': 'Ingrandisci', disabled: true, onclick: () => cambiaZoom(1) }, '+');
  const scarica = h('button', { class: 'lbtn', type: 'button', disabled: true, onclick: () => file && salvaFile(file.nome, file.mime, daBase64(file.dati)) }, icon('download'), 'Scarica');
  const chiudi = h('button', { class: 'lbtn x', type: 'button', 'aria-label': 'Chiudi', onclick: () => dlg.close() }, icon('x'));
  const piede = h('div', { class: 'lettore-piede' }, meno, info, piu);
  const dlg = h('dialog', { class: 'lettore', 'aria-label': 'Lettura di ' + a.nome },
    h('div', { class: 'lettore-barra' }, chiudi, h('span', { class: 'lettore-nome' }, a.nome), scarica),
    corpo, piede);
  dlg.addEventListener('close', () => { giro++; if (doc) doc.destroy(); dlg.remove(); });
  document.body.append(dlg);
  dlg.showModal();
  chiudi.focus();

  function errore(msg) {
    corpo.replaceChildren(h('div', { class: 'lettore-errore' },
      h('p', {}, msg), file ? h('p', { class: 'help' }, 'Puoi comunque scaricarlo con «Scarica».') : null));
  }

  function cambiaZoom(dir) {
    const i = ZOOM.indexOf(zoom) + dir;
    if (i < 0 || i >= ZOOM.length) return;
    zoom = ZOOM[i];
    meno.disabled = i === 0; piu.disabled = i === ZOOM.length - 1;
    if (doc) disegnaPdf(); else { const img = corpo.querySelector('img'); if (img) img.style.width = (zoom * 100) + '%'; aggiornaInfo(); }
  }

  function aggiornaInfo(n) {
    info.textContent = (n ? n + (n === 1 ? ' pagina' : ' pagine') + ' · ' : '') + Math.round(zoom * 100) + '%';
  }

  /** Disegna le pagine una dopo l'altra: la prima compare subito, le altre seguono. */
  async function disegnaPdf() {
    const mio = ++giro;
    const larghezza = Math.max(240, Math.min(corpo.clientWidth - 24, 900));   // sul computer una pagina A4 non occupa tutto lo schermo
    const nitidezza = Math.min(window.devicePixelRatio || 1, 2);
    const pagine = [];
    for (let n = 1; n <= doc.numPages; n++) pagine.push(h('canvas', { class: 'lettore-pagina', 'aria-label': 'Pagina ' + n + ' di ' + doc.numPages }));
    corpo.replaceChildren(...pagine);
    aggiornaInfo(doc.numPages);
    for (let n = 1; n <= doc.numPages; n++) {
      if (mio !== giro) return;
      const pagina = await doc.getPage(n);
      if (mio !== giro) return;
      const base = pagina.getViewport({ scale: 1 });
      const scala = (larghezza * zoom) / base.width;
      const vista = pagina.getViewport({ scale: scala * nitidezza });
      const c = pagine[n - 1];
      c.width = Math.floor(vista.width); c.height = Math.floor(vista.height);
      c.style.width = Math.floor(vista.width / nitidezza) + 'px';
      await pagina.render({ canvasContext: c.getContext('2d'), viewport: vista }).promise;
    }
    corpo.dataset.pronto = '1';
  }

  (async () => {
    try {
      file = await api('allegati.scarica', { id: a.id });
    } catch (e) { return errore('Non riesco a scaricare il file: ' + e.message); }
    if (!dlg.open) return;
    scarica.disabled = false;
    if (eImmagine(file)) {
      const img = h('img', { class: 'lettore-img', alt: file.nome, src: 'data:' + (file.mime || 'image/jpeg') + ';base64,' + file.dati });
      corpo.replaceChildren(img);
      meno.disabled = false; piu.disabled = false; aggiornaInfo();
      corpo.dataset.pronto = '1';
      return;
    }
    try {
      const lib = await caricaPdfjs();
      // pdf.js passa i dati al proprio worker: gli si dà una copia, "Scarica" usa l'originale
      doc = await lib.getDocument({ data: daBase64(file.dati), isEvalSupported: false }).promise;
      if (!dlg.open) { doc.destroy(); return; }
      meno.disabled = false; piu.disabled = false;
      await disegnaPdf();
    } catch (e) {
      if (dlg.open) errore('Non riesco a mostrare questo PDF qui' + (e && e.name === 'PasswordException' ? ': è protetto da password.' : '.'));
    }
  })();

  return dlg;
}
