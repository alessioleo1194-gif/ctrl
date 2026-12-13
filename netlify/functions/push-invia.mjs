/**
 * CTRL · invio delle notifiche push (funzione Netlify).
 *
 * La chiama SOLO Apps Script (promemoria della sera e notifica di prova), con l'intestazione x-ctrl-secret.
 * Riceve { invii: [{ sub: { endpoint, keys: { p256dh, auth } }, notifica: { title, body, url, tag } }] } e risponde
 * { risultati: [{ stato: 'ok' | 'gone' | 'errore', codice }] } nello stesso ordine.
 * 'gone' = il telefono non è più raggiungibile (404/410): Apps Script lo disattiva.
 *
 * Variabili d'ambiente (Netlify > Site configuration > Environment variables, mai nel repository):
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:…), PUSH_SECRET.
 */
import { sendNotification } from 'web-push';
import { createHash, timingSafeEqual } from 'node:crypto';

const MAX_INVII = 200;
const HOST_PUSH = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/i;

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });

const digest = (s) => createHash('sha256').update(String(s)).digest();
export function segretoValido(ricevuto, atteso) {
  if (!atteso || !ricevuto) return false;
  return timingSafeEqual(digest(ricevuto), digest(atteso));
}

export function hostPushValido(endpoint) {
  const m = /^https:\/\/([^/:?#]+)(?::\d+)?\//.exec(String(endpoint || ''));
  return !!m && HOST_PUSH.test(m[1]);
}

/** Controlla un invio; ritorna il messaggio d'errore oppure '' se è valido. */
export function erroreInvio(x) {
  const sub = x && x.sub, n = x && x.notifica;
  if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 700 || !hostPushValido(sub.endpoint)) return 'endpoint non valido';
  if (!sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') return 'chiavi mancanti';
  if (!n || typeof n.title !== 'string' || !n.title || n.title.length > 120) return 'titolo non valido';
  if (typeof n.body !== 'string' || n.body.length > 300) return 'testo non valido';
  if (typeof n.url !== 'string' || !n.url.startsWith('/') || n.url.length > 200) return 'indirizzo non valido';
  if (n.tag !== undefined && (typeof n.tag !== 'string' || n.tag.length > 100)) return 'tag non valido';
  return '';
}

/**
 * Logica della funzione, separata per poterla provare senza rete.
 * deps.send(sub, payload, opzioni) invia davvero (web-push); deps.env sono le variabili d'ambiente.
 */
export async function gestisci(req, deps) {
  const env = deps.env;
  if (req.method !== 'POST') return json({ errore: 'metodo non consentito' }, 405);
  if (!env.PUSH_SECRET || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) return json({ errore: 'funzione non configurata' }, 500);
  if (!segretoValido(req.headers.get('x-ctrl-secret'), env.PUSH_SECRET)) return json({ errore: 'non autorizzato' }, 401);

  let corpo;
  try { corpo = await req.json(); } catch { return json({ errore: 'corpo non valido' }, 400); }
  const invii = corpo && corpo.invii;
  if (!Array.isArray(invii) || !invii.length || invii.length > MAX_INVII) return json({ errore: 'elenco invii non valido' }, 400);
  for (const x of invii) {
    const e = erroreInvio(x);
    if (e) return json({ errore: e }, 400);
  }

  const opzioni = { vapidDetails: { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY }, TTL: 12 * 3600, urgency: 'high' };
  const risultati = await Promise.all(invii.map(async (x) => {
    const payload = JSON.stringify({ title: x.notifica.title, body: x.notifica.body, url: x.notifica.url, tag: x.notifica.tag || '' });
    try {
      await deps.send(x.sub, payload, opzioni);
      return { stato: 'ok' };
    } catch (err) {
      const codice = err && err.statusCode ? err.statusCode : 0;
      return { stato: codice === 404 || codice === 410 ? 'gone' : 'errore', codice };
    }
  }));
  return json({ risultati });
}

export default async (req) => gestisci(req, { env: process.env, send: (sub, payload, opz) => sendNotification(sub, payload, opz) });
