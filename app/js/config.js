/**
 * Indirizzi dell'API (Apps Script).
 * - Produzione: il dominio principale del sito Netlify.
 * - Test: anteprime Netlify (deploy-preview-*, rami) e sviluppo locale.
 * Gli URL si compilano dopo aver pubblicato i due progetti Apps Script (vedi docs/INSTALLAZIONE.md).
 */
export const API = {
  prod: 'https://script.google.com/macros/s/AKfycbxlAasqRDVyk2goDqfP1_cPj4_9yA2iisLPrq_Vyd2qxbcXqV5iBFYA8nEV5I11fwgL3w/exec',
  test: 'https://script.google.com/macros/s/AKfycbwnAwUJJiy7lfQiSmbSZMyw070wOSSQdHdjuxLOu3sUDxALECUvxVByDwj7FTrxgVaS/exec'
};

/**
 * Domini considerati produzione (il sito Netlify principale). Ogni altro indirizzo usa il server di TEST.
 * ctrl-leo è il nome scelto per il rilascio; ctrl-alessioleo resta finché il sito non è rinominato.
 */
export const PROD_HOSTS = ['ctrl-leo.netlify.app', 'ctrl-alessioleo.netlify.app'];

export function environment(host = location.hostname) {
  if (PROD_HOSTS.includes(host)) return 'prod';
  return 'test';
}

export function apiUrl() {
  // Solo test automatici: impostato anche vuoto, sostituisce gli indirizzi reali (i test non toccano mai i server veri).
  if (typeof window !== 'undefined' && '__CTRL_API__' in window) return window.__CTRL_API__;
  return API[environment()] || '';
}

/**
 * Notifiche push: nascoste per ora (richiesta di Alessio, 25/12/2026). Il codice resta: per riaccenderle basta `true` qui.
 * Nei test `window.__CTRL_PUSH__` le mostra comunque, così la funzione continua a essere provata.
 */
export const NOTIFICHE_VISIBILI = false;
export const notificheVisibili = () => NOTIFICHE_VISIBILI || (typeof window !== 'undefined' && '__CTRL_PUSH__' in window);
