import { api } from './api.js';
import { dispositivo } from './format.js';

/**
 * Notifiche push: cosa può fare questo telefono e come si attiva.
 * `window.__CTRL_PUSH__` sostituisce ambiente, permesso e service worker nei test (come `__CTRL_SW__` e `__CTRL_API__`).
 */
const prova = () => (typeof window !== 'undefined' && window.__CTRL_PUSH__) || null;

export function ambiente() {
  if (prova()?.ambiente) return prova().ambiente;
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installata = !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const supportata = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  return { ios, installata, supportata };
}

/** Perché qui non si possono attivare le notifiche (testo per la persona), oppure '' se si può. */
export function motivoNonDisponibile(a = ambiente()) {
  if (a.ios && !a.installata) {
    return 'Su iPhone e iPad le notifiche funzionano solo dall\'app: tocca Condividi, poi «Aggiungi alla schermata Home», apri CTRL da lì e torna qui.';
  }
  if (!a.supportata) return 'Questo browser non supporta le notifiche push.';
  return '';
}

export function permessoAttuale() {
  if (prova()?.permessoAttuale) return prova().permessoAttuale();
  return typeof Notification === 'undefined' ? 'denied' : Notification.permission;
}

/** Chiave pubblica VAPID (base64 url) nel formato richiesto dal browser. */
export function chiaveInBinario(b64url) {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

const ATTESA_SW_MS = 6000;

/**
 * Il service worker pronto a ricevere le notifiche. `navigator.serviceWorker.ready` non si risolve mai se il service worker
 * non è registrato (prima apertura, registrazione fallita): senza un limite la finestra Notifiche resterebbe su «Caricamento…».
 */
export async function registrazione() {
  const attesaMs = prova()?.attesaMs ?? ATTESA_SW_MS;
  const pronta = prova()?.registrazione ? prova().registrazione() : navigator.serviceWorker.ready;
  let timer;
  const scaduta = new Promise((_, no) => { timer = setTimeout(() => no(new Error('L\'app non è ancora pronta per le notifiche: chiudi CTRL, riaprila e riprova.')), attesaMs); });
  try { return await Promise.race([pronta, scaduta]); } finally { clearTimeout(timer); }
}

/** La sottoscrizione di questo telefono, se c'è. */
export async function sottoscrizioneCorrente() {
  try { return await (await registrazione()).pushManager.getSubscription(); } catch { return null; }
}

/**
 * Attiva le notifiche su questo telefono. Va chiamata direttamente dal tocco sul pulsante: su iPhone il permesso
 * si può chiedere solo da un gesto, quindi prima della richiesta non ci sono attese.
 */
export async function attiva(chiavePubblica) {
  const permesso = prova()?.richiediPermesso ? await prova().richiediPermesso() : await Notification.requestPermission();
  if (permesso === 'denied') throw new Error('Le notifiche sono bloccate per CTRL: riattivale dalle impostazioni del telefono.');
  if (permesso !== 'granted') throw new Error('Permesso non concesso.');
  const reg = await registrazione();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chiaveInBinario(chiavePubblica) });
  const j = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
  return api('push.salva', { endpoint: j.endpoint, keys: j.keys, dispositivo: dispositivo(navigator.userAgent) });
}

export async function disattiva() {
  const sub = await sottoscrizioneCorrente();
  if (!sub) return api('push.stato', {});
  const endpoint = sub.endpoint;
  const stato = await api('push.rimuovi', { endpoint });
  try { await sub.unsubscribe(); } catch { /* già annullata dal browser */ }
  return stato;
}
