/**
 * CTRL API · versione 0.19.0
 * FILE GENERATO da scripts/build-backend.mjs a partire da backend/src: non modificarlo a mano.
 * Per aggiornare il server: incolla tutto il contenuto al posto di Codice.gs nell'editor Apps Script,
 * salva, poi Esegui il deployment > Gestisci deployment > modifica > Nuova versione.
 */

// ===== 00_Config.js =====
/**
 * CTRL · Configurazione dell'ambiente.
 *
 * Gli ID di Drive e Calendar NON sono scritti nel codice: vivono nelle
 * Proprietà dello script (Impostazioni progetto > Proprietà script),
 * impostate una sola volta dalle funzioni setupProduzione() / setupTest()
 * in 90_Setup.js.
 */
var CTRL_VERSION = '0.19.0';
var CTRL_TZ = 'Europe/Rome';

var Config = (function () {
  var cache = null;

  function all() {
    if (!cache) cache = PropertiesService.getScriptProperties().getProperties();
    return cache;
  }

  function get(key, fallback) {
    var v = all()[key];
    return v === undefined || v === null || v === '' ? fallback : v;
  }

  function require_(key) {
    var v = get(key);
    if (!v) throw new CtrlError('SERVER', 'Configurazione mancante: ' + key + '. Esegui la funzione di setup.');
    return v;
  }

  function setAll(obj) {
    PropertiesService.getScriptProperties().setProperties(obj, false);
    cache = null;
  }

  function reset() {
    cache = null;
  }

  return { get: get, require: require_, setAll: setAll, reset: reset };
})();

// ===== 01_Util.js =====
/**
 * CTRL · Utilità comuni: errori, id, hash, date.
 */

/** Errore applicativo con codice stabile, inviato al frontend senza dettagli interni. */
function CtrlError(code, message, extra) {
  this.name = 'CtrlError';
  this.code = code;
  this.message = message;
  this.extra = extra || null;
}
CtrlError.prototype = Object.create(Error.prototype);
CtrlError.prototype.constructor = CtrlError;

var Util = (function () {
  function uuidHex() {
    return Utilities.getUuid().replace(/-/g, '');
  }

  /** Id leggibile e mai interpretabile come numero dal foglio (prefisso di lettere). */
  function newId(prefix) {
    return prefix + '_' + uuidHex().slice(0, 12);
  }

  /** Token casuale non prevedibile (~240 bit). */
  function newToken() {
    return uuidHex() + uuidHex();
  }

  function sha256(text) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      var b = (bytes[i] + 256) % 256;
      out += (b < 16 ? '0' : '') + b.toString(16);
    }
    return out;
  }

  /** Codice numerico a 6 cifre. */
  function newCode() {
    var n = parseInt(uuidHex().slice(0, 12), 16) % 1000000;
    return ('000000' + n).slice(-6);
  }

  function nowIso() {
    return Utilities.formatDate(new Date(), CTRL_TZ, "yyyy-MM-dd'T'HH:mm:ss");
  }

  function fmtDate(d) {
    return Utilities.formatDate(d, CTRL_TZ, 'yyyy-MM-dd');
  }

  function fmtTime(d) {
    return Utilities.formatDate(d, CTRL_TZ, 'HH:mm');
  }

  function addDays(isoDate, n) {
    var p = isoDate.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.toISOString().slice(0, 10);
  }

  /** Oggi, nel fuso dello script (yyyy-MM-dd). */
  function today() {
    return fmtDate(new Date());
  }

  /** Giorni interi da a a b (date yyyy-MM-dd). */
  function diffDays(a, b) {
    var pa = a.split('-'), pb = b.split('-');
    return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
  }

  /** Numero progressivo del giorno (yyyy-MM-dd): serve a confrontare orari su giorni diversi. */
  function dayNum(isoDate) {
    var p = isoDate.split('-');
    return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000);
  }

  /** Minuti dalla mezzanotte di "HH:MM"; null se vuoto. */
  function minuti(t) {
    if (!t) return null;
    var p = String(t).split(':');
    return (+p[0]) * 60 + (+p[1]);
  }

  function isEmail(s) {
    return typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
  }

  function normEmail(s) {
    return String(s || '').trim().toLowerCase();
  }

  function isDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; // rifiuta date inesistenti come il 30 febbraio
  }

  function isTime(s) {
    return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  }

  function isColor(s) {
    return typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);
  }

  /** Testo pulito, lunghezza massima, niente caratteri di controllo. */
  function text(s, max) {
    if (s === null || s === undefined) return '';
    var t = String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
    return t.length > max ? t.slice(0, max) : t;
  }

  /** Rimuove i tag HTML dalle descrizioni del Calendar. */
  function stripHtml(s) {
    if (!s) return '';
    return String(s)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function bool(v) {
    return v === true || v === 'TRUE' || v === 'true' || v === 'SI' || v === 'Sì' || v === 1 || v === '1';
  }

  return {
    newId: newId, newToken: newToken, newCode: newCode, sha256: sha256,
    nowIso: nowIso, fmtDate: fmtDate, fmtTime: fmtTime, addDays: addDays, today: today, diffDays: diffDays, dayNum: dayNum, minuti: minuti,
    isEmail: isEmail, normEmail: normEmail, isDate: isDate, isTime: isTime, isColor: isColor,
    text: text, stripHtml: stripHtml, bool: bool
  };
})();

// ===== 02_Schema.js =====
/**
 * CTRL · Struttura del database (una scheda del foglio per tabella).
 *
 * Regole:
 * - le colonne si AGGIUNGONO in fondo, mai rinominate o tolte (setup è idempotente);
 * - ogni cella è testo (formato "@"), così id, date e orari non vengono convertiti;
 * - nessuna riga viene cancellata: si usa stato/eliminato.
 */
var SCHEMA_VERSION = 13;

var SCHEMA = {
  eventi: ['id', 'origine', 'cal_key', 'titolo', 'data', 'data_fine', 'ora_inizio', 'ora_fine', 'luogo',
    'descrizione', 'colore', 'progetto_id', 'cartella_id', 'stato', 'note',
    'creato_il', 'creato_da', 'aggiornato_il', 'aggiornato_da', 'versione', 'sync_il',
    // correzioni a mano di un evento del Calendar: modificati = { campo: valore che diceva il Calendar }, cal_diff = { campo: nuovo valore del Calendar } (JSON)
    'modificati', 'cal_diff',
    // due calendari (CoolClub PRODUZIONE = cal_key, Cantelmo PRODUZIONE = cal_key_cantelmo). fonti: da quali è arrivato all'ultima sync;
    // doppione: id di un evento che forse è lo stesso (lo decide l'Owner); separati: JSON di chiavi/id da non unire; orari_nota: orari diversi nel calendario Cantelmo
    'cal_key_cantelmo', 'fonti', 'doppione', 'separati', 'orari_nota',
    // quante righe ha il compartimento Noleggio della Material List (scritto da documento.salva; serve all'icona in elenco senza leggere i documenti)
    'noleggio_n'],
  // programma della produzione (Production Schedule). evento_id resta per compatibilità, non si usa più.
  attivita: ['id', 'evento_id', 'ora_inizio', 'ora_fine', 'attivita', 'responsabile', 'note', 'ordine',
    'eliminato', 'creato_il', 'aggiornato_il', 'aggiornato_da', 'versione', 'progetto_id', 'giornata_id', 'spazio_id', 'tipo'],
  materiale: ['id', 'evento_id', 'voce', 'quantita', 'area', 'provenienza', 'fornitore', 'note', 'ordine',
    'eliminato', 'creato_il', 'aggiornato_il', 'aggiornato_da', 'versione'],
  canali: ['id', 'evento_id', 'numero', 'sorgente', 'microfono', 'di', 'asta', 'note', 'ordine',
    'eliminato', 'creato_il', 'aggiornato_il', 'aggiornato_da', 'versione'],
  testi: ['id', 'evento_id', 'sezione', 'testo', 'aggiornato_il', 'aggiornato_da', 'versione'],
  allegati: ['id', 'evento_id', 'sezione', 'drive_id', 'nome', 'mime', 'byte', 'caricato_da', 'caricato_il',
    'nel_cestino'],
  // progetti = produzioni (scheda di produzione): uno o più eventi collegati con eventi.progetto_id
  progetti: ['id', 'nome', 'tipo', 'data', 'data_fine', 'cartella_id', 'stato', 'creato_il', 'aggiornato_il',
    'versione', 'creato_da', 'aggiornato_da', 'eliminato', 'note'],
  // location = spazi della produzione (palchi, sale, magazzino, venue)
  location: ['id', 'progetto_id', 'nome', 'indirizzo', 'note', 'versione', 'tipo', 'ordine', 'eliminato', 'creato_il',
    'aggiornato_il', 'aggiornato_da'],
  giornate: ['id', 'progetto_id', 'data', 'etichetta', 'ordine', 'eliminato', 'creato_il', 'aggiornato_il',
    'aggiornato_da', 'versione', 'note'],
  // rubrica comune a tutte le produzioni
  persone: ['id', 'nome', 'ruolo', 'telefono', 'email', 'azienda', 'note', 'eliminato', 'creato_il', 'creato_da',
    'aggiornato_il', 'aggiornato_da', 'versione'],
  squadra: ['id', 'progetto_id', 'persona_id', 'ruolo', 'giornata_id', 'spazio_id', 'note', 'ordine', 'eliminato',
    'creato_il', 'aggiornato_il', 'aggiornato_da', 'versione'],
  // documenti operativi di una produzione (Production Plan, Material List): JSON spezzato in parti
  documenti: ['id', 'progetto_id', 'tipo', 'versione', 'parti', 'creato_il', 'creato_da', 'aggiornato_il', 'aggiornato_da', 'eliminato'],
  documenti_parti: ['id', 'documento_id', 'n', 'testo'],
  // modelli riusabili di Production Plan e Material List (tipo: plan | materiali). Il contenuto (JSON) sta in documenti_parti
  // con documento_id = id del modello, come i documenti. voci: quante voci/righe contiene, per l'elenco senza leggere il contenuto.
  modelli: ['id', 'tipo', 'nome', 'parti', 'voci', 'creato_il', 'creato_da', 'aggiornato_il', 'aggiornato_da', 'versione', 'eliminato'],
  // scade_il: ultimo giorno di accesso (yyyy-MM-dd, ora italiana); vuoto = nessuna scadenza
  // nome_calendario: come la persona compare nelle descrizioni del Calendar (alias separati da virgola)
  // colore: uno di COLORI_UTENTE, uguale per la stessa persona ovunque nell'interfaccia
  utenti: ['id', 'email', 'nome', 'ruolo', 'puo_caricare', 'puo_modificare', 'attivo', 'creato_il',
    'aggiornato_il', 'versione', 'ultimo_accesso', 'scade_il', 'nome_calendario', 'colore',
    // permessi_extra: eccezioni al ruolo, separate da virgola (tutti_documenti, carica, modifica). eliminato: TRUE = utente tolto (riga conservata).
    'permessi_extra', 'eliminato', 'eliminato_il'],
  // staff assegnato agli eventi. stato: proposta (da confermare), confermata, scartata, rimossa, decaduta.
  // origine: calendario (trovato nella descrizione) o manuale. trovato/termine: dove e cosa è stato trovato.
  assegnazioni: ['id', 'evento_id', 'email', 'stato', 'origine', 'trovato', 'termine', 'creata_il', 'creata_da',
    'aggiornata_il', 'aggiornata_da',
    // giorni_tutti: TRUE = lavora in tutte le giornate dell'evento (anche quelle che nascono dopo); FALSE = solo i turni indicati
    'giorni_tutti'],
  // giornate di un evento: una riga per evento e data. Gli orari in vigore sono ora_inizio/ora_fine; cal_* è l'ultimo orario
  // letto dal Calendar, cal_base quello che il Calendar diceva quando l'orario è stato corretto a mano ("inizio|fine").
  // origine: calendario (nata dal Calendar) o manuale (aggiunta a mano). origine_orario: calendario o manuale.
  // stato: attiva · fuori_calendario (non più nel Calendar ma con modifiche o staff). Fine prima dell'inizio = finisce il giorno dopo.
  giorni: ['id', 'evento_id', 'data', 'ora_inizio', 'ora_fine', 'origine', 'origine_orario', 'cal_inizio', 'cal_fine', 'cal_base',
    'nota', 'stato', 'eliminato', 'creato_il', 'aggiornato_il', 'aggiornato_da', 'versione'],
  // turni: una riga per tecnico e per giornata (è anche lo Staff Work Report: nessun archivio a parte).
  // ora_inizio/ora_fine vuoti = segue la giornata. Orari sempre pianificati. Nessuna riga si cancella: eliminato.
  turni: ['id', 'evento_id', 'giorno_id', 'email', 'ora_inizio', 'ora_fine', 'nota', 'eliminato', 'creato_il', 'creato_da',
    'aggiornato_il', 'aggiornato_da', 'versione'],
  // telefoni che hanno attivato le notifiche push: una riga per endpoint (il browser lo cambia se la sottoscrizione si rinnova). attivo: TRUE/FALSE.
  push: ['id', 'email', 'endpoint', 'p256dh', 'auth', 'dispositivo', 'attivo', 'creato_il', 'aggiornato_il', 'ultimo_invio', 'errore'],
  sessioni: ['hash', 'email', 'creata', 'scade', 'ultimo_uso', 'dispositivo'],
  condivisioni: ['id', 'hash', 'eventi', 'sezioni', 'mostra_contatti', 'scade', 'revocato', 'creato_da',
    'creato_il', 'ultimo_accesso', 'etichetta'],
  // richieste di accesso fatte da chi non ha ancora un account (stato: in_attesa, approvata, rifiutata)
  richieste_accesso: ['id', 'email', 'nome', 'messaggio', 'creata_il', 'stato', 'gestita_il', 'gestita_da', 'ruolo', 'scade_il'],
  // registro accessi: solo aggiunta, le righe oltre 180 giorni si cancellano da sole (come le sessioni)
  accessi: ['ts', 'email', 'evento', 'esito', 'dispositivo', 'dettaglio', 'attore'],
  storico: ['ts', 'email', 'evento_id', 'sezione', 'azione', 'rif_id', 'prima', 'dopo'],
  config: ['chiave', 'valore', 'aggiornato_il']
};

// OWNER è solo l'email in ADMIN_EMAIL e non si assegna dal portale.
var RUOLI = ['OWNER', 'PRODUCTION', 'VIEWER'];
var RUOLI_ASSEGNABILI = ['PRODUCTION', 'VIEWER'];
var COLORI_UTENTE = ['blu', 'verde', 'arancio', 'viola', 'rosa', 'turchese', 'giallo', 'rosso'];
// eliminato: tolto dal sito (dall'Owner o perché sparito dal Calendar); la riga resta come lapide e non si vede in nessuna vista. annullato: solo dati vecchi.
var STATI_EVENTO = ['attivo', 'annullato', 'archiviato', 'eliminato'];

var LISTE_DEFAULT = {
  aree: ['Audio', 'Luci', 'Video', 'Backline', 'Rigging', 'Venue', 'Altro'],
  provenienze: ['CoolClub', 'Da noleggiare', 'Fornito da terzi', 'Da altro magazzino', 'Da verificare']
};

// ===== 03_Db.js =====
/**
 * CTRL · Accesso al foglio.
 *
 * È l'UNICO modulo che parla con SpreadsheetApp: per migrare a un database
 * diverso in futuro si riscrive solo questo file.
 */
var Db = (function () {
  var ssCache = null;
  var tableCache = {};

  function ss() {
    if (!ssCache) ssCache = SpreadsheetApp.openById(Config.require('DB_ID'));
    return ssCache;
  }

  function sheet(name) {
    var sh = ss().getSheetByName(name);
    if (!sh) throw new CtrlError('SERVER', 'Tabella mancante: ' + name + '. Esegui il setup.');
    return sh;
  }

  /** Legge una tabella: righe come oggetti con _row (numero di riga nel foglio). */
  function read(name) {
    if (tableCache[name]) return tableCache[name];
    var sh = sheet(name);
    var values = sh.getDataRange().getValues();
    var head = values[0].map(String);
    var rows = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var empty = true;
      var obj = { _row: r + 1 };
      for (var c = 0; c < head.length; c++) {
        if (!head[c]) continue;
        var v = row[c];
        if (v instanceof Date) v = Util.fmtDate(v);
        v = v === null || v === undefined ? '' : String(v);
        if (v !== '') empty = false;
        obj[head[c]] = v;
      }
      if (!empty) rows.push(obj);
    }
    var t = { name: name, sheet: sh, head: head, rows: rows };
    tableCache[name] = t;
    return t;
  }

  function all(name) {
    return read(name).rows.slice();
  }

  function find(name, field, value) {
    var rows = read(name).rows;
    for (var i = 0; i < rows.length; i++) if (rows[i][field] === String(value)) return rows[i];
    return null;
  }

  function toRow(head, obj) {
    return head.map(function (h) {
      var v = obj[h];
      return v === null || v === undefined ? '' : String(v);
    });
  }

  function insert(name, obj) {
    var t = read(name);
    var values = toRow(t.head, obj);
    var rowNum = t.sheet.getLastRow() + 1;
    var range = t.sheet.getRange(rowNum, 1, 1, t.head.length);
    range.setNumberFormat('@');
    range.setValues([values]);
    var copy = {};
    t.head.forEach(function (h, i) { copy[h] = values[i]; });
    copy._row = rowNum;
    t.rows.push(copy);
    return copy;
  }

  /**
   * Aggiorna una riga trovata per chiave. Se expectedVersion è indicato e non
   * coincide, rifiuta con CONFLICT (qualcun altro ha salvato prima).
   */
  function update(name, keyField, keyValue, patch, expectedVersion, keepVersion) {
    var t = read(name);
    var row = find(name, keyField, keyValue);
    if (!row) throw new CtrlError('NOT_FOUND', 'Elemento non trovato');
    if (expectedVersion !== undefined && expectedVersion !== null && String(expectedVersion) !== String(row.versione || '0')) {
      throw new CtrlError('CONFLICT', 'Modificato da un altro utente. Ricarica e riprova.', { attuale: row });
    }
    var next = {};
    t.head.forEach(function (h) { next[h] = row[h]; });
    Object.keys(patch).forEach(function (k) { if (t.head.indexOf(k) >= 0) next[k] = patch[k]; });
    // keepVersion: campi tecnici (es. cartella Drive) che non devono invalidare le modifiche aperte da altri.
    if (t.head.indexOf('versione') >= 0 && !keepVersion) next.versione = String((parseInt(row.versione, 10) || 0) + 1);
    var values = toRow(t.head, next);
    var range = t.sheet.getRange(row._row, 1, 1, t.head.length);
    range.setNumberFormat('@');
    range.setValues([values]);
    t.head.forEach(function (h, i) { row[h] = values[i]; });
    return row;
  }

  /** Cancellazione fisica: usata solo per le sessioni scadute. */
  function removeRow(name, keyField, keyValue) {
    var t = read(name);
    var row = find(name, keyField, keyValue);
    if (!row) return false;
    t.sheet.deleteRow(row._row);
    delete tableCache[name];
    return true;
  }

  /**
   * Cancellazione fisica delle righe che soddisfano pred: solo per tabelle di servizio con scadenza
   * (sessioni, registro accessi, richieste chiuse). Da chiamare dentro withLock. Ritorna quante righe toglie.
   */
  function removeWhere(name, pred) {
    var t = read(name);
    var rows = t.rows.filter(pred).sort(function (a, b) { return b._row - a._row; });
    rows.forEach(function (r) { t.sheet.deleteRow(r._row); });
    delete tableCache[name];
    return rows.length;
  }

  function clearCache() {
    tableCache = {};
    ssCache = null;
  }

  /** Blocco per le scritture: una sola scrittura alla volta su tutto il database. */
  function withLock(fn) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) throw new CtrlError('BUSY', 'Sistema occupato, riprova tra qualche secondo.');
    try {
      clearCache();
      return fn();
    } finally {
      SpreadsheetApp.flush();
      lock.releaseLock();
    }
  }

  return {
    ss: ss, sheet: sheet, all: all, find: find, insert: insert, update: update,
    removeRow: removeRow, removeWhere: removeWhere, clearCache: clearCache, withLock: withLock
  };
})();

// ===== 04_Storico.js =====
/**
 * CTRL · Registro delle modifiche.
 */
var Storico = (function () {
  var MAX = 2000;

  function short(v) {
    if (v === null || v === undefined || v === '') return '';
    var s = typeof v === 'string' ? v : JSON.stringify(v);
    return s.length > MAX ? s.slice(0, MAX) + '…' : s;
  }

  /** Solo i campi cambiati, per tenere leggibile lo storico. */
  function diff(before, after, fields) {
    var p = {}, d = {};
    fields.forEach(function (f) {
      var a = before ? (before[f] || '') : '';
      var b = after ? (after[f] || '') : '';
      if (a !== b) { p[f] = a; d[f] = b; }
    });
    return { prima: p, dopo: d, changed: Object.keys(d).length > 0 };
  }

  function log(email, eventoId, sezione, azione, rifId, prima, dopo) {
    Db.insert('storico', {
      ts: Util.nowIso(), email: email || 'sistema', evento_id: eventoId || '', sezione: sezione || '',
      azione: azione, rif_id: rifId || '', prima: short(prima), dopo: short(dopo)
    });
  }

  function forEvent(eventoId, limit) {
    return Db.all('storico')
      .filter(function (r) { return r.evento_id === eventoId; })
      .sort(function (a, b) { return a.ts < b.ts ? 1 : -1; })
      .slice(0, limit || 50)
      .map(function (r) { return { ts: r.ts, email: r.email, sezione: r.sezione, azione: r.azione, prima: r.prima, dopo: r.dopo }; });
  }

  return { log: log, diff: diff, forEvent: forEvent };
})();

// ===== 10_Auth.js =====
/**
 * CTRL · Accesso con codice via email e sessioni.
 *
 * - Il codice (6 cifre) vale 10 minuti, massimo 5 tentativi.
 * - Massimo 1 codice al minuto e 5 all'ora per indirizzo.
 * - La risposta a "invia codice" è identica anche se l'email non è autorizzata,
 *   così non si può scoprire chi ha accesso.
 * - Nel foglio si salva solo l'impronta (hash) del token di sessione.
 * - Accessi, logout, codici errati e accessi scaduti finiscono nel registro accessi (solo utenti esistenti).
 * - Un utente con accesso scaduto (scade_il passata) non entra e le sue sessioni non valgono più.
 */
var Auth = (function () {
  var CODE_TTL_MIN = 10;
  var CODE_MAX_TRIES = 5;
  var SESSION_DAYS = 30;
  var TOUCH_EVERY_MIN = 60;

  function cache() { return CacheService.getScriptCache(); }

  function key(prefix, email) { return prefix + Util.sha256(email).slice(0, 40); }

  function dev(payload) { return Util.text(payload && payload.dispositivo, 120); }

  function requestCode(payload) {
    var email = Util.normEmail(payload && payload.email);
    if (!Util.isEmail(email)) throw new CtrlError('INVALID', 'Email non valida');

    var c = cache();
    var last = c.get(key('otpw_', email));
    if (last) throw new CtrlError('RATE_LIMIT', 'Attendi un minuto prima di chiedere un nuovo codice.');
    var count = parseInt(c.get(key('otpc_', email)) || '0', 10);
    if (count >= 5) throw new CtrlError('RATE_LIMIT', 'Troppi codici richiesti. Riprova tra un\'ora.');
    c.put(key('otpw_', email), '1', 60);
    c.put(key('otpc_', email), String(count + 1), 3600);

    var user = Users.byEmail(email);
    if (user && Util.bool(user.attivo)) {
      var code = Util.newCode();
      var record = { h: Util.sha256(email + ':' + code), exp: Date.now() + CODE_TTL_MIN * 60000, tries: 0 };
      c.put(key('otp_', email), JSON.stringify(record), CODE_TTL_MIN * 60);
      MailApp.sendEmail({
        to: email,
        subject: 'CTRL · codice di accesso ' + code,
        body: 'Il tuo codice di accesso a CTRL è: ' + code + '\n\nVale ' + CODE_TTL_MIN +
          ' minuti. Se non l\'hai richiesto tu, ignora questa email.',
        name: 'CTRL'
      });
    }
    return { inviato: true, minuti: CODE_TTL_MIN };
  }

  function verifyCode(payload) {
    var email = Util.normEmail(payload && payload.email);
    var code = String((payload && payload.code) || '').replace(/\D/g, '');
    if (!Util.isEmail(email) || code.length !== 6) throw new CtrlError('INVALID', 'Codice non valido');

    var c = cache();
    var k = key('otp_', email);
    var raw = c.get(k);
    if (!raw) throw new CtrlError('CODE_EXPIRED', 'Codice scaduto o non richiesto. Chiedine uno nuovo.');
    var rec = JSON.parse(raw);
    if (Date.now() > rec.exp) { c.remove(k); throw new CtrlError('CODE_EXPIRED', 'Codice scaduto. Chiedine uno nuovo.'); }
    if (rec.h !== Util.sha256(email + ':' + code)) {
      rec.tries++;
      Accessi.logSafe(email, rec.tries >= CODE_MAX_TRIES ? 'codici_esauriti' : 'codice_errato', 'ko', dev(payload),
        'Tentativo ' + rec.tries + ' di ' + CODE_MAX_TRIES);
      if (rec.tries >= CODE_MAX_TRIES) {
        c.remove(k);
        throw new CtrlError('CODE_EXPIRED', 'Troppi tentativi. Chiedi un nuovo codice.');
      }
      c.put(k, JSON.stringify(rec), Math.max(1, Math.round((rec.exp - Date.now()) / 1000)));
      throw new CtrlError('CODE_WRONG', 'Codice errato. Tentativi rimasti: ' + (CODE_MAX_TRIES - rec.tries));
    }
    c.remove(k);

    var user = Users.byEmail(email);
    if (!user || !Util.bool(user.attivo)) {
      if (user) Accessi.logSafe(email, 'accesso_negato', 'ko', dev(payload), 'Accesso disattivato');
      throw new CtrlError('FORBIDDEN', 'Accesso non autorizzato');
    }
    if (Users.scaduto(user)) {
      Accessi.logSafe(email, 'accesso_scaduto', 'scaduto', dev(payload), 'Valido fino al ' + (user.scade_il || '?'));
      throw new CtrlError('FORBIDDEN', 'Accesso scaduto. Chiedi di riattivarlo a chi gestisce CTRL.');
    }

    return Db.withLock(function () {
      var token = Util.newToken();
      var now = Util.nowIso();
      var exp = new Date(Date.now() + SESSION_DAYS * 86400000);
      Db.insert('sessioni', {
        hash: Util.sha256(token), email: email, creata: now,
        scade: Utilities.formatDate(exp, CTRL_TZ, "yyyy-MM-dd'T'HH:mm:ss"), ultimo_uso: now,
        dispositivo: dev(payload)
      });
      Users.touchLogin(email);
      Accessi.log(email, 'login', 'ok', dev(payload), '');
      return { token: token, utente: Users.publicProfile(Users.byEmail(email)) };
    });
  }

  /** Utente della richiesta, o errore AUTH_REQUIRED. */
  function current(token) {
    if (!token || typeof token !== 'string' || token.length < 32) throw new CtrlError('AUTH_REQUIRED', 'Accedi per continuare');
    var h = Util.sha256(token);
    var s = Db.find('sessioni', 'hash', h);
    if (!s) throw new CtrlError('AUTH_REQUIRED', 'Sessione non valida. Accedi di nuovo.');
    if (s.scade < Util.nowIso()) throw new CtrlError('AUTH_REQUIRED', 'Sessione scaduta. Accedi di nuovo.');
    var user = Users.byEmail(s.email);
    if (!user || !Util.bool(user.attivo)) throw new CtrlError('AUTH_REQUIRED', 'Accesso revocato');
    if (Users.scaduto(user)) throw new CtrlError('AUTH_REQUIRED', 'Accesso scaduto. Chiedi di riattivarlo a chi gestisce CTRL.');
    var touchLimit = Utilities.formatDate(new Date(Date.now() - TOUCH_EVERY_MIN * 60000), CTRL_TZ, "yyyy-MM-dd'T'HH:mm:ss");
    if (s.ultimo_uso < touchLimit) {
      try {
        Db.withLock(function () { Db.update('sessioni', 'hash', h, { ultimo_uso: Util.nowIso() }); });
      } catch (e) { /* non bloccante */ }
    }
    return user;
  }

  function logout(token) {
    if (!token) return { ok: true };
    var h = Util.sha256(token);
    Db.withLock(function () {
      var s = Db.find('sessioni', 'hash', h);
      if (!s) return;
      Accessi.log(s.email, 'logout', 'ok', s.dispositivo, '');
      Db.removeRow('sessioni', 'hash', h);
    });
    return { ok: true };
  }

  /** Chiude tutte le sessioni di un utente (disattivazione, cambio ruolo). */
  function revokeAll(email) {
    var rows = Db.all('sessioni').filter(function (s) { return s.email === email; });
    rows.forEach(function (s) { Db.removeRow('sessioni', 'hash', s.hash); });
    return rows.length;
  }

  /** Sessioni valide di un utente, senza dati segreti: l'id è solo l'inizio dell'impronta. */
  function sessionsOf(email) {
    var now = Util.nowIso();
    return Db.all('sessioni')
      .filter(function (s) { return s.email === email && s.scade >= now; })
      .sort(function (a, b) { return a.ultimo_uso < b.ultimo_uso ? 1 : -1; })
      .map(function (s) { return { id: s.hash.slice(0, 16), creata: s.creata, ultimo_uso: s.ultimo_uso, dispositivo: s.dispositivo }; });
  }

  /** Chiude una sessione (id) o tutte quelle di un utente, su richiesta del proprietario. */
  function revoke(actor, email, id) {
    return Db.withLock(function () {
      var n;
      if (id) {
        if (String(id).length < 8) throw new CtrlError('INVALID', 'Dispositivo non valido');
        var hit = Db.all('sessioni').filter(function (s) { return s.email === email && s.hash.indexOf(String(id)) === 0; });
        hit.forEach(function (s) { Db.removeRow('sessioni', 'hash', s.hash); });
        n = hit.length;
      } else {
        n = revokeAll(email);
      }
      if (n) Accessi.log(email, 'disconnessione', 'ok', '', id ? 'Un dispositivo' : 'Tutti i dispositivi (' + n + ')', actor.email);
      return { chiuse: n };
    });
  }

  /** Chiude le sessioni di chi ha superato la scadenza (notte). */
  function closeExpiredUsers() {
    return Db.withLock(function () {
      var tot = 0;
      Db.all('utenti').forEach(function (u) {
        if (!Users.scaduto(u)) return;
        var n = revokeAll(u.email);
        if (n) {
          tot += n;
          Accessi.log(u.email, 'accesso_scaduto', 'scaduto', '', 'Sessioni chiuse: ' + n + ' · valido fino al ' + (u.scade_il || '?'), 'sistema');
        }
      });
      return tot;
    });
  }

  /** Pulizia periodica delle sessioni scadute. */
  function purgeExpired() {
    var now = Util.nowIso();
    var n = 0;
    Db.withLock(function () {
      Db.all('sessioni').filter(function (s) { return s.scade < now; }).forEach(function (s) {
        Db.removeRow('sessioni', 'hash', s.hash); n++;
      });
    });
    return n;
  }

  return {
    requestCode: requestCode, verifyCode: verifyCode, current: current, logout: logout, revokeAll: revokeAll,
    purgeExpired: purgeExpired, sessionsOf: sessionsOf, revoke: revoke, closeExpiredUsers: closeExpiredUsers
  };
})();

// ===== 11_Users.js =====
/**
 * CTRL · Utenti e permessi.
 *
 * Ruoli:
 * - OWNER: tutto. È solo l'email in ADMIN_EMAIL (proprietà dello script) e resta tale anche se il foglio viene modificato.
 *   Non si assegna dal portale: nessun altro può diventarlo.
 * - PRODUCTION: vede tutto, scarica i PDF, carica file, crea e modifica Production Plan e Material List.
 * - VIEWER: vede e scarica, non modifica nulla.
 * Ogni utente (tranne il proprietario) può avere una scadenza: scade_il è l'ultimo giorno di accesso (ora italiana).
 * Permessi particolari (permessi_extra): eccezioni al ruolo, spente di default. tutti_documenti = vede documenti, file e note
 * di ogni evento anche senza assegnazione; carica = può caricare file; modifica = può modificare Plan e Material List;
 * report = vede lo Staff Work Report (ore di tutti i tecnici) e scarica PDF/Excel delle ore; non apre le Impostazioni.
 * Eliminare un utente non cancella la riga: eliminato = TRUE, non può entrare, sparisce da elenco ed eventi.
 * Dal giorno dopo l'accesso è rifiutato e le sessioni vengono chiuse. Una data non valida nel foglio vale "scaduto".
 * I valori vecchi nel foglio (ADMIN, COLLABORATORE, LETTURA) vengono letti come i nuovi: ADMIN diverso dal proprietario
 * vale PRODUCTION, COLLABORATORE con puo_modificare vale PRODUCTION, gli altri VIEWER. Il setup li riscrive.
 */
var Users = (function () {
  /** Nome mostrato per il proprietario (così gli altri sanno chi è, non vedono "admin"). */
  var NOME_OWNER = 'Alessio Leo';
  var NOMI_GENERICI = ['', 'admin', 'owner', 'amministratore', 'administrator'];
  var PERMESSI_EXTRA = ['tutti_documenti', 'carica', 'modifica', 'report'];

  function adminEmail() { return Util.normEmail(Config.get('ADMIN_EMAIL', '')); }

  /** Ruolo effettivo di una riga utente: il proprietario è sempre OWNER, nessun altro lo è mai. */
  function ruoloDi(u) {
    if (!u) return 'VIEWER';
    if (Util.normEmail(u.email) === adminEmail()) return 'OWNER';
    var r = String(u.ruolo || '').toUpperCase();
    if (r === 'PRODUCTION' || r === 'VIEWER') return r;
    if (r === 'ADMIN') return 'PRODUCTION';
    if (r === 'COLLABORATORE') return Util.bool(u.puo_modificare) ? 'PRODUCTION' : 'VIEWER';
    return 'VIEWER';
  }

  var ETICHETTE = { OWNER: 'Owner', PRODUCTION: 'Production', VIEWER: 'Viewer' };
  function etichettaRuolo(r) { return ETICHETTE[r] || r; }

  /** True se l'accesso è oltre la scadenza. Il proprietario non scade mai. */
  function scaduto(u) {
    if (!u || ruoloDi(u) === 'OWNER') return false;
    var s = u.scade_il;
    if (!s) return false;
    return !Util.isDate(s) || Util.today() > s;
  }

  /** Il proprietario si presenta col suo nome, mai come "Admin" o "Owner". */
  function nomeOwner_(nome) {
    return NOMI_GENERICI.indexOf(String(nome || '').trim().toLowerCase()) >= 0 ? NOME_OWNER : String(nome).trim();
  }

  function byEmail(email) {
    var e = Util.normEmail(email);
    var u = Db.find('utenti', 'email', e);
    if (!u && e && e === adminEmail()) {
      return { id: 'usr_admin', email: e, nome: NOME_OWNER, ruolo: 'OWNER', attivo: 'TRUE' };
    }
    if (u && Util.bool(u.eliminato) && e !== adminEmail()) return undefined;
    if (u) {
      u = JSON.parse(JSON.stringify(u));
      u.ruolo = ruoloDi(u);
      if (e === adminEmail()) { u.attivo = 'TRUE'; u.nome = nomeOwner_(u.nome); }
    }
    return u;
  }

  /** Permessi particolari validi di una riga utente. */
  function extraDi(u) {
    return String((u && u.permessi_extra) || '').split(',').map(function (x) { return x.trim(); })
      .filter(function (x) { return PERMESSI_EXTRA.indexOf(x) >= 0; });
  }

  function perms(u) {
    var admin = u.ruolo === 'OWNER';
    var prod = u.ruolo === 'PRODUCTION';
    var extra = admin ? [] : extraDi(u);
    return {
      admin: admin,
      vedere: true,
      caricare: admin || prod || extra.indexOf('carica') >= 0,
      modificare: admin || prod || extra.indexOf('modifica') >= 0,
      vedereTutto: admin || extra.indexOf('tutti_documenti') >= 0,
      vedereEventi: admin || prod || extra.indexOf('tutti_documenti') >= 0,   // elenco completo degli eventi (il Viewer vede solo i suoi)
      creareEventi: admin,
      condividere: admin,
      cestinare: admin,
      impostazioni: admin,
      report: admin || extra.indexOf('report') >= 0      // Staff Work Report e ore di ogni tecnico (PDF/Excel)
    };
  }

  function can(u, what) {
    var p = perms(u);
    if (!(what in p)) throw new CtrlError('SERVER', 'Permesso sconosciuto: ' + what);
    return !!p[what];
  }

  function require_(u, what) {
    if (!can(u, what)) throw new CtrlError('FORBIDDEN', 'Non hai i permessi per questa operazione');
  }

  /** Colore della persona: quello scelto, altrimenti uno stabile ricavato dall'email (così non cambia mai a ogni lettura). */
  function coloreDi(u) {
    if (u && COLORI_UTENTE.indexOf(u.colore) >= 0) return u.colore;
    var h = 0, e = Util.normEmail(u && u.email);
    for (var i = 0; i < e.length; i++) h = (h * 31 + e.charCodeAt(i)) % 997;
    return COLORI_UTENTE[h % COLORI_UTENTE.length];
  }

  /** Il colore meno usato tra gli utenti (a parità, il primo della tavolozza). Da chiamare dentro Db.withLock. */
  function scegliColore(escludiEmail) {
    var usi = {};
    COLORI_UTENTE.forEach(function (c) { usi[c] = 0; });
    Db.all('utenti').forEach(function (u) {
      if (Util.normEmail(u.email) === escludiEmail || Util.bool(u.eliminato)) return;
      if (usi.hasOwnProperty(u.colore)) usi[u.colore]++;
    });
    return COLORI_UTENTE.slice().sort(function (a, b) { return usi[a] - usi[b] || COLORI_UTENTE.indexOf(a) - COLORI_UTENTE.indexOf(b); })[0];
  }

  function publicProfile(u) {
    return { id: u.id || '', email: u.email, nome: u.nome || u.email, ruolo: u.ruolo, colore: coloreDi(u), permessi: perms(u) };
  }

  function touchLogin(email) {
    var u = Db.find('utenti', 'email', email);
    // ultimo_accesso è un dato tecnico: non deve invalidare la scheda che l'Owner ha aperto (keepVersion)
    if (u) Db.update('utenti', 'email', email, { ultimo_accesso: Util.nowIso() }, null, true);
  }

  function list(actor) {
    require_(actor, 'impostazioni');
    var now = Util.nowIso();
    var sessioni = {};
    Db.all('sessioni').forEach(function (x) { if (x.scade >= now) sessioni[x.email] = (sessioni[x.email] || 0) + 1; });
    var oggi = Util.today();
    return Db.all('utenti').filter(function (u) { return !Util.bool(u.eliminato); }).map(function (u) {
      var owner = ruoloDi(u) === 'OWNER';
      var scade = owner ? '' : (u.scade_il || '');
      var valida = Util.isDate(scade);
      return {
        id: u.id, email: u.email, nome: owner ? nomeOwner_(u.nome) : u.nome, ruolo: ruoloDi(u),
        attivo: Util.bool(u.attivo) || u.email === adminEmail(), ultimo_accesso: u.ultimo_accesso, versione: u.versione,
        protetto: u.email === adminEmail(),
        scade_il: scade, scaduto: scaduto(u), giorni_rimasti: valida && !scaduto(u) ? Util.diffDays(oggi, scade) : null,
        sessioni: sessioni[u.email] || 0,
        nome_calendario: u.nome_calendario || '', colore: coloreDi(u),
        permessi_extra: owner ? [] : extraDi(u)
      };
    }).sort(function (a, b) { return a.email < b.email ? -1 : 1; });
  }

  var ETICHETTE_EXTRA = { tutti_documenti: 'vede tutti i documenti', carica: 'carica file', modifica: 'modifica Plan e Material', report: 'vede lo Staff Work Report e scarica le ore' };

  function elencoExtra_(v) {
    var l = String(v || '').split(',').filter(Boolean).map(function (x) { return ETICHETTE_EXTRA[x] || x; });
    return l.length ? l.join(', ') : 'nessuno';
  }

  /** Lista pulita dei permessi particolari: solo valori noti, senza doppi, in ordine fisso. */
  function normExtra_(v) {
    if (!Array.isArray(v)) throw new CtrlError('INVALID', 'Permessi particolari non validi');
    v.forEach(function (x) { if (PERMESSI_EXTRA.indexOf(String(x)) < 0) throw new CtrlError('INVALID', 'Permesso non valido'); });
    return PERMESSI_EXTRA.filter(function (x) { return v.indexOf(x) >= 0; });
  }

  /** Crea o aggiorna un utente. Con email_nuova cambia l'email dello stesso profilo. */
  function save(actor, p) {
    require_(actor, 'impostazioni');
    var email = Util.normEmail(p.email);
    if (!Util.isEmail(email)) throw new CtrlError('INVALID', 'Email non valida');
    var ruolo = String(p.ruolo || '').toUpperCase();
    var isAdminMail = email === adminEmail();
    if (isAdminMail) {
      if (ruolo !== 'OWNER' || p.attivo === false) throw new CtrlError('INVALID', 'Il proprietario non può essere declassato o disattivato');
    } else if (ruolo === 'OWNER') {
      throw new CtrlError('INVALID', 'Il ruolo OWNER è riservato al proprietario di CTRL');
    } else if (RUOLI_ASSEGNABILI.indexOf(ruolo) < 0) {
      throw new CtrlError('INVALID', 'Ruolo non valido');
    }
    var nuovaEmail = '';
    if (p.email_nuova !== undefined && p.email_nuova !== null && Util.normEmail(p.email_nuova) !== email) {
      nuovaEmail = Util.normEmail(p.email_nuova);
      if (isAdminMail) throw new CtrlError('INVALID', 'L\'email del proprietario non si cambia');
      if (!Util.isEmail(nuovaEmail)) throw new CtrlError('INVALID', 'Nuova email non valida');
      if (nuovaEmail === adminEmail()) throw new CtrlError('INVALID', 'Questa email è riservata al proprietario');
    }
    var extra;
    if (p.permessi_extra !== undefined) {
      extra = normExtra_(p.permessi_extra);
      if (isAdminMail && extra.length) throw new CtrlError('INVALID', 'Il proprietario ha già tutti i permessi');
    }
    var scade;
    if (p.scade_il !== undefined) {
      scade = p.scade_il === null ? '' : String(p.scade_il).trim();
      if (scade && !Util.isDate(scade)) throw new CtrlError('INVALID', 'Data di scadenza non valida');
      if (scade && isAdminMail) throw new CtrlError('INVALID', 'Il proprietario non ha scadenza');
    }
    var colore;
    if (p.colore !== undefined && p.colore !== null && p.colore !== '') {
      colore = String(p.colore);
      if (COLORI_UTENTE.indexOf(colore) < 0) throw new CtrlError('INVALID', 'Colore non valido');
    }
    var fields = {
      email: email,
      nome: Util.text(p.nome, 80),
      ruolo: ruolo,
      puo_caricare: ruolo === 'VIEWER' ? 'FALSE' : 'TRUE',
      puo_modificare: ruolo === 'VIEWER' ? 'FALSE' : 'TRUE',
      attivo: p.attivo === false ? 'FALSE' : 'TRUE',
      aggiornato_il: Util.nowIso()
    };
    if (scade !== undefined) fields.scade_il = scade;
    if (extra !== undefined) fields.permessi_extra = extra.join(',');
    if (p.nome_calendario !== undefined) fields.nome_calendario = Util.text(p.nome_calendario, 200);
    if (colore) fields.colore = colore;
    return Db.withLock(function () {
      var existing = Db.find('utenti', 'email', email);
      var out;
      if (nuovaEmail) {
        if (!existing || Util.bool(existing.eliminato)) throw new CtrlError('NOT_FOUND', 'Utente non trovato');
        if (Db.find('utenti', 'email', nuovaEmail)) throw new CtrlError('CONFLICT', 'Questa email è già usata da un altro utente');
        fields.email = nuovaEmail;
      }
      var tornato = !!(existing && Util.bool(existing.eliminato));   // email di un utente eliminato: lo si riattiva
      if (existing) {
        var before = JSON.parse(JSON.stringify(existing));
        if (tornato) { fields.eliminato = ''; fields.eliminato_il = ''; if (extra === undefined) fields.permessi_extra = ''; }
        out = Db.update('utenti', 'email', email, fields, tornato ? undefined : p.versione);
        if (!out.colore && !fields.colore) { out = Db.update('utenti', 'email', out.email, { colore: scegliColore(out.email) }, null, true); }
        var d = Storico.diff(before, out, ['nome', 'email', 'ruolo', 'attivo', 'scade_il', 'nome_calendario', 'colore', 'permessi_extra']);
        if (d.changed) Storico.log(actor.email, '', 'utenti', 'modifica', out.email, d.prima, d.dopo);
        var lostAccess = before.attivo !== out.attivo && out.attivo === 'FALSE';
        var demoted = ruoloDi(before) !== ruoloDi(out);
        if (nuovaEmail) {
          Turni.rinomina(email, nuovaEmail, actor.email);
          Db.all('assegnazioni').forEach(function (r) {
            if (r.email === email) Db.update('assegnazioni', 'id', r.id, { email: nuovaEmail, aggiornata_il: Util.nowIso(), aggiornata_da: actor.email });
          });
        }
        if (lostAccess || demoted || nuovaEmail) Auth.revokeAll(email);
        if (nuovaEmail) Accessi.log(nuovaEmail, 'email_cambiata', 'ok', '', email + ' → ' + nuovaEmail, actor.email);
        if (tornato) Accessi.log(out.email, 'utente_creato', 'ok', '', etichettaRuolo(ruolo) + (out.scade_il ? ' · fino al ' + out.scade_il : '') + ' · già presente, riattivato', actor.email);
        if (demoted) Accessi.log(out.email, 'ruolo', 'ok', '', etichettaRuolo(ruoloDi(before)) + ' → ' + etichettaRuolo(ruoloDi(out)), actor.email);
        if ((before.scade_il || '') !== (out.scade_il || '')) {
          Accessi.log(out.email, 'scadenza', 'ok', '', (before.scade_il || 'nessuna') + ' → ' + (out.scade_il || 'nessuna'), actor.email);
        }
        if ((before.permessi_extra || '') !== (out.permessi_extra || '') && !tornato) {
          Accessi.log(out.email, 'permessi', 'ok', '', elencoExtra_(out.permessi_extra), actor.email);
        }
        if (lostAccess) Accessi.log(out.email, 'disattivato', 'ok', '', '', actor.email);
        else if (before.attivo === 'FALSE' && out.attivo === 'TRUE' && !tornato) Accessi.log(out.email, 'riattivato', 'ok', '', '', actor.email);
      } else {
        fields.id = Util.newId('usr');
        if (!fields.colore) fields.colore = scegliColore('');
        fields.creato_il = Util.nowIso();
        fields.versione = '1';
        out = Db.insert('utenti', fields);
        Storico.log(actor.email, '', 'utenti', 'crea', email, '', { ruolo: ruolo });
        Accessi.log(email, 'utente_creato', 'ok', '', etichettaRuolo(ruolo) + (out.scade_il ? ' · fino al ' + out.scade_il : ''), actor.email);
        if (out.permessi_extra) Accessi.log(email, 'permessi', 'ok', '', elencoExtra_(out.permessi_extra), actor.email);
      }
      // nome, alias o stato possono cambiare chi viene trovato nelle descrizioni
      Staff.ricalcolaSicuro_();
      return { email: out.email, versione: out.versione };
    });
  }

  /**
   * Elimina un utente senza cancellare la riga: non può più entrare, le sessioni si chiudono, sparisce dall'elenco
   * e dagli eventi. Il registro accessi e lo storico restano. La stessa email si può registrare di nuovo.
   */
  function elimina(actor, p) {
    require_(actor, 'impostazioni');
    var email = Util.normEmail(p && p.email);
    if (!Util.isEmail(email)) throw new CtrlError('INVALID', 'Email non valida');
    if (email === adminEmail()) throw new CtrlError('INVALID', 'Il proprietario non si può eliminare');
    return Db.withLock(function () {
      var u = Db.find('utenti', 'email', email);
      if (!u || Util.bool(u.eliminato)) throw new CtrlError('NOT_FOUND', 'Utente non trovato');
      var ora = Util.nowIso();
      Db.update('utenti', 'email', email, { eliminato: 'TRUE', eliminato_il: ora, attivo: 'FALSE', aggiornato_il: ora });
      var sessioni = Auth.revokeAll(email);
      var tolte = 0;
      Db.all('assegnazioni').forEach(function (r) {
        if (r.email !== email) return;
        if (r.stato === 'confermata') { Db.update('assegnazioni', 'id', r.id, { stato: 'rimossa', aggiornata_il: ora, aggiornata_da: actor.email }); tolte++; }
        else if (r.stato === 'proposta') Db.update('assegnazioni', 'id', r.id, { stato: 'decaduta', aggiornata_il: ora, aggiornata_da: actor.email });
      });
      // i turni futuri spariscono con l'assegnazione; le giornate già svolte restano nello storico
      Turni.togliFuturi(email, actor.email);
      Storico.log(actor.email, '', 'utenti', 'elimina', email, { ruolo: ruoloDi(u), nome: u.nome }, '');
      Accessi.log(email, 'eliminato', 'ok', '', etichettaRuolo(ruoloDi(u)) + (tolte ? ' · tolto da ' + tolte + ' event' + (tolte === 1 ? 'o' : 'i') : ''), actor.email);
      Staff.ricalcolaSicuro_();
      return { email: email, sessioni_chiuse: sessioni || 0, assegnazioni_tolte: tolte };
    });
  }

  /** Allunga la scadenza di 7 o 30 giorni, dalla data attuale o da oggi se già scaduta. */
  function proroga(actor, p) {
    require_(actor, 'impostazioni');
    var email = Util.normEmail(p && p.email);
    var giorni = Number(p && p.giorni);
    if (giorni !== 7 && giorni !== 30) throw new CtrlError('INVALID', 'Durata non valida');
    return Db.withLock(function () {
      var u = Db.find('utenti', 'email', email);
      if (!u) throw new CtrlError('NOT_FOUND', 'Utente non trovato');
      if (ruoloDi(u) === 'OWNER') throw new CtrlError('INVALID', 'Il proprietario non ha scadenza');
      if (!u.scade_il) throw new CtrlError('INVALID', 'Questo utente non ha una scadenza');
      var oggi = Util.today();
      var base = Util.isDate(u.scade_il) && u.scade_il > oggi ? u.scade_il : oggi;
      var nuova = Util.addDays(base, giorni);
      var prima = u.scade_il;
      Db.update('utenti', 'email', email, { scade_il: nuova, aggiornato_il: Util.nowIso() });
      Storico.log(actor.email, '', 'utenti', 'modifica', email, { scade_il: prima }, { scade_il: nuova });
      Accessi.log(email, 'scadenza', 'ok', '', prima + ' → ' + nuova, actor.email);
      return { email: email, scade_il: nuova };
    });
  }

  return {
    proroga: proroga, scaduto: scaduto, etichettaRuolo: etichettaRuolo,
    byEmail: byEmail, ruoloDi: ruoloDi, perms: perms, can: can, require: require_, publicProfile: publicProfile,
    touchLogin: touchLogin, nomeOwner: nomeOwner_, list: list, save: save, elimina: elimina, extraDi: extraDi, adminEmail: adminEmail, coloreDi: coloreDi, scegliColore: scegliColore
  };
})();

// ===== 12_Settings.js =====
/**
 * CTRL · Impostazioni modificabili dall'admin (liste a tendina, stato sincronizzazione).
 */
var Settings = (function () {
  var LISTE = ['aree', 'provenienze'];

  function getRaw(chiave) {
    var r = Db.find('config', 'chiave', chiave);
    return r ? r.valore : '';
  }

  function setRaw(chiave, valore) {
    var r = Db.find('config', 'chiave', chiave);
    var v = typeof valore === 'string' ? valore : JSON.stringify(valore);
    if (r) Db.update('config', 'chiave', chiave, { valore: v, aggiornato_il: Util.nowIso() });
    else Db.insert('config', { chiave: chiave, valore: v, aggiornato_il: Util.nowIso() });
  }

  function lista(nome) {
    var raw = getRaw('lista_' + nome);
    if (!raw) return LISTE_DEFAULT[nome].slice();
    try { return JSON.parse(raw); } catch (e) { return LISTE_DEFAULT[nome].slice(); }
  }

  function get() {
    return {
      liste: { aree: lista('aree'), provenienze: lista('provenienze') },
      sync: { ultimo: getRaw('sync_ultimo'), esito: getRaw('sync_esito') },
      ambiente: Config.get('ENV', 'prod'),
      versione: CTRL_VERSION
    };
  }

  function saveList(actor, p) {
    Users.require(actor, 'impostazioni');
    var nome = String(p.lista || '');
    if (LISTE.indexOf(nome) < 0) throw new CtrlError('INVALID', 'Lista sconosciuta');
    if (!Array.isArray(p.valori)) throw new CtrlError('INVALID', 'Valori non validi');
    var seen = {};
    var valori = [];
    p.valori.forEach(function (v) {
      var t = Util.text(v, 60);
      var k = t.toLowerCase();
      if (t && !seen[k]) { seen[k] = true; valori.push(t); }
    });
    if (!valori.length) throw new CtrlError('INVALID', 'La lista deve avere almeno un valore');
    if (valori.length > 50) throw new CtrlError('INVALID', 'Massimo 50 valori');
    return Db.withLock(function () {
      var prima = lista(nome);
      setRaw('lista_' + nome, valori);
      Storico.log(actor.email, '', 'impostazioni', 'lista_' + nome, '', prima, valori);
      return { lista: nome, valori: valori };
    });
  }

  return { get: get, lista: lista, saveList: saveList, getRaw: getRaw, setRaw: setRaw };
})();

// ===== 13_Accessi.js =====
/**
 * CTRL · Registro accessi (ACCESS LOG).
 *
 * Solo aggiunta, visibile solo al proprietario. Registra: accessi riusciti, logout, codici errati di utenti
 * esistenti, accessi scaduti o negati, richieste di accesso e loro esito, cambi di ruolo / scadenza / stato,
 * disconnessioni remote. NON registra: codici, token, tentativi di email sconosciute (solo la richiesta esplicita),
 * indirizzo IP (Apps Script non lo espone). Il dispositivo è quello dichiarato dal browser, quindi falsificabile.
 * Le righe oltre 180 giorni si cancellano ogni notte.
 */
var Accessi = (function () {
  var CONSERVA_GIORNI = 180;
  var MAX_RIGHE = 500;

  var CATEGORIE = {
    login: 'accessi', logout: 'accessi',
    codice_errato: 'problemi', codici_esauriti: 'problemi', accesso_scaduto: 'problemi', accesso_negato: 'problemi',
    richiesta: 'richieste', richiesta_approvata: 'richieste', richiesta_rifiutata: 'richieste',
    utente_creato: 'amministrazione', ruolo: 'amministrazione', scadenza: 'amministrazione',
    disattivato: 'amministrazione', riattivato: 'amministrazione', disconnessione: 'amministrazione',
    email_cambiata: 'amministrazione', permessi: 'amministrazione', eliminato: 'amministrazione'
  };
  var FILTRI = ['tutto', 'accessi', 'problemi', 'richieste', 'amministrazione'];

  /** Scrive una riga. Da chiamare dentro Db.withLock. */
  function log(email, evento, esito, dispositivo, dettaglio, attore) {
    Db.insert('accessi', {
      ts: Util.nowIso(), email: Util.normEmail(email), evento: evento, esito: esito || 'ok',
      dispositivo: Util.text(dispositivo, 120), dettaglio: Util.text(dettaglio, 300), attore: Util.normEmail(attore)
    });
  }

  /** Come log, ma con il proprio blocco e senza mai far fallire l'operazione che sta registrando. */
  function logSafe(email, evento, esito, dispositivo, dettaglio, attore) {
    try {
      Db.withLock(function () { log(email, evento, esito, dispositivo, dettaglio, attore); });
    } catch (e) {
      console.error('CTRL log accessi non scritto', evento, e && e.message || e);
    }
  }

  function list(actor, p) {
    Users.require(actor, 'impostazioni');
    p = p || {};
    var filtro = FILTRI.indexOf(p.filtro) >= 0 ? p.filtro : 'tutto';
    var q = Util.text(p.q, 80).toLowerCase();
    var limite = Math.min(Math.max(parseInt(p.limite, 10) || 200, 1), MAX_RIGHE);
    var righe = Db.all('accessi')
      .filter(function (r) { return filtro === 'tutto' || CATEGORIE[r.evento] === filtro; })
      .filter(function (r) {
        return !q || (r.email + ' ' + r.attore + ' ' + r.dettaglio + ' ' + r.evento).toLowerCase().indexOf(q) >= 0;
      })
      .sort(function (a, b) { return a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : b._row - a._row; });
    return {
      totale: righe.length,
      conserva_giorni: CONSERVA_GIORNI,
      righe: righe.slice(0, limite).map(function (r) {
        return {
          ts: r.ts, email: r.email, evento: r.evento, esito: r.esito, dispositivo: r.dispositivo,
          dettaglio: r.dettaglio, attore: r.attore, categoria: CATEGORIE[r.evento] || ''
        };
      })
    };
  }

  /** Cancella le righe oltre la conservazione e le richieste già chiuse da altrettanto tempo. */
  function purge() {
    var cutoff = Utilities.formatDate(new Date(Date.now() - CONSERVA_GIORNI * 86400000), CTRL_TZ, "yyyy-MM-dd'T'HH:mm:ss");
    return Db.withLock(function () {
      var log_ = Db.removeWhere('accessi', function (r) { return r.ts && r.ts < cutoff; });
      var req = Db.removeWhere('richieste_accesso', function (r) { return r.stato !== 'in_attesa' && r.gestita_il && r.gestita_il < cutoff; });
      return { accessi: log_, richieste: req };
    });
  }

  return { log: log, logSafe: logSafe, list: list, purge: purge, CATEGORIE: CATEGORIE };
})();

// ===== 14_Richieste.js =====
/**
 * CTRL · Richieste di accesso.
 *
 * Chi non ha un account può chiedere l'accesso dalla schermata di login. La risposta è sempre identica,
 * esista o no l'email, così nessuno scopre chi ha già un account. Non parte nessuna email alla persona:
 * quando il proprietario approva, la persona entra con il normale codice. Al proprietario arriva al più
 * una email di avviso all'ora, senza testo scritto da chi ha fatto la richiesta.
 * Limite globale: 3 richieste all'ora in totale, per non far riempire la tabella.
 */
var Richieste = (function () {
  var MAX_ALL_ORA = 3;
  var BLOCCO_RIFIUTO_GIORNI = 7;
  var MAX_GIORNI = 365;

  function cache() { return CacheService.getScriptCache(); }

  function crea(p) {
    var email = Util.normEmail(p && p.email);
    if (!Util.isEmail(email)) throw new CtrlError('INVALID', 'Email non valida');
    var nome = Util.text(p.nome, 80);
    var messaggio = Util.text(p.messaggio, 300);

    var c = cache();
    var n = parseInt(c.get('accreq_ora') || '0', 10);
    if (n >= MAX_ALL_ORA) throw new CtrlError('RATE_LIMIT', 'Troppe richieste di accesso. Riprova tra un\'ora.');
    // il contatore sale per ogni chiamata, anche se l'email ha già un account: la risposta non rivela nulla
    c.put('accreq_ora', String(n + 1), 3600);

    var nuova = Db.withLock(function () {
      if (email === Users.adminEmail() || Users.byEmail(email)) return false;
      var blocco = Utilities.formatDate(new Date(Date.now() - BLOCCO_RIFIUTO_GIORNI * 86400000), CTRL_TZ, "yyyy-MM-dd'T'HH:mm:ss");
      var gia = Db.all('richieste_accesso').some(function (r) {
        return r.email === email && (r.stato === 'in_attesa' || (r.stato === 'rifiutata' && r.gestita_il > blocco));
      });
      if (gia) return false;
      Db.insert('richieste_accesso', {
        id: Util.newId('acc'), email: email, nome: nome, messaggio: messaggio, creata_il: Util.nowIso(), stato: 'in_attesa'
      });
      Accessi.log(email, 'richiesta', 'attesa', p.dispositivo, '', '');
      return true;
    });
    if (nuova) avvisaProprietario_();
    return { inviata: true };
  }

  function avvisaProprietario_() {
    var c = cache();
    if (c.get('accreq_mail')) return;
    c.put('accreq_mail', '1', 3600);
    try {
      MailApp.sendEmail({
        to: Users.adminEmail(),
        subject: 'CTRL · nuova richiesta di accesso',
        body: 'C\'è una nuova richiesta di accesso a CTRL.\nApri CTRL > Impostazioni > Richieste di accesso per approvarla o rifiutarla.\n' +
          'Altre richieste nell\'ora successiva non generano altre email.',
        name: 'CTRL'
      });
    } catch (e) {
      console.error('CTRL email di avviso non inviata', e && e.message || e);
    }
  }

  function lista(actor) {
    Users.require(actor, 'impostazioni');
    return Db.all('richieste_accesso')
      .filter(function (r) { return r.stato === 'in_attesa'; })
      .sort(function (a, b) { return a.creata_il < b.creata_il ? 1 : -1; })
      .map(function (r) { return { id: r.id, email: r.email, nome: r.nome, messaggio: r.messaggio, creata_il: r.creata_il }; });
  }

  function gestisci(actor, p) {
    Users.require(actor, 'impostazioni');
    var id = String(p.id || '');
    var azione = p.azione;
    if (azione !== 'approva' && azione !== 'rifiuta') throw new CtrlError('INVALID', 'Azione non valida');
    var req = Db.find('richieste_accesso', 'id', id);
    if (!req) throw new CtrlError('NOT_FOUND', 'Richiesta non trovata');
    if (req.stato !== 'in_attesa') throw new CtrlError('CONFLICT', 'Richiesta già gestita');

    if (azione === 'rifiuta') {
      return Db.withLock(function () {
        var r = Db.find('richieste_accesso', 'id', id);
        if (!r || r.stato !== 'in_attesa') throw new CtrlError('CONFLICT', 'Richiesta già gestita');
        Db.update('richieste_accesso', 'id', id, { stato: 'rifiutata', gestita_il: Util.nowIso(), gestita_da: actor.email });
        Accessi.log(r.email, 'richiesta_rifiutata', 'ko', '', '', actor.email);
        return { stato: 'rifiutata' };
      });
    }

    var ruolo = String(p.ruolo || '').toUpperCase();
    if (RUOLI_ASSEGNABILI.indexOf(ruolo) < 0) throw new CtrlError('INVALID', 'Ruolo non valido');
    var giorni = p.giorni === undefined || p.giorni === null || p.giorni === '' ? 0 : Number(p.giorni);
    if (!isFinite(giorni) || giorni < 0 || giorni > MAX_GIORNI || Math.floor(giorni) !== giorni) throw new CtrlError('INVALID', 'Durata non valida');
    var scade = giorni ? Util.addDays(Util.today(), giorni) : '';

    Users.save(actor, {
      email: req.email, nome: req.nome || req.email.split('@')[0], ruolo: ruolo, scade_il: scade
    });
    return Db.withLock(function () {
      Db.update('richieste_accesso', 'id', id, {
        stato: 'approvata', gestita_il: Util.nowIso(), gestita_da: actor.email, ruolo: ruolo, scade_il: scade
      });
      Accessi.log(req.email, 'richiesta_approvata', 'ok', '', Users.etichettaRuolo(ruolo) + (scade ? ' · fino al ' + scade : ''), actor.email);
      return { stato: 'approvata', email: req.email, ruolo: ruolo, scade_il: scade };
    });
  }

  return { crea: crea, lista: lista, gestisci: gestisci };
})();

// ===== 15_Staff.js =====
/**
 * CTRL · Staff assegnato agli eventi.
 *
 * - Un'assegnazione collega una persona (utente) a un evento. Solo l'OWNER assegna.
 * - Dalle descrizioni del Calendar nascono PROPOSTE: CTRL cerca nel testo il "nome in calendario" di ogni utente
 *   attivo (parola intera, senza maiuscole né accenti). Una proposta non vale nulla finché l'OWNER non la conferma.
 * - Le assegnazioni confermate o manuali non cambiano con la sincronizzazione. Una proposta scartata resta scartata.
 * - Chi non è assegnato vede l'evento ma non i suoi documenti: Production Plan, Material List, file e note.
 *   Per le produzioni con più eventi (festival) basta essere assegnati a uno degli eventi della produzione.
 *
 * stato: proposta · confermata · scartata (non è lui) · rimossa (tolta a mano) · decaduta (il nome non c'è più)
 */
var Staff = (function () {
  var FINESTRA_GIORNI = 30;
  var CONTESTO = 24;

  // ---------- ricerca dei nomi nel testo ----------
  function senzaAccenti(s) {
    var t = String(s || '');
    try { t = t.normalize('NFD'); } catch (e) { /* ambiente senza normalize */ }
    return t.replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  /** Parole del testo con la loro posizione: lettere e cifre latine, accentate comprese. */
  function parole(testo) {
    var out = [], re = /[A-Za-z0-9À-ɏ]+/g, m;
    while ((m = re.exec(testo)) !== null) out.push({ n: senzaAccenti(m[0]), start: m.index, end: m.index + m[0].length });
    return out;
  }

  /** Alias di un utente: "nome in calendario" separato da virgole; se vuoto, il primo nome (almeno 3 lettere). */
  function alias(u) {
    var elenco = String(u.nome_calendario || '').split(/[,;\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!elenco.length) {
      var primo = String(u.nome || '').trim().split(/\s+/)[0];
      if (primo && senzaAccenti(primo).length >= 3) elenco = [primo];
    }
    return elenco.map(function (a) { return parole(a).map(function (w) { return w.n; }); })
      .filter(function (a) { return a.length && a.join('').length >= 2; });
  }

  function cerca(testoParole, aliasUtente) {
    for (var k = 0; k < aliasUtente.length; k++) {
      var a = aliasUtente[k];
      for (var i = 0; i + a.length <= testoParole.length; i++) {
        var ok = true;
        for (var j = 0; j < a.length; j++) if (testoParole[i + j].n !== a[j]) { ok = false; break; }
        if (ok) return { da: testoParole[i].start, a: testoParole[i + a.length - 1].end };
      }
    }
    return null;
  }

  function frammento(testo, da, a) {
    var s = Math.max(0, da - CONTESTO), e = Math.min(testo.length, a + CONTESTO);
    var f = testo.slice(s, e).replace(/\s+/g, ' ');
    var termine = testo.slice(da, a);
    return { trovato: Util.text((s > 0 ? '…' : '') + f + (e < testo.length ? '…' : ''), 160), termine: Util.text(termine, 80) };
  }

  /** Utenti che possono essere assegnati: attivi e non scaduti. */
  function utentiAttivi() {
    return Db.all('utenti').filter(function (u) {
      return !Util.bool(u.eliminato) && (Util.bool(u.attivo) || Util.normEmail(u.email) === Users.adminEmail()) && !Users.scaduto(u);
    });
  }

  function trovaNomi(e, attivi) {
    var out = {};
    var testo = String(e.descrizione || '');
    if (!testo) return out;
    var w = parole(testo);
    attivi.forEach(function (u) {
      var m = cerca(w, alias(u));
      if (m) out[Util.normEmail(u.email)] = frammento(testo, m.da, m.a);
    });
    return out;
  }

  function perEvento() {
    var out = {};
    Db.all('assegnazioni').forEach(function (r) {
      if (!out[r.evento_id]) out[r.evento_id] = {};
      out[r.evento_id][r.email] = r;
    });
    return out;
  }

  /**
   * Ricalcola le proposte di tutti gli eventi attivi recenti o futuri. Da chiamare dentro Db.withLock.
   * Non tocca assegnazioni confermate né proposte scartate.
   */
  function ricalcola_() {
    var da = Util.addDays(Util.today(), -FINESTRA_GIORNI);
    var attivi = utentiAttivi();
    var righe = perEvento();
    var stamp = Util.nowIso();
    var res = { nuove: 0, aggiornate: 0, decadute: 0 };
    Db.all('eventi').forEach(function (e) {
      if (e.stato !== 'attivo' || (e.data_fine || e.data) < da) return;
      var trovati = trovaNomi(e, attivi);
      var esistenti = righe[e.id] || {};
      Object.keys(trovati).forEach(function (email) {
        var t = trovati[email], r = esistenti[email];
        if (!r) {
          Db.insert('assegnazioni', { id: Util.newId('as'), evento_id: e.id, email: email, stato: 'proposta', origine: 'calendario',
            trovato: t.trovato, termine: t.termine, creata_il: stamp, creata_da: 'calendar', aggiornata_il: stamp, aggiornata_da: 'calendar' });
          Storico.log('calendar', e.id, 'staff', 'proposta', email, '', t.termine);
          res.nuove++;
        } else if (r.stato === 'proposta') {
          if (r.trovato !== t.trovato || r.termine !== t.termine) {
            Db.update('assegnazioni', 'id', r.id, { trovato: t.trovato, termine: t.termine, aggiornata_il: stamp, aggiornata_da: 'calendar' });
            res.aggiornate++;
          }
        } else if (r.stato === 'decaduta' || r.stato === 'rimossa') {
          Db.update('assegnazioni', 'id', r.id, { stato: 'proposta', origine: 'calendario', trovato: t.trovato, termine: t.termine,
            aggiornata_il: stamp, aggiornata_da: 'calendar' });
          Storico.log('calendar', e.id, 'staff', 'proposta', email, r.stato, t.termine);
          res.nuove++;
        }
      });
      Object.keys(esistenti).forEach(function (email) {
        var r = esistenti[email];
        if (r.stato === 'proposta' && !trovati[email]) {
          Db.update('assegnazioni', 'id', r.id, { stato: 'decaduta', aggiornata_il: stamp, aggiornata_da: 'calendar' });
          res.decadute++;
        }
      });
    });
    return res;
  }

  /** Come ricalcola_ ma senza mai far fallire l'operazione che lo chiama. Da chiamare dentro Db.withLock. */
  function ricalcolaSicuro_() {
    try { return ricalcola_(); }
    catch (e) { console.error('CTRL proposte staff non aggiornate', e && e.message || e); return null; }
  }

  // ---------- accesso ai documenti ----------
  /**
   * Cosa può vedere un utente: l'OWNER tutto; gli altri gli eventi a cui sono assegnati (confermati)
   * e quelli che condividono la stessa produzione.
   */
  function contesto(user) {
    if (!user || Users.can(user, 'admin')) return { tutto: true, vede: function () { return true; }, consente: function () { return true; }, produzione: function () { return true; } };
    // permesso particolare "vede tutti i documenti": accesso a ogni evento, ma non è l'Owner (niente proposte da confermare)
    var tuttiDoc = Users.can(user, 'vedereTutto');
    var mie = {}, prod = {};
    var eventi = {};
    Db.all('eventi').forEach(function (e) { eventi[e.id] = e; });
    Db.all('assegnazioni').forEach(function (r) {
      if (r.email !== Util.normEmail(user.email) || r.stato !== 'confermata') return;
      mie[r.evento_id] = true;
      var e = eventi[r.evento_id];
      if (e && e.progetto_id) prod[e.progetto_id] = true;
    });
    // chi ha solo lettura (VIEWER) vede soltanto gli eventi a cui è assegnato, passati compresi; Production e Owner tutti.
    // Il permesso "vede i documenti di tutti gli eventi" apre anche l'elenco.
    var limitato = Users.ruoloDi(user) === 'VIEWER' && !tuttiDoc;
    return {
      tutto: false,
      vede: function (e) { return !!(e && (!limitato || mie[e.id])); },
      assegnato: function (eventoId) { return !!mie[eventoId]; },
      consente: function (e) { return !!(e && (tuttiDoc || mie[e.id] || (e.progetto_id && prod[e.progetto_id]))); },
      produzione: function (pid) { return tuttiDoc || !!prod[pid]; }
    };
  }

  var MSG = 'Documenti, file e note sono riservati allo staff assegnato all\'evento';

  function puoAccedere(user, e) { return contesto(user).consente(e); }
  /** Può vedere l'evento (nome, data, luogo)? Il Viewer solo se assegnato. */
  function puoVedere(user, e) { return contesto(user).vede(e); }
  function richiediEvento(user, e) {
    if (!contesto(user).consente(e)) throw new CtrlError('FORBIDDEN', MSG);
  }
  function richiediProduzione(user, pid) {
    if (!contesto(user).produzione(String(pid || ''))) throw new CtrlError('FORBIDDEN', MSG);
  }

  // ---------- vista per le liste di eventi ----------
  function nomeDi(u) {
    if (Util.normEmail(u.email) === Users.adminEmail()) return Users.nomeOwner(u.nome);
    return String(u.nome || '').trim() || String(u.email || '').split('@')[0];
  }

  /** Strumenti per costruire la lista eventi con una sola lettura delle tabelle. */
  function perLista(user) {
    var ctx = contesto(user);
    var owner = ctx.tutto;
    var utenti = {};
    Db.all('utenti').forEach(function (u) { utenti[Util.normEmail(u.email)] = u; });
    var conf = {}, prop = {};
    Db.all('assegnazioni').forEach(function (r) {
      if (r.stato === 'confermata') (conf[r.evento_id] = conf[r.evento_id] || []).push(r);
      else if (r.stato === 'proposta') prop[r.evento_id] = (prop[r.evento_id] || 0) + 1;
    });
    var mia = Util.normEmail(user && user.email);
    return {
      accesso: function (e) { return ctx.consente(e); },
      vede: function (e) { return ctx.vede(e); },
      staff: function (eventoId) {
        return (conf[eventoId] || []).slice().sort(function (a, b) { return a.aggiornata_il < b.aggiornata_il ? -1 : a.aggiornata_il > b.aggiornata_il ? 1 : 0; })
          .map(function (r) {
            var u = utenti[r.email] || { email: r.email, nome: '' };
            return { id: u.id || '', nome: nomeDi(u), colore: Users.coloreDi(u) };
          });
      },
      mio: function (eventoId) { return (conf[eventoId] || []).some(function (r) { return r.email === mia; }); },
      daConfermare: function (eventoId) { return owner ? (prop[eventoId] || 0) : 0; }
    };
  }

  // ---------- azioni dell'OWNER ----------
  function vistaPersona(r, u) {
    u = u || { email: r.email, nome: '', ruolo: 'VIEWER' };
    return { email: r.email, nome: u.nome || r.email, ruolo: Users.ruoloDi(u), colore: Users.coloreDi(u),
      origine: r.origine, trovato: r.trovato, termine: r.termine, stato: r.stato };
  }

  function evento_(id) {
    var e = Events.trova(String(id || ''));
    if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
    return e;
  }

  /** Staff di un evento per la scheda "Staff" (solo OWNER): persone, loro turni per giornata e disponibilità dei candidati. */
  function lista(actor, p) {
    Users.require(actor, 'impostazioni');
    var e = evento_(p && p.evento_id);
    var utenti = {};
    Db.all('utenti').forEach(function (u) { utenti[Util.normEmail(u.email)] = u; });
    var righe = Db.all('assegnazioni').filter(function (r) { return r.evento_id === e.id; })
      .sort(function (a, b) { return a.creata_il < b.creata_il ? -1 : 1; });
    var analisi = Turni.analizza();
    var per = function (stato) {
      return righe.filter(function (r) { return r.stato === stato; }).map(function (r) { return vistaPersona(r, utenti[r.email]); });
    };
    var assegnati = per('confermata');
    var presi = {};
    assegnati.forEach(function (a, i) {
      presi[a.email] = true;
      var riga = righe.filter(function (r) { return r.stato === 'confermata' && r.email === a.email; })[0];
      a.giorni_tutti = !riga || riga.giorni_tutti !== 'FALSE';
      a.turni = Turni.perPersona(e, a.email, analisi);
      a.livello = null;
      a.turni.forEach(function (t) { if (t.livello && (!a.livello || Turni.RANGO[t.livello] > Turni.RANGO[a.livello])) a.livello = t.livello; });
    });
    var liberi = utentiAttivi().filter(function (u) { return !presi[Util.normEmail(u.email)]; });
    var disp = Turni.perCandidati(e, liberi.map(function (u) { return Util.normEmail(u.email); }), analisi.tutti);
    var candidati = liberi
      .map(function (u) {
        var d = disp[Util.normEmail(u.email)] || { livello: null, giorni: [] };
        return { email: u.email, nome: u.nome || u.email, ruolo: Users.ruoloDi(u), colore: Users.coloreDi(u), livello: d.livello, giorni: d.giorni };
      })
      .sort(function (a, b) { return a.nome.toLowerCase() < b.nome.toLowerCase() ? -1 : 1; });
    var giorni = Giorni.attive(e.id).map(function (g, i, tutti) {
      return { id: g.id, n: i + 1, di: tutti.length, data: g.data, ora_inizio: g.ora_inizio, ora_fine: g.ora_fine, dopo_mezzanotte: Giorni.dopoMezzanotte(g.ora_inizio, g.ora_fine) };
    });
    // le proposte dal Calendar si confermano su tutte le giornate: anche per loro si dice se la persona è libera
    var propEmails = righe.filter(function (r) { return r.stato === 'proposta'; }).map(function (r) { return r.email; });
    var dispProp = Turni.perCandidati(e, propEmails, analisi.tutti);
    var proposte = per('proposta').map(function (x) { var d = dispProp[x.email]; x.livello = d ? d.livello : null; return x; });
    return { evento_id: e.id, giorni: giorni, assegnati: assegnati, proposte: proposte, scartate: per('scartata'), candidati: candidati };
  }

  var AZIONI = ['conferma', 'scarta', 'rimuovi', 'ripristina', 'aggiungi', 'giorni'];

  function gestisci(actor, p) {
    Users.require(actor, 'impostazioni');
    p = p || {};
    var azione = String(p.azione || '');
    if (AZIONI.indexOf(azione) < 0) throw new CtrlError('INVALID', 'Azione non valida');
    var email = Util.normEmail(p.email);
    if (!Util.isEmail(email)) throw new CtrlError('INVALID', 'Email non valida');
    var e = evento_(p.evento_id);
    // le giornate scelte si controllano prima di scrivere qualsiasi cosa
    var giorni = Turni.normalizzaGiorni(e, azione === 'aggiungi' || azione === 'conferma' || azione === 'giorni' ? p.giorni : undefined);
    Db.withLock(function () {
      var riga = (perEvento()[e.id] || {})[email] || null;
      var u = Db.find('utenti', 'email', email);
      var stamp = Util.nowIso();
      var scrivi = function (patch, prima) {
        patch.aggiornata_il = stamp; patch.aggiornata_da = actor.email;
        Db.update('assegnazioni', 'id', riga.id, patch);
        Storico.log(actor.email, e.id, 'staff', azione, email, prima, patch.stato);
      };
      if (azione === 'aggiungi') {
        if (!u || !utentiAttivi().some(function (x) { return Util.normEmail(x.email) === email; })) throw new CtrlError('INVALID', 'Utente non attivo');
        if (riga && riga.stato === 'confermata') return;
        if (riga) scrivi({ stato: 'confermata', origine: 'manuale' }, riga.stato);
        else {
          Db.insert('assegnazioni', { id: Util.newId('as'), evento_id: e.id, email: email, stato: 'confermata', origine: 'manuale',
            creata_il: stamp, creata_da: actor.email, aggiornata_il: stamp, aggiornata_da: actor.email, giorni_tutti: 'TRUE' });
          Storico.log(actor.email, e.id, 'staff', 'aggiungi', email, '', 'confermata');
        }
        Turni.imposta_(e, email, giorni, actor.email);
        Storico.log(actor.email, e.id, 'staff', 'giornate', email, '', giorni ? giorni.length + ' giornate' : 'tutte');
        return;
      }
      if (!riga) throw new CtrlError('NOT_FOUND', 'Assegnazione non trovata');
      if (azione === 'giorni') {
        if (riga.stato !== 'confermata') throw new CtrlError('CONFLICT', 'La persona non è assegnata');
        Turni.imposta_(e, email, giorni, actor.email);
        Storico.log(actor.email, e.id, 'staff', 'giornate', email, '', giorni ? giorni.length + ' giornate' : 'tutte');
        return;
      }
      if (azione === 'conferma') {
        if (riga.stato !== 'proposta') throw new CtrlError('CONFLICT', 'La proposta non è più in attesa');
        scrivi({ stato: 'confermata' }, riga.stato);
        Turni.imposta_(e, email, giorni, actor.email);
      } else if (azione === 'scarta') {
        if (riga.stato !== 'proposta') throw new CtrlError('CONFLICT', 'La proposta non è più in attesa');
        scrivi({ stato: 'scartata' }, riga.stato);
      } else if (azione === 'rimuovi') {
        if (riga.stato !== 'confermata') throw new CtrlError('CONFLICT', 'La persona non è assegnata');
        // se veniva dal Calendar si ricorda che non era lei, altrimenti la prossima sync la riproporrebbe
        scrivi({ stato: riga.origine === 'calendario' ? 'scartata' : 'rimossa' }, riga.stato);
        Turni.togli(e.id, email, actor.email);
      } else if (azione === 'ripristina') {
        if (riga.stato !== 'scartata') throw new CtrlError('CONFLICT', 'Niente da ripristinare');
        var trovati = u ? trovaNomi(e, [u]) : {};
        if (!trovati[email]) throw new CtrlError('INVALID', 'Il nome non è più nella descrizione dell\'evento');
        scrivi({ stato: 'proposta', trovato: trovati[email].trovato, termine: trovati[email].termine }, riga.stato);
      }
    });
    // la risposta porta anche l'evento aggiornato: il frontend non deve rileggerlo con una seconda chiamata
    var out = lista(actor, { evento_id: e.id });
    out.evento = Events.get(actor, { id: e.id });
    return out;
  }

  return {
    ricalcola_: ricalcola_, ricalcolaSicuro_: ricalcolaSicuro_, contesto: contesto, puoAccedere: puoAccedere, puoVedere: puoVedere,
    richiediEvento: richiediEvento, richiediProduzione: richiediProduzione, perLista: perLista,
    lista: lista, gestisci: gestisci, alias: alias, nomeDi: nomeDi, MSG: MSG
  };
})();

// ===== 20_Events.js =====
/**
 * CTRL · Eventi.
 *
 * - origine "calendar": titolo, date, orari, luogo, descrizione e colore arrivano dal Google Calendar (che CTRL legge soltanto).
 *   Titolo, luogo, descrizione e date si possono correggere in CTRL (solo Owner): la correzione resta anche dopo la sincronizzazione;
 *   se poi il Calendar cambia quel dato si segnala la differenza e l'Owner sceglie. Gli orari si correggono nelle giornate.
 * - origine "manuale": creati dall'admin, tutti i campi modificabili in CTRL.
 */
var Events = (function () {
  var CAL_FIELDS = ['titolo', 'data', 'data_fine', 'ora_inizio', 'ora_fine', 'luogo', 'descrizione', 'colore'];
  var COLORE_DEFAULT = '#5b6472';
  // dati del Calendar che l'Owner può correggere in CTRL (gli orari si correggono per giornata, il colore non cambia)
  var CORREGGIBILI = ['titolo', 'data', 'data_fine', 'luogo', 'descrizione'];

  /** L'evento esiste ancora sul sito? (un evento "eliminato" resta nel foglio solo come lapide: nessuno lo vede, nessuno lo trova) */
  function esiste(e) { return !!e && e.stato !== 'eliminato'; }
  /** L'evento conta per ciò che si guarda sul sito (sovrapposizioni, disponibilità, totali)? Solo se è attivo. */
  function visibile(e) { return !!e && e.stato === 'attivo'; }
  function trova_(id) {
    var e = Db.find('eventi', 'id', String(id || ''));
    return esiste(e) ? e : null;
  }

  function json_(txt) {
    try { var o = txt ? JSON.parse(txt) : {}; return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (err) { return {}; }
  }
  function vuoto_(o) { return !Object.keys(o).length; }
  function testo_(o) { return vuoto_(o) ? '' : JSON.stringify(o); }

  /**
   * Sincronizzazione di un evento già noto: ritorna le modifiche da scrivere. I campi corretti a mano non si toccano:
   * se il Calendar dice ancora quello che diceva quando li hai corretti non succede nulla, altrimenti si segna la differenza.
   */
  function patchSync(row, f) {
    var patch = {};
    var mod = json_(row.modificati), diff = json_(row.cal_diff);
    var mod0 = testo_(mod), diff0 = testo_(diff);
    CAL_FIELDS.forEach(function (k) {
      var nuovo = f[k] || '';
      if (Object.prototype.hasOwnProperty.call(mod, k)) {
        if (nuovo === (row[k] || '')) { delete mod[k]; delete diff[k]; return; }   // il Calendar ora dice quello che hai scritto tu
        if (nuovo === mod[k]) delete diff[k]; else diff[k] = nuovo;
        return;
      }
      if ((row[k] || '') !== nuovo) patch[k] = f[k];
    });
    if (testo_(mod) !== mod0) patch.modificati = testo_(mod);
    if (testo_(diff) !== diff0) patch.cal_diff = testo_(diff);
    return patch;
  }

  /** Per ogni evento: presenza di contenuti in piano, materiale, scheda (oggi: file allegati). */
  function contaSezioni() {
    var out = {};
    Db.all('allegati').forEach(function (r) {
      if (Util.bool(r.nel_cestino) || Allegati.SEZIONI.indexOf(r.sezione) < 0) return;
      if (!out[r.evento_id]) out[r.evento_id] = { piano: 0, materiale: 0, scheda: 0 };
      out[r.evento_id][r.sezione]++;
    });
    return out;
  }

  function view(e, conteggi, user, st, gi) {
    var c = conteggi[e.id] || { piano: 0, materiale: 0, scheda: 0 };
    var accesso = st.accesso(e);
    var v = {
      id: e.id, origine: e.origine, titolo: e.titolo, data: e.data, data_fine: e.data_fine || e.data,
      ora_inizio: e.ora_inizio, ora_fine: e.ora_fine, luogo: e.luogo, descrizione: e.descrizione,
      colore: e.colore || COLORE_DEFAULT, stato: e.stato, note: accesso ? e.note : '', versione: e.versione,
      aggiornato_il: e.aggiornato_il, aggiornato_da: e.aggiornato_da,
      produzione_id: user && Users.can(user, 'modificare') ? (e.progetto_id || '') : '',   // Plan e Material List solo a chi li può modificare
      // voci da noleggiare nella Material List: come i documenti, solo a chi può vedere l'evento per intero (stato_doc resta com'è)
      stato_doc: { piano: c.piano > 0, materiale: c.materiale > 0, scheda: c.scheda > 0 },
      noleggio_n: accesso ? (parseInt(e.noleggio_n, 10) || 0) : 0,
      staff: st.staff(e.id), mio: st.mio(e.id), accesso: accesso, da_confermare: st.daConfermare(e.id)
    };
    v.giorni = gi.di(e);
    // da quali calendari arriva (coolclub, cantelmo, coolclub+cantelmo); per gli eventi di prima della 0.15 solo CoolClub
    v.fonti = e.origine === 'calendar' ? (e.fonti || (e.cal_key ? 'coolclub' : '')) : '';
    if (user && Users.can(user, 'admin') && e.origine === 'calendar') {
      v.orari_nota = e.orari_nota || '';
      if (e.doppione) {
        var o = trova_(e.doppione);
        if (o && o.stato !== 'archiviato') v.doppione = { id: o.id, titolo: o.titolo, data: o.data };
      }
      var mod = json_(e.modificati), diff = json_(e.cal_diff), corr = {};
      Object.keys(mod).forEach(function (k) { corr[k] = { calendario: mod[k], nuovo: Object.prototype.hasOwnProperty.call(diff, k) ? diff[k] : null }; });
      v.correzioni = corr;
    }
    if (user && Users.can(user, 'admin')) v.conflitti = gi.conflitti(e.id);
    if (user && Users.can(user, 'admin') && e.cartella_id) v.cartella_url = 'https://drive.google.com/drive/folders/' + e.cartella_id;
    return v;
  }

  function list(user, p) {
    var conteggi = contaSezioni();
    var st = Staff.perLista(user);
    var gi = Giorni.perLista(user, st);
    var includiArchiviati = !!(p && p.archiviati);
    return Db.all('eventi')
      .filter(function (e) { return e.stato !== 'eliminato' && e.stato !== 'annullato'; })
      .filter(function (e) { return includiArchiviati || e.stato !== 'archiviato'; })
      .filter(function (e) { return st.vede(e); })
      .map(function (e) { return view(e, conteggi, user, st, gi); })
      .sort(function (a, b) {
        var ka = a.data + (a.ora_inizio || '99:99') + a.titolo;
        var kb = b.data + (b.ora_inizio || '99:99') + b.titolo;
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
  }

  function get(user, p) {
    var e = trova_(p && p.id);
    if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
    var st = Staff.perLista(user);
    // chi non può vedere l'evento riceve la stessa risposta di un evento che non esiste
    if (!st.vede(e)) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
    var out = view(e, contaSezioni(), user, st, Giorni.perLista(user, st));
    // chi non è nello staff vede l'evento ma non file, documenti e note
    out.allegati = out.accesso ? Allegati.perEvento(e.id) : null;
    out.produzione = out.accesso && e.progetto_id && Users.can(user, 'modificare') ? Produzioni.riepilogo(e.progetto_id) : null;
    if (Users.can(user, 'admin')) out.storico = Storico.forEvent(e.id, 30);
    return out;
  }

  function validateFields(p, partial) {
    var f = {};
    if (!partial || 'titolo' in p) {
      f.titolo = Util.text(p.titolo, 200);
      if (!f.titolo) throw new CtrlError('INVALID', 'Il titolo è obbligatorio');
    }
    if (!partial || 'data' in p) {
      if (!Util.isDate(p.data)) throw new CtrlError('INVALID', 'Data non valida');
      f.data = p.data;
    }
    if (!partial || 'data_fine' in p) {
      var df = p.data_fine || p.data || '';
      if (df && !Util.isDate(df)) throw new CtrlError('INVALID', 'Data di fine non valida');
      f.data_fine = df;
    }
    ['ora_inizio', 'ora_fine'].forEach(function (k) {
      if (!partial || k in p) {
        var t = p[k] || '';
        if (t && !Util.isTime(t)) throw new CtrlError('INVALID', 'Orario non valido');
        f[k] = t;
      }
    });
    if (!partial || 'luogo' in p) f.luogo = Util.text(p.luogo, 200);
    if (!partial || 'descrizione' in p) f.descrizione = Util.text(p.descrizione, 5000);
    if (!partial || 'colore' in p) {
      var col = p.colore || COLORE_DEFAULT;
      if (!Util.isColor(col)) throw new CtrlError('INVALID', 'Colore non valido');
      f.colore = col.toLowerCase();
    }
    return f;
  }

  function create(user, p) {
    Users.require(user, 'creareEventi');
    var f = validateFields(p || {}, false);
    if (f.data_fine && f.data_fine < f.data) throw new CtrlError('INVALID', 'La data di fine precede quella di inizio');
    if (!p.conferma_doppione) {
      // stesso giorno e titolo simile a un evento che si vede sul sito: prima si chiede conferma, poi si crea
      var simile = Db.all('eventi').filter(function (o) {
        return visibile(o) && o.data === f.data && CalendarSync.somiglianza(f.titolo, o.titolo) >= 0.4;
      })[0];
      if (simile) throw new CtrlError('DOPPIONE', 'C\'è già un evento simile lo stesso giorno: «' + simile.titolo + '». Crearlo comunque?', { doppione: { id: simile.id, titolo: simile.titolo, data: simile.data } });
    }
    return Db.withLock(function () {
      var now = Util.nowIso();
      f.id = Util.newId('ev');
      f.origine = 'manuale';
      f.stato = 'attivo';
      f.note = '';
      f.creato_il = now; f.creato_da = user.email;
      f.aggiornato_il = now; f.aggiornato_da = user.email;
      f.versione = '1';
      var row = Db.insert('eventi', f);
      Storico.log(user.email, row.id, 'evento', 'crea', row.id, '', { titolo: row.titolo, data: row.data });
      Giorni.riallinea(row, user.email);
      Staff.ricalcolaSicuro_();
      return get(user, { id: row.id });
    });
  }

  function update(user, p) {
    if (!p || !p.id) throw new CtrlError('INVALID', 'Evento mancante');
    var e = trova_(p.id);
    if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
    var patch = {};
    var fieldsChanged = Object.keys(p).filter(function (k) { return CAL_FIELDS.indexOf(k) >= 0; });
    if (fieldsChanged.length) {
      Users.require(user, 'creareEventi');
      var f = validateFields(p, true);
      if (e.origine === 'calendar') {
        if (fieldsChanged.some(function (k) { return CORREGGIBILI.indexOf(k) < 0; })) {
          throw new CtrlError('INVALID', 'Gli orari si correggono nella giornata; il colore arriva dal Google Calendar');
        }
        var mod = json_(e.modificati), diff = json_(e.cal_diff);
        Object.keys(f).forEach(function (k) {
          if ((e[k] || '') === (f[k] || '')) return;   // invariato
          // il valore del Calendar da ricordare: quello nuovo se c'era una differenza da risolvere, altrimenti quello che diceva
          var base = Object.prototype.hasOwnProperty.call(diff, k) ? diff[k]
            : Object.prototype.hasOwnProperty.call(mod, k) ? mod[k] : (e[k] || '');
          delete diff[k];
          if ((f[k] || '') === base) delete mod[k]; else mod[k] = base;
          patch[k] = f[k];
        });
        if (!Object.keys(patch).length) throw new CtrlError('INVALID', 'Nessuna modifica');
        patch.modificati = testo_(mod);
        patch.cal_diff = testo_(diff);
        fieldsChanged = Object.keys(patch).filter(function (k) { return CAL_FIELDS.indexOf(k) >= 0; });
      } else {
        Object.keys(f).forEach(function (k) { patch[k] = f[k]; });
      }
    }
    if ('note' in p) {
      Users.require(user, 'modificare');
      Staff.richiediEvento(user, e);
      patch.note = Util.text(p.note, 5000);
    }
    if (!Object.keys(patch).length) throw new CtrlError('INVALID', 'Nessuna modifica');
    var nextData = patch.data || e.data;
    var nextFine = 'data_fine' in patch ? patch.data_fine : e.data_fine;
    if (nextFine && nextFine < nextData) throw new CtrlError('INVALID', 'La data di fine precede quella di inizio');
    patch.aggiornato_il = Util.nowIso();
    patch.aggiornato_da = user.email;
    return Db.withLock(function () {
      var before = JSON.parse(JSON.stringify(trova_(p.id)));
      var row = Db.update('eventi', 'id', p.id, patch, p.versione);
      var d = Storico.diff(before, row, CAL_FIELDS.concat(['note']));
      if (d.changed) Storico.log(user.email, row.id, 'evento', 'modifica', row.id, d.prima, d.dopo);
      // date o orari cambiati: le giornate (e i turni di chi lavora su tutte) seguono
      if (fieldsChanged.length) { Giorni.riallinea(row, user.email); Turni.riallinea(row, user.email); }
      if (patch.descrizione !== undefined) Staff.ricalcolaSicuro_();
      return get(user, { id: row.id });
    });
  }

  /**
   * Corregge o ripristina i dati del Calendar di un evento. scelta:
   *   "tieni"  → resta il tuo valore e la differenza segnalata si archivia;
   *   "usa"    → torna il valore del Calendar (quello nuovo se c'è una differenza, altrimenti quello di prima).
   * campo: uno solo, oppure tutti i campi corretti se manca.
   */
  function calendario(user, p) {
    Users.require(user, 'creareEventi');
    p = p || {};
    var scelta = String(p.scelta || '');
    if (scelta !== 'tieni' && scelta !== 'usa') throw new CtrlError('INVALID', 'Scelta non valida');
    return Db.withLock(function () {
      var e = trova_(p.id);
      if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
      if (e.origine !== 'calendar') throw new CtrlError('INVALID', 'Evento non proveniente dal Calendar');
      var mod = json_(e.modificati), diff = json_(e.cal_diff);
      var campi = p.campo ? [String(p.campo)] : Object.keys(mod);
      campi.forEach(function (k) { if (CORREGGIBILI.indexOf(k) < 0 || !Object.prototype.hasOwnProperty.call(mod, k)) throw new CtrlError('INVALID', 'Campo non corretto a mano'); });
      var patch = {};
      campi.forEach(function (k) {
        if (scelta === 'usa') {
          patch[k] = Object.prototype.hasOwnProperty.call(diff, k) ? diff[k] : mod[k];
          delete mod[k]; delete diff[k];
        } else if (Object.prototype.hasOwnProperty.call(diff, k)) {
          mod[k] = diff[k]; delete diff[k];   // ora la tua correzione è rispetto al Calendar di adesso
          if (mod[k] === (e[k] || '')) delete mod[k];
        }
      });
      patch.modificati = testo_(mod); patch.cal_diff = testo_(diff);
      patch.aggiornato_il = Util.nowIso(); patch.aggiornato_da = user.email;
      var before = JSON.parse(JSON.stringify(e));
      var row = Db.update('eventi', 'id', e.id, patch);
      var d = Storico.diff(before, row, CAL_FIELDS);
      Storico.log(user.email, row.id, 'evento', scelta === 'usa' ? 'ripristino_calendario' : 'tieni_correzione', row.id, d.prima || '', d.dopo || '');
      if (Object.keys(patch).some(function (k) { return CAL_FIELDS.indexOf(k) >= 0; })) { Giorni.riallinea(row, user.email); Turni.riallinea(row, user.email); }
      if (patch.descrizione !== undefined) Staff.ricalcolaSicuro_();
      return get(user, { id: row.id });
    });
  }

  /* ── due calendari: unire, separare, "sono eventi diversi" (solo Owner) ─────────────────────────── */
  function lista_(txt) { try { var a = txt ? JSON.parse(txt) : []; return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; } }
  function aggiungi_(txt, v) { var a = lista_(txt); if (a.indexOf(v) < 0) a.push(v); return JSON.stringify(a); }
  /** Un evento ha già lavoro dentro (documenti, file, staff, turni, note)? */
  function haContenuti_(e) {
    if (e.progetto_id || e.note) return true;
    if (Db.all('allegati').some(function (a) { return a.evento_id === e.id && !Util.bool(a.nel_cestino); })) return true;
    if (Db.all('assegnazioni').some(function (a) { return a.evento_id === e.id && a.stato === 'confermata'; })) return true;
    return Db.all('turni').some(function (t) { return t.evento_id === e.id && !Util.bool(t.eliminato); });
  }

  /**
   * Unisce due eventi che sono lo stesso nei due calendari (uno solo da CoolClub, l'altro solo da Cantelmo).
   * Resta quello con documenti, file o staff (o, se nessuno ne ha, quello di CoolClub); l'altro si archivia.
   */
  function unisciCalendari(user, p) {
    Users.require(user, 'creareEventi');
    p = p || {};
    var cantelmoAggiunto = false;   // l'evento che resta è quello di CoolClub: Cantelmo vi si aggiunge e le sue correzioni di prima cadono
    var tenuto = Db.withLock(function () {
      var a = trova_(p.id), b = trova_(p.con);
      if (!a || !b) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
      if (a.id === b.id || a.origine !== 'calendar' || b.origine !== 'calendar') throw new CtrlError('INVALID', 'Si uniscono solo due eventi diversi arrivati dal Calendar');
      var cc = a.cal_key && !a.cal_key_cantelmo ? a : b.cal_key && !b.cal_key_cantelmo ? b : null;
      var ct = a.cal_key_cantelmo && !a.cal_key ? a : b.cal_key_cantelmo && !b.cal_key ? b : null;
      if (!cc || !ct || cc === ct) throw new CtrlError('INVALID', 'Si unisce un evento di CoolClub PRODUZIONE con uno di Cantelmo PRODUZIONE');
      var pieno = { cc: haContenuti_(cc), ct: haContenuti_(ct) };
      if (pieno.cc && pieno.ct) throw new CtrlError('INVALID', 'Tutti e due gli eventi hanno già documenti, file, staff o note: archiviane uno a mano.');
      var tieni = pieno.ct ? ct : cc, togli = tieni === cc ? ct : cc;
      cantelmoAggiunto = tieni === cc;
      var stamp = Util.nowIso();
      // unendosi a Cantelmo (fonte più precisa) le correzioni a mano fatte prima lasciano il posto ai suoi dati
      Db.update('eventi', 'id', tieni.id, tieni === cc ? { cal_key_cantelmo: ct.cal_key_cantelmo, doppione: '', modificati: '', cal_diff: '' } : { cal_key: cc.cal_key, doppione: '' });
      Db.update('eventi', 'id', togli.id, { cal_key: '', cal_key_cantelmo: '', doppione: '', stato: 'archiviato', aggiornato_il: stamp, aggiornato_da: user.email });
      Storico.log(user.email, tieni.id, 'evento', 'unito', tieni.id, '', togli.titolo + ' (' + togli.id + ')');
      Storico.log(user.email, togli.id, 'evento', 'archiviato_unito', togli.id, 'attivo', tieni.id);
      return tieni.id;
    });
    CalendarSync.run(user.email);   // i dati dei due calendari si uniscono subito
    if (cantelmoAggiunto) Db.withLock(function () { Giorni.usaCalendarioTutte(tenuto, user.email); Turni.riallinea(trova_(tenuto), user.email); });
    return get(user, { id: tenuto });
  }

  /** Separa un evento unito: torna solo di CoolClub e quello di Cantelmo diventa un evento a sé (e non si riunisce da solo). */
  function separaCalendari(user, p) {
    Users.require(user, 'creareEventi');
    p = p || {};
    Db.withLock(function () {
      var e = trova_(p.id);
      if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
      if (!e.cal_key || !e.cal_key_cantelmo) throw new CtrlError('INVALID', 'L\'evento non arriva da tutti e due i calendari');
      Db.update('eventi', 'id', e.id, { cal_key_cantelmo: '', separati: aggiungi_(e.separati, e.cal_key_cantelmo), fonti: 'coolclub', orari_nota: '' });
      Storico.log(user.email, e.id, 'evento', 'separato', e.id, 'coolclub+cantelmo', 'coolclub');
    });
    CalendarSync.run(user.email);
    return get(user, { id: p.id });
  }

  /** "Sono eventi diversi": il possibile doppione non si segnala più. */
  function diversi(user, p) {
    Users.require(user, 'creareEventi');
    p = p || {};
    return Db.withLock(function () {
      var e = trova_(p.id);
      if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
      if (!e.doppione) return get(user, { id: e.id });
      // tutti i candidati simili dell'altro calendario (non solo quello segnalato): altrimenti il doppione tornerebbe sul secondo
      var altri = Db.all('eventi').filter(function (o) {
        return o.id !== e.id && esiste(o) && o.origine === 'calendar' && o.data === e.data && (o.id === e.doppione ||
          (!!o.cal_key !== !!o.cal_key_cantelmo && !!o.cal_key !== !!e.cal_key && CalendarSync.somiglianza(e.titolo, o.titolo) >= 0.4));
      });
      var sep = e.separati;
      altri.forEach(function (o) {
        sep = aggiungi_(sep, o.id);
        Db.update('eventi', 'id', o.id, { separati: aggiungi_(o.separati, e.id) }, null, true);
      });
      Db.update('eventi', 'id', e.id, { doppione: '', separati: sep }, null, true);
      Storico.log(user.email, e.id, 'evento', 'non_doppione', e.id, '', altri.map(function (o) { return o.id; }).join(','));
      return get(user, { id: e.id });
    });
  }

  function setStato(user, p) {
    Users.require(user, 'cestinare');
    var stato = String(p && p.stato || '');
    if (STATI_EVENTO.indexOf(stato) < 0 || stato === 'eliminato') throw new CtrlError('INVALID', 'Stato non valido');
    return Db.withLock(function () {
      var e = trova_(p.id);
      if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
      var prima = e.stato;
      var row = Db.update('eventi', 'id', p.id, { stato: stato, aggiornato_il: Util.nowIso(), aggiornato_da: user.email }, p.versione);
      Storico.log(user.email, row.id, 'evento', 'stato', row.id, prima, stato);
      return get(user, { id: row.id });
    });
  }

  /**
   * Elimina un evento dal sito (solo Owner). La riga resta nel foglio come lapide, con le chiavi dei calendari, così la sincronizzazione
   * non lo ricrea e non nasce un doppione; non compare più in nessuna vista. Calendar e file su Drive non si toccano.
   */
  function elimina(user, p) {
    Users.require(user, 'cestinare');
    return Db.withLock(function () {
      var e = trova_(p && p.id);
      if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
      var row = Db.update('eventi', 'id', e.id, { stato: 'eliminato', aggiornato_il: Util.nowIso(), aggiornato_da: user.email }, p.versione);
      Storico.log(user.email, row.id, 'evento', 'eliminato', row.id, e.stato, 'eliminato');
      Staff.ricalcolaSicuro_();
      return { id: row.id, eliminato: true };
    });
  }

  return { list: list, get: get, elimina: elimina, esiste: esiste, visibile: visibile, trova: trova_, create: create, update: update, calendario: calendario, patchSync: patchSync,
    unisciCalendari: unisciCalendari, separaCalendari: separaCalendari, diversi: diversi, setStato: setStato, CAL_FIELDS: CAL_FIELDS, COLORE_DEFAULT: COLORE_DEFAULT };
})();

// ===== 21_CalendarSync.js =====
/**
 * CTRL · Sincronizzazione da DUE Google Calendar, entrambi solo in lettura:
 *   - CoolClub PRODUZIONE  (proprietà CALENDAR_ID, chiave dell'evento in eventi.cal_key)
 *   - Cantelmo PRODUZIONE  (proprietà CALENDAR_ID_CANTELMO, chiave in eventi.cal_key_cantelmo; facoltativo)
 *
 * Finestra: da 30 giorni fa a 365 giorni avanti.
 * - Lo stesso evento nei due calendari è UN solo evento CTRL. Alla prima volta che si vede un evento di un calendario lo si
 *   aggancia all'evento dell'altro calendario con stessa data e titolo simile, se l'abbinamento è sicuro e unico; se è incerto
 *   si crea separato e si segnala all'Owner come possibile doppione (Unisci / Sono eventi diversi).
 * - Evento unito: titolo ("Cantelmo: " + titolo), date, orari e descrizione da Cantelmo PRODUZIONE; i campi vuoti da CoolClub
 *   (luogo: se manca anche lì "Officine Cantelmo, Lecce"); colore di CoolClub. Sotto la descrizione Cantelmo resta quella di
 *   CoolClub, dove sono scritti i nomi dello staff (le proposte di staff nascono da lì).
 * - Orari Cantelmo = Load-in / Load-out: Load-in = "load in" (o "conv. tecnico") nella descrizione, altrimenti l'inizio;
 *   Load-out = la fine dell'evento, o "fine" nella descrizione per gli eventi "tutto il giorno". Se l'inizio dell'evento e il
 *   "load in" scritto non coincidono si segnala all'Owner (orari_nota).
 * - I dati corretti a mano in CTRL vincono su entrambi i calendari (Events.patchSync). Eccezione: quando un evento già in CTRL
 *   si unisce per la prima volta a Cantelmo PRODUZIONE, le correzioni fatte prima (dati dell'evento e orari delle giornate)
 *   lasciano il posto ai dati di Cantelmo; quelle fatte dopo l'unione restano.
 * - Un evento sparito da TUTTI i calendari da cui arrivava viene tolto dal sito (stato "eliminato": la riga resta come lapide con le
 *   sue chiavi, così non si ricrea né si duplica). Se ricompare sul Calendar con la stessa chiave e l'aveva tolto la sincronizzazione,
 *   torna attivo; se l'ha eliminato l'Owner dal sito resta eliminato. Se un calendario non si riesce a leggere, o torna vuoto pur avendo
 *   molti eventi attivi (lettura sospetta), i suoi eventi restano come sono e l'errore va nello stato della sincronizzazione.
 * - Cantelmo PRODUZIONE comanda per gli eventi di Cantelmo (0.18.0): un evento di CoolClub PRODUZIONE che riguarda Cantelmo
 *   (titolo che inizia con "Cantelmo" o "Mediateca", oppure luogo con "Cantelmo") entra in CTRL solo se ha il suo corrispondente in
 *   Cantelmo PRODUZIONE; senza, non si crea e si conta tra i "saltati". Un evento che era in Cantelmo PRODUZIONE e ne sparisce
 *   viene tolto dal sito anche se resta in CoolClub PRODUZIONE. Si legge prima Cantelmo, poi CoolClub.
 * - Ciò che è "eliminato" non torna mai più: né dalla sincronizzazione né perché ricompare sul Calendar.
 * - Eventi manuali non vengono mai toccati.
 */
var CalendarSync = (function () {
  var PAST_DAYS = 30;
  var FUTURE_DAYS = 365;
  var LUOGO_CANTELMO = 'Officine Cantelmo, Lecce';
  var SEPARATORE_CC = '— Da CoolClub PRODUZIONE —';
  var SICURO = 0.75;      // somiglianza dei titoli da cui si uniscono da soli
  var DUBBIO = 0.4;       // da qui in su, con stessa data, è lo stesso evento (se il candidato è uno solo) o un possibile doppione (se sono più d'uno)
  var LETTURA_SOSPETTA = 3;   // calendario che torna vuoto con almeno tanti eventi attivi nella finestra: non si toglie nulla

  // Colori evento di Google Calendar (EventColor 1-11). Fonte: palette standard del Calendar.
  var EVENT_COLORS = {
    '1': '#7986cb', '2': '#33b679', '3': '#8e24aa', '4': '#e67c73', '5': '#f6bf26', '6': '#f4511e',
    '7': '#039be5', '8': '#616161', '9': '#3f51b5', '10': '#0b8043', '11': '#d50000'
  };

  function keyOf(ev) {
    var id = ev.getId();
    if (ev.isRecurringEvent && ev.isRecurringEvent()) {
      var start = ev.isAllDayEvent() ? ev.getAllDayStartDate() : ev.getStartTime();
      return id + '@' + Util.fmtDate(start);
    }
    return id;
  }

  function fieldsOf(ev, calColor) {
    var f = {};
    f.titolo = Util.text(ev.getTitle(), 200) || '(senza titolo)';
    if (ev.isAllDayEvent()) {
      f.data = Util.fmtDate(ev.getAllDayStartDate());
      var endEx = Util.fmtDate(ev.getAllDayEndDate());
      var last = Util.addDays(endEx, -1);
      f.data_fine = last < f.data ? f.data : last;
      f.ora_inizio = '';
      f.ora_fine = '';
    } else {
      var s = ev.getStartTime(), e = ev.getEndTime();
      f.data = Util.fmtDate(s);
      f.ora_inizio = Util.fmtTime(s);
      f.ora_fine = Util.fmtTime(e);
      var endDay = Util.fmtDate(e);
      if (f.ora_fine === '00:00' && endDay > f.data) endDay = Util.addDays(endDay, -1);
      f.data_fine = endDay < f.data ? f.data : endDay;
    }
    f.luogo = Util.text(ev.getLocation(), 200);
    f.descrizione = Util.text(Util.stripHtml(ev.getDescription()), 5000);
    var c = String(ev.getColor() || '');
    f.colore = (EVENT_COLORS[c] || (Util.isColor(calColor) ? calColor : Events.COLORE_DEFAULT)).toLowerCase();
    return f;
  }

  /** Un orario scritto nella descrizione dopo una delle etichette ("Load in: 18:00", "[conv. tecnico: 19:00]", "fine: 02:00"). */
  function oraScritta(testo, etichette) {
    for (var i = 0; i < etichette.length; i++) {
      var m = new RegExp(etichette[i] + '\\s*:?\\s*(\\d{1,2})[:.](\\d{2})', 'i').exec(testo || '');
      if (m && +m[1] < 24 && +m[2] < 60) return (m[1].length === 1 ? '0' : '') + m[1] + ':' + m[2];
    }
    return '';
  }
  var LOAD_IN = ['\\bload\\s*-?\\s*in\\b', '\\bconv\\.?\\s*tecnico\\b'];
  var FINE = ['\\bfine\\b'];

  /** Campi di un evento di Cantelmo PRODUZIONE: titolo con "Cantelmo: ", orari = Load-in / Load-out. */
  function fieldsCantelmo(ev, calColor) {
    var f = fieldsOf(ev, calColor);
    var nome = String(ev.getTitle() || '').trim();
    f.titolo = Util.text(/^cantelmo\s*:/i.test(nome) ? nome : 'Cantelmo: ' + (nome || '(senza titolo)'), 200);
    var loadIn = oraScritta(f.descrizione, LOAD_IN);
    var fine = oraScritta(f.descrizione, FINE);
    f.orari_nota = '';
    if (ev.isAllDayEvent()) {
      // un solo giorno con orari scritti nella descrizione: la fine dopo mezzanotte resta la stessa giornata (+1)
      if (loadIn && f.data_fine === f.data) { f.ora_inizio = loadIn; f.ora_fine = fine; }
    } else if (loadIn && loadIn !== f.ora_inizio) {
      f.orari_nota = 'Nel calendario Cantelmo l\'evento inizia alle ' + f.ora_inizio + ', la descrizione dice Load-in ' + loadIn + ': CTRL usa ' + loadIn + '.';
      f.ora_inizio = loadIn;
    }
    return f;
  }

  /** Un evento di CoolClub PRODUZIONE "riguarda Cantelmo": titolo che inizia con Cantelmo o Mediateca, oppure luogo con Cantelmo. */
  function riguardaCantelmo(f) {
    return /^\s*(cantelmo|mediateca)\b/i.test(String(f && f.titolo || '')) || /cantelmo/i.test(String(f && f.luogo || ''));
  }

  /* ── somiglianza dei titoli ─────────────────────────────────────────────────────────────────────── */
  var CODE = { coolclub: 1, cantelmo: 1, standup: 1, stand: 1, up: 1, comedy: 1, by: 1, dj: 1, set: 1, live: 1, concerto: 1, in: 1, e: 1, di: 1, the: 1 };
  function parole(t) {
    var s = String(t || '').toLowerCase()
      .replace(/[àáâä]/g, 'a').replace(/[èéêë]/g, 'e').replace(/[ìíîï]/g, 'i').replace(/[òóôö]/g, 'o').replace(/[ùúûü]/g, 'u');
    s = s.replace(/^\s*[a-z ]{2,20}:\s*/, '');      // prefisso "Cantelmo:", "Mediateca:"…
    s = s.replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]/g, ' ');
    return s.split(/\s+/).filter(function (w) { return w; });
  }
  /** 1 = stesso titolo; 0.9 = uno contiene l'altro e iniziano uguale ("Intima" / "Intima by HOLO"); altrimenti parole in comune. */
  function somiglianza(a, b) {
    var A = parole(a), B = parole(b);
    if (!A.length || !B.length) return 0;
    if (A.join(' ') === B.join(' ')) return 1;
    var sa = {}, sb = {};
    A.forEach(function (w) { sa[w] = 1; }); B.forEach(function (w) { sb[w] = 1; });
    var corta = A.length <= B.length ? A : B, lunga = corta === A ? sb : sa;
    if (A[0] === B[0] && corta.every(function (w) { return lunga[w]; })) return 0.9;
    var utili = function (o) { return Object.keys(o).filter(function (w) { return !CODE[w]; }); };
    var ua = utili(sa), ub = utili(sb);
    var comuni = ua.filter(function (w) { return sb[w]; }).length;
    return comuni / Math.max(ua.length, ub.length, 1);
  }

  function lista_(txt) {
    try { var a = txt ? JSON.parse(txt) : []; return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; }
  }

  /** Legge un calendario; per Cantelmo un errore non ferma la sync di CoolClub. */
  function leggi(calId, from, to, obbligatorio) {
    var cal = calId ? CalendarApp.getCalendarById(calId) : null;
    if (!cal) {
      if (obbligatorio) throw new CtrlError('SERVER', 'Calendario non raggiungibile: controlla CALENDAR_ID e i permessi.');
      return { letto: false, errore: calId ? 'Calendario Cantelmo PRODUZIONE non raggiungibile: controlla l\'accesso.' : 'Calendario Cantelmo PRODUZIONE non configurato.' };
    }
    try {
      return { letto: true, colore: String(cal.getColor() || ''), eventi: cal.getEvents(from, to) };
    } catch (e) {
      if (obbligatorio) throw e;
      return { letto: false, errore: 'Lettura del calendario Cantelmo PRODUZIONE non riuscita: ' + (e && e.message || e) };
    }
  }

  /** Campi finali di un evento CTRL a partire da ciò che dicono i due calendari (uno dei due può mancare). */
  function unisci(cc, ct) {
    if (!ct) { var solo = {}; Events.CAL_FIELDS.forEach(function (k) { solo[k] = cc[k]; }); solo.orari_nota = ''; return solo; }
    var f = {};
    Events.CAL_FIELDS.forEach(function (k) { f[k] = ct[k]; });
    f.orari_nota = ct.orari_nota || '';
    if (!f.luogo) f.luogo = (cc && cc.luogo) || LUOGO_CANTELMO;
    if (cc) {
      f.colore = cc.colore;
      if (cc.descrizione) f.descrizione = Util.text((ct.descrizione ? ct.descrizione + '\n\n' : '') + SEPARATORE_CC + '\n' + cc.descrizione, 5000);
    }
    return f;
  }

  function run(actorEmail) {
    var now = new Date();
    var from = new Date(now.getTime() - PAST_DAYS * 86400000);
    var to = new Date(now.getTime() + FUTURE_DAYS * 86400000);
    var fromIso = Util.fmtDate(from), toIso = Util.fmtDate(to);
    var ccCal = leggi(Config.require('CALENDAR_ID'), from, to, true);
    var ctCal = leggi(Config.get('CALENDAR_ID_CANTELMO', ''), from, to, false);

    // eventi letti (una sola volta ciascuno), con i campi già calcolati
    function prepara(cal, campi) {
      var out = [], visti = {};
      (cal.eventi || []).forEach(function (ev) {
        var key = keyOf(ev);
        if (visti[key]) return;
        visti[key] = true;
        out.push({ key: key, f: campi(ev, cal.colore) });
      });
      return out;
    }
    var ccEv = prepara(ccCal, fieldsOf);
    var ctEv = ctCal.letto ? prepara(ctCal, fieldsCantelmo) : [];

    return Db.withLock(function () {
      var stamp = Util.nowIso();
      var res = { creati: 0, aggiornati: 0, rimossi: 0, riattivati: 0, uniti: 0, saltati: 0, letti: ccEv.length,
        cantelmo: ctCal.letto ? { letti: ctEv.length } : { errore: ctCal.errore } };
      var ccByKey = {}, ctByKey = {};
      ccEv.forEach(function (x) { ccByKey[x.key] = x.f; });
      ctEv.forEach(function (x) { ctByKey[x.key] = x.f; });

      var righe = Db.all('eventi').filter(function (r) { return r.origine === 'calendar'; });
      // lettura sospetta: un calendario vuoto che ha molti eventi attivi nella finestra è quasi certamente un errore, non una pulizia
      function sospetta(campoKey, nLetti) {
        if (nLetti) return false;
        var attivi = righe.filter(function (r) { return r[campoKey] && r.stato === 'attivo' && r.data >= fromIso && r.data <= toIso; }).length;
        return attivi >= LETTURA_SOSPETTA;
      }
      var ccIgnoto = sospetta('cal_key', ccEv.length);
      var ctSospetto = ctCal.letto && sospetta('cal_key_cantelmo', ctEv.length);
      if (ccIgnoto) res.avviso = 'Il calendario CoolClub PRODUZIONE è arrivato vuoto: nessun evento è stato tolto.';
      if (ctSospetto) res.avviso = (res.avviso ? res.avviso + ' ' : '') + 'Il calendario Cantelmo PRODUZIONE è arrivato vuoto: nessun evento è stato tolto.';
      var appenaUnitiCt = {};   // eventi appena uniti a Cantelmo: le vecchie correzioni a mano lasciano il posto ai suoi dati
      var perCc = {}, perCt = {};
      righe.forEach(function (r) { if (r.cal_key) perCc[r.cal_key] = r; if (r.cal_key_cantelmo) perCt[r.cal_key_cantelmo] = r; });

      // titolo con cui confrontare una riga: quello che dice adesso il suo calendario
      function titoloDi(r, lato) {
        var f = lato === 'cc' ? ccByKey[r.cal_key] : ctByKey[r.cal_key_cantelmo];
        return f ? f.titolo : r.titolo;
      }
      /** Righe dell'altro calendario, non ancora unite, nello stesso giorno, con la loro somiglianza (la più alta prima). */
      function candidati(f, key, lato, esclusa) {
        var altro = lato === 'ct' ? 'cc' : 'ct';
        return righe.filter(function (r) {
          if (r === esclusa || r.data !== f.data || r.stato === 'eliminato') return false;
          var haCc = !!r.cal_key, haCt = !!r.cal_key_cantelmo;
          if (altro === 'cc' ? (!haCc || haCt) : (!haCt || haCc)) return false;
          if (key && lista_(r.separati).indexOf(key) >= 0) return false;
          if (esclusa && (lista_(r.separati).indexOf(esclusa.id) >= 0 || lista_(esclusa.separati).indexOf(r.id) >= 0)) return false;
          return true;
        }).map(function (r) { return { r: r, s: somiglianza(f.titolo, titoloDi(r, altro)) }; })
          .filter(function (x) { return x.s >= DUBBIO; })
          .sort(function (a, b) { return b.s - a.s; });
      }

      function crea(lato, key, f) {
        // mai due righe con la stessa chiave del Calendar (anche se una è eliminata: la lapide resta quella)
        var esistente = lato === 'cc' ? perCc[key] : perCt[key];
        if (esistente) return esistente;
        var riga = {
          id: Util.newId('ev'), origine: 'calendar', cal_key: lato === 'cc' ? key : '', cal_key_cantelmo: lato === 'ct' ? key : '',
          stato: 'attivo', note: '', creato_il: stamp, creato_da: 'calendar', aggiornato_il: stamp, aggiornato_da: 'calendar',
          versione: '1', sync_il: stamp, fonti: lato === 'cc' ? 'coolclub' : 'cantelmo', doppione: '', separati: '', orari_nota: ''
        };
        var u = unisci(lato === 'cc' ? f : null, lato === 'ct' ? f : null);
        Object.keys(u).forEach(function (k) { riga[k] = u[k]; });
        var nuovo = Db.insert('eventi', riga);
        righe.push(nuovo);
        if (lato === 'cc') perCc[key] = nuovo; else perCt[key] = nuovo;
        res.creati++;
        return nuovo;
      }

      /** Evento visto per la prima volta: si aggancia all'evento dell'altro calendario se l'abbinamento è sicuro e unico. */
      function primaVolta(lato, key, f, soloAbbinato) {
        // un evento CoolClub che riguarda Cantelmo entra solo con il suo corrispondente in Cantelmo PRODUZIONE (che deve essere letto bene)
        if (soloAbbinato && !cantelmoNoto) { res.saltati++; return; }
        var c = candidati(f, key, lato, null);
        // stesso giorno e un solo candidato abbastanza simile → è lo stesso evento; con più candidati si unisce solo se uno è nettamente il migliore
        var unico = c.length === 1 || (c.length > 1 && c[0].s >= SICURO && c[1].s < SICURO);
        if (unico) {
          var r = c[0].r;
          var patch = lato === 'cc' ? { cal_key: key } : { cal_key_cantelmo: key };
          patch.doppione = '';
          // Cantelmo è la fonte più precisa: quando si aggiunge a un evento CoolClub, le correzioni fatte a mano prima non valgono più
          if (lato === 'ct') { patch.modificati = ''; patch.cal_diff = ''; appenaUnitiCt[r.id] = true; }
          var agg = Db.update('eventi', 'id', r.id, patch, null, true);
          righe[righe.indexOf(r)] = agg;
          if (lato === 'cc') perCc[key] = agg; else perCt[key] = agg;
          Storico.log('calendar', agg.id, 'evento', 'unito', agg.id, '', lato === 'ct' ? 'Cantelmo PRODUZIONE: ' + f.titolo : 'CoolClub PRODUZIONE: ' + f.titolo);
          res.uniti++;
          return;
        }
        if (soloAbbinato) { res.saltati++; return; }
        crea(lato, key, f);   // il possibile doppione si calcola qui sotto, per tutte le righe
      }

      // prima Cantelmo PRODUZIONE (crea i suoi eventi), poi CoolClub: così un evento CoolClub di Cantelmo trova il suo corrispondente
      var cantelmoNoto = ctCal.letto && !ctSospetto;
      ctEv.forEach(function (x) { if (!perCt[x.key]) primaVolta('ct', x.key, x.f); });
      ccEv.forEach(function (x) { if (!perCc[x.key]) primaVolta('cc', x.key, x.f, riguardaCantelmo(x.f)); });

      // aggiornamento di ogni evento del Calendar
      righe.slice().forEach(function (row) {
        var cc = row.cal_key ? ccByKey[row.cal_key] : null;
        var ct = row.cal_key_cantelmo ? ctByKey[row.cal_key_cantelmo] : null;
        // una fonte non letta (o letta vuota in modo sospetto): i suoi dati restano come sono
        var ctIgnoto = !!row.cal_key_cantelmo && (!ctCal.letto || ctSospetto);
        var ccSospetto = !!row.cal_key && ccIgnoto;
        // Cantelmo PRODUZIONE comanda: un evento che era anche lì e non c'è più non serve più, anche se CoolClub PRODUZIONE lo ha ancora
        // (solo se la riga risulta ancora di Cantelmo: la vecchia sincronizzazione staccava l'evento senza togliere la chiave, `fonti` diceva già "coolclub": quelli restano)
        var ctPersa = !!row.cal_key_cantelmo && !ct && !ctIgnoto && /cantelmo/.test(row.fonti || '');
        var presente = (!!cc && !ctPersa) || !!ct || ctIgnoto || ccSospetto;
        if (!presente) {
          if (row.stato !== 'attivo' || row.data < fromIso || row.data > toIso) return;   // fuori finestra o già tolto: resta com'è
          Db.update('eventi', 'id', row.id, { stato: 'eliminato', aggiornato_il: stamp, aggiornato_da: 'calendar', sync_il: stamp });
          Storico.log('calendar', row.id, 'evento', 'eliminato', row.id, 'attivo', 'eliminato');
          res.rimossi++;
          return;
        }
        if (ctIgnoto || ccSospetto) return;
        // tolto dal sito: non torna mai più (né perché l'evento ricompare sul Calendar)
        if (row.stato === 'eliminato') return;
        var f = unisci(cc, ct);
        var patch = Events.patchSync(row, f);   // i dati corretti a mano in CTRL non si toccano
        var fonti = (cc ? 'coolclub' : '') + (cc && ct ? '+' : '') + (ct ? 'cantelmo' : '');
        if ((row.fonti || '') !== fonti) {
          if (row.fonti) Storico.log('calendar', row.id, 'evento', 'fonti', row.id, row.fonti, fonti);
          patch.fonti = fonti;
        }
        if ((row.orari_nota || '') !== f.orari_nota) patch.orari_nota = f.orari_nota;
        var reactivate = row.stato === 'annullato';   // dati vecchi: l'eliminato non si riattiva mai
        if (reactivate) patch.stato = 'attivo';
        var rigaFinale = row;
        if (Object.keys(patch).length) {
          var before = JSON.parse(JSON.stringify(row));
          patch.aggiornato_il = stamp; patch.aggiornato_da = 'calendar'; patch.sync_il = stamp;
          rigaFinale = Db.update('eventi', 'id', row.id, patch);
          righe[righe.indexOf(row)] = rigaFinale;
          var d = Storico.diff(before, rigaFinale, Events.CAL_FIELDS.concat(['stato']));
          if (d.changed) {
            Storico.log('calendar', row.id, 'evento', reactivate ? 'riattivato' : 'sync', row.id, d.prima, d.dopo);
            if (reactivate) res.riattivati++; else res.aggiornati++;
          }
        }
        // giornate e turni seguono date e orari (gli orari corretti a mano restano, con la segnalazione)
        if (Giorni.riallinea(rigaFinale, 'calendar')) res.giornate = (res.giornate || 0) + 1;
        if (appenaUnitiCt[row.id]) Giorni.usaCalendarioTutte(row.id, 'calendar');
        Turni.riallinea(rigaFinale, 'calendar');
      });

      // possibili doppioni: eventi arrivati da un solo calendario che somigliano a uno dell'altro nello stesso giorno
      var dubbi = 0;
      righe.forEach(function (row) {
        var unico = !!row.cal_key !== !!row.cal_key_cantelmo;
        var dop = '';
        if (unico && row.stato === 'attivo' && row.cal_key_cantelmo) {
          var c = candidati({ data: row.data, titolo: titoloDi(row, 'ct') }, row.cal_key_cantelmo, 'ct', row)
            .filter(function (x) { return x.r.stato !== 'archiviato'; });
          if (c.length) dop = c[0].r.id;
        }
        if (dop) dubbi++;
        if ((row.doppione || '') !== dop) Db.update('eventi', 'id', row.id, { doppione: dop }, null, true);
      });
      if (dubbi) res.doppioni = dubbi;

      // le descrizioni cambiate possono nominare persone dello staff: nascono (o decadono) le proposte
      var prop = Staff.ricalcolaSicuro_();
      if (prop) res.proposte = prop.nuove;

      Settings.setRaw('sync_ultimo', stamp);
      Settings.setRaw('sync_esito', res);
      if (actorEmail) Storico.log(actorEmail, '', 'sync', 'manuale', '', '', res);
      return res;
    });
  }

  return { run: run, riguardaCantelmo: riguardaCantelmo, EVENT_COLORS: EVENT_COLORS, somiglianza: somiglianza, oraScritta: oraScritta, SEPARATORE_CC: SEPARATORE_CC, LUOGO_CANTELMO: LUOGO_CANTELMO };
})();

// ===== 22_Allegati.js =====
/**
 * CTRL · File allegati a un evento (rider, PdP già pronti, foto), salvati su Drive
 * nella cartella dell'evento e raggruppati per sezione: piano, materiale, scheda.
 *
 * Righe e testo libero della Fase 2 sono stati sostituiti dalla scheda di produzione
 * (23_Produzioni.js); restano solo i file.
 */
var Allegati = (function () {
  var SEZIONI = ['piano', 'materiale', 'scheda'];
  var MAX_BYTE = 20 * 1024 * 1024; // limite prudente per Apps Script (corpo della richiesta in base64)

  function sezione(s) {
    if (SEZIONI.indexOf(s) < 0) throw new CtrlError('INVALID', 'Sezione sconosciuta');
    return s;
  }

  function evento(id) {
    var e = Events.trova(id);
    if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
    return e;
  }

  function lista(eventoId, sez) {
    return Db.all('allegati')
      .filter(function (r) { return r.evento_id === eventoId && r.sezione === sez && !Util.bool(r.nel_cestino); })
      .sort(function (a, b) { return a.caricato_il < b.caricato_il ? -1 : 1; })
      .map(function (r) {
        return { id: r.id, nome: r.nome, mime: r.mime, byte: parseInt(r.byte, 10) || 0, caricato_da: r.caricato_da, caricato_il: r.caricato_il };
      });
  }

  /** File dell'evento per sezione (inclusi nella risposta di eventi.get). */
  function perEvento(eventoId) {
    var out = {};
    SEZIONI.forEach(function (s) { out[s] = lista(eventoId, s); });
    return out;
  }

  function nomeCartella(e) {
    var t = String(e.titolo || 'Evento').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    return e.data + ' · ' + t;
  }

  /** Cartella Drive dell'evento, creata al primo caricamento. Da chiamare dentro Db.withLock. */
  function cartella(e) {
    if (e.cartella_id) {
      try { return DriveApp.getFolderById(e.cartella_id); } catch (err) { /* cartella rimossa: se ne crea una nuova */ }
    }
    var padre = DriveApp.getFolderById(Config.require('EVENTI_ID'));
    var f = padre.createFolder(nomeCartella(e));
    Db.update('eventi', 'id', e.id, { cartella_id: f.getId() }, null, true);
    return f;
  }

  function carica(user, p) {
    Users.require(user, 'caricare');
    p = p || {};
    sezione(p.sezione);
    var nome = Util.text(p.nome, 150).replace(/[\\/]+/g, '-');
    if (!nome) throw new CtrlError('INVALID', 'Nome del file mancante');
    if (typeof p.dati !== 'string' || !p.dati) throw new CtrlError('INVALID', 'File vuoto');
    if (p.dati.length > Math.ceil(MAX_BYTE / 3) * 4 + 4) throw new CtrlError('TOO_LARGE', 'File troppo grande (massimo 20 MB)');
    var mime = /^[\w.+-]+\/[\w.+-]+$/.test(String(p.mime || '')) ? String(p.mime) : 'application/octet-stream';
    var bytes;
    try { bytes = Utilities.base64Decode(p.dati); } catch (err) { throw new CtrlError('INVALID', 'File non leggibile'); }
    if (!bytes.length) throw new CtrlError('INVALID', 'File vuoto');
    if (bytes.length > MAX_BYTE) throw new CtrlError('TOO_LARGE', 'File troppo grande (massimo 20 MB)');

    return Db.withLock(function () {
      var e = evento(p.evento_id);
      Staff.richiediEvento(user, e);
      var file = cartella(e).createFile(Utilities.newBlob(bytes, mime, nome));
      var row = Db.insert('allegati', {
        id: Util.newId('al'), evento_id: e.id, sezione: p.sezione, drive_id: file.getId(), nome: nome, mime: mime,
        byte: String(bytes.length), caricato_da: user.email, caricato_il: Util.nowIso(), nel_cestino: 'FALSE'
      });
      Storico.log(user.email, e.id, p.sezione, 'allegato', row.id, '', nome);
      return { sezione: p.sezione, allegati: lista(e.id, p.sezione) };
    });
  }

  function trovaAllegato(id) {
    var a = Db.find('allegati', 'id', id);
    if (!a || Util.bool(a.nel_cestino)) throw new CtrlError('NOT_FOUND', 'File non trovato');
    return a;
  }

  function scarica(user, p) {
    var a = trovaAllegato(p && p.id);
    Staff.richiediEvento(user, evento(a.evento_id));
    var file;
    try { file = DriveApp.getFileById(a.drive_id); } catch (err) { throw new CtrlError('NOT_FOUND', 'Il file non è più su Drive'); }
    if (file.isTrashed && file.isTrashed()) throw new CtrlError('NOT_FOUND', 'Il file è nel cestino di Drive');
    return { nome: a.nome, mime: a.mime, dati: Utilities.base64Encode(file.getBlob().getBytes()) };
  }

  /** Sposta il file nel cestino di Drive (recuperabile per 30 giorni). Admin o chi l'ha caricato. */
  function elimina(user, p) {
    Users.require(user, 'caricare');
    return Db.withLock(function () {
      var a = trovaAllegato(p && p.id);
      Staff.richiediEvento(user, evento(a.evento_id));
      if (!Users.can(user, 'admin') && a.caricato_da !== user.email) {
        throw new CtrlError('FORBIDDEN', 'Puoi togliere solo i file che hai caricato tu');
      }
      try { DriveApp.getFileById(a.drive_id).setTrashed(true); } catch (err) { /* già rimosso da Drive */ }
      Db.update('allegati', 'id', a.id, { nel_cestino: 'TRUE' });
      Storico.log(user.email, a.evento_id, a.sezione, 'allegato_tolto', a.id, a.nome, '');
      return { sezione: a.sezione, allegati: lista(a.evento_id, a.sezione) };
    });
  }

  /**
   * PDF generato da CTRL (Production Plan / Material List): sostituisce quello precedente dello stesso tipo
   * nella sezione dell'evento. Il vecchio finisce nel cestino di Drive (recuperabile 30 giorni).
   * Da chiamare dentro Db.withLock.
   */
  function sostituisciPdf(user, e, sez, prefisso, nome, bytes) {
    sezione(sez);
    Db.all('allegati').forEach(function (r) {
      if (r.evento_id !== e.id || r.sezione !== sez || Util.bool(r.nel_cestino)) return;
      if (r.mime !== 'application/pdf' || String(r.nome).indexOf(prefisso) !== 0) return;
      try { DriveApp.getFileById(r.drive_id).setTrashed(true); } catch (err) { /* già rimosso da Drive */ }
      Db.update('allegati', 'id', r.id, { nel_cestino: 'TRUE' });
      Storico.log(user.email, e.id, sez, 'allegato_sostituito', r.id, r.nome, nome);
    });
    var file = cartella(e).createFile(Utilities.newBlob(bytes, 'application/pdf', nome));
    var row = Db.insert('allegati', {
      id: Util.newId('al'), evento_id: e.id, sezione: sez, drive_id: file.getId(), nome: nome, mime: 'application/pdf',
      byte: String(bytes.length), caricato_da: user.email, caricato_il: Util.nowIso(), nel_cestino: 'FALSE'
    });
    Storico.log(user.email, e.id, sez, 'allegato', row.id, '', nome);
    return row;
  }

  return { SEZIONI: SEZIONI, MAX_BYTE: MAX_BYTE, perEvento: perEvento, carica: carica, scarica: scarica, elimina: elimina,
    sostituisciPdf: sostituisciPdf };
})();

// ===== 23_Produzioni.js =====
/**
 * CTRL · Produzione = contenitore dei documenti operativi (Production Plan e Material List).
 *
 * Una produzione (tabella "progetti") raggruppa uno o più eventi del Calendar (eventi.progetto_id):
 * un concerto ha un evento, un festival ne ha molti che condividono gli stessi documenti.
 * Si crea da sola la prima volta che si apre un documento (assicura).
 */
var Produzioni = (function () {
  function vivo(r) { return r && !Util.bool(r.eliminato); }
  function trova(id) {
    var r = Db.find('progetti', 'id', String(id || ''));
    return vivo(r) ? r : null;
  }
  function evento(id) {
    var e = Events.trova(String(id || ''));
    if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
    return e;
  }
  function eventiDi(pid) {
    return Db.all('eventi').filter(function (e) { return e.progetto_id === pid && Events.esiste(e); })
      .sort(function (a, b) { return String(a.data).localeCompare(String(b.data)); });
  }

  function aggiornaDate(pid) {
    var ev = eventiDi(pid);
    var patch = { data: ev.length ? ev[0].data : '', data_fine: ev.reduce(function (m, e) { var f = e.data_fine || e.data; return f > m ? f : m; }, '') };
    var p = trova(pid);
    if (patch.data !== (p.data || '') || patch.data_fine !== (p.data_fine || '')) Db.update('progetti', 'id', pid, patch, null, true);
  }

  /** Riepilogo per il dettaglio evento: eventi della produzione e documenti già scritti. */
  function riepilogo(pid) {
    var p = trova(pid);
    if (!p) return null;
    return {
      id: p.id, nome: p.nome, tipo: p.tipo || 'evento',
      eventi: eventiDi(pid).map(function (e) { return { id: e.id, titolo: e.titolo, data: e.data }; }),
      documenti: Documenti.riepilogo(pid)
    };
  }

  /** Restituisce la produzione di un evento, creandola se manca. */
  function assicura(user, p) {
    Users.require(user, 'modificare');
    return Db.withLock(function () {
      var e = evento(p && p.evento_id);
      Staff.richiediEvento(user, e);
      if (trova(e.progetto_id)) return riepilogo(e.progetto_id);
      var now = Util.nowIso(), pid = Util.newId('pr');
      Db.insert('progetti', { id: pid, nome: Util.text(e.titolo, 120) || 'Produzione', tipo: 'evento', stato: 'attivo',
        creato_il: now, creato_da: user.email, aggiornato_il: now, aggiornato_da: user.email, versione: '1', eliminato: 'FALSE', note: '' });
      Db.update('eventi', 'id', e.id, { progetto_id: pid }, null, true);
      aggiornaDate(pid);
      Storico.log(user.email, e.id, 'produzione', 'crea', pid, '', { nome: e.titolo });
      return riepilogo(pid);
    });
  }

  /** Mette un altro evento nella stessa produzione (festival): condivide Plan e Material List. */
  function collega(user, p) {
    Users.require(user, 'modificare');
    return Db.withLock(function () {
      var pr = trova(p && p.id);
      if (!pr) throw new CtrlError('NOT_FOUND', 'Scheda di produzione non trovata');
      var e = evento(p && p.evento_id);
      Staff.richiediProduzione(user, pr.id);
      Staff.richiediEvento(user, e);
      if (e.progetto_id === pr.id) return riepilogo(pr.id);
      if (trova(e.progetto_id)) throw new CtrlError('INVALID', 'Questo evento fa già parte di un\'altra scheda di produzione');
      Db.update('eventi', 'id', e.id, { progetto_id: pr.id, noleggio_n: String(Documenti.noleggioDi(pr.id)) }, null, true);
      Db.update('progetti', 'id', pr.id, { tipo: 'festival', aggiornato_il: Util.nowIso(), aggiornato_da: user.email });
      aggiornaDate(pr.id);
      Storico.log(user.email, e.id, 'produzione', 'collega', pr.id, '', { evento: e.titolo });
      return riepilogo(pr.id);
    });
  }

  function scollega(user, p) {
    Users.require(user, 'modificare');
    return Db.withLock(function () {
      var pr = trova(p && p.id);
      if (!pr) throw new CtrlError('NOT_FOUND', 'Scheda di produzione non trovata');
      var e = evento(p && p.evento_id);
      Staff.richiediProduzione(user, pr.id);
      if (e.progetto_id !== pr.id) throw new CtrlError('NOT_FOUND', 'Evento non collegato a questa scheda');
      if (eventiDi(pr.id).length <= 1) throw new CtrlError('INVALID', 'Una scheda di produzione deve avere almeno un evento');
      Db.update('eventi', 'id', e.id, { progetto_id: '', noleggio_n: '0' }, null, true);
      aggiornaDate(pr.id);
      Storico.log(user.email, e.id, 'produzione', 'scollega', pr.id, { evento: e.titolo }, '');
      return riepilogo(pr.id);
    });
  }

  return { riepilogo: riepilogo, assicura: assicura, collega: collega, scollega: scollega };
})();

// ===== 24_Documenti.js =====
/**
 * CTRL · Documenti operativi di una produzione: Production Plan ("plan") e Material List ("materiali").
 *
 * Ogni documento è un JSON salvato per intero (spezzato in parti da 30.000 caratteri, limite delle celle).
 * Salvataggio ottimistico: il client manda la versione che ha letto; se nel frattempo è cambiata,
 * la risposta è { conflitto: true, versione, dati } (non un errore) e il client unisce le modifiche per riga.
 */
var Documenti = (function () {
  var TIPI = ['plan', 'materiali'];
  var PARTE = 30000;
  var MAX_CARATTERI = 600000;
  var CATALOGO_ATTIVITA = ['Load-in', 'Setup', 'Stage Setup', 'Backline Setup', 'Line Check', 'Soundcheck', 'Rehearsal', 'Doors Open',
    'Show Start', 'Show End', 'Changeover', 'Break', 'Lunch', 'Dinner', 'Catering', 'Load-out', 'Strike', 'Travel', 'Transfer'];

  function vivo(r) { return r && !Util.bool(r.eliminato); }
  function tipoValido(t) {
    if (TIPI.indexOf(t) < 0) throw new CtrlError('INVALID', 'Tipo di documento non valido');
    return t;
  }
  function produzione(id) {
    var p = Db.find('progetti', 'id', String(id || ''));
    if (!vivo(p)) throw new CtrlError('NOT_FOUND', 'Scheda di produzione non trovata');
    return p;
  }
  function trovaDoc(pid, tipo) {
    return Db.all('documenti').filter(function (d) { return d.progetto_id === pid && d.tipo === tipo && vivo(d); })[0] || null;
  }
  function leggi(doc) {
    var n = parseInt(doc.parti, 10) || 0;
    var parti = Db.all('documenti_parti').filter(function (r) { return r.documento_id === doc.id; })
      .sort(function (a, b) { return a.n - b.n; }).slice(0, n);
    try { return JSON.parse(parti.map(function (r) { return r.testo; }).join('')); } catch (e) { return null; }
  }

  // ---------- pulizia dei dati in arrivo ----------
  function t(v, max) { return Util.text(v, max); }
  function idv(v, i, pre) { var s = String(v || '').replace(/[^\w-]/g, '').slice(0, 40); return s || pre + '_' + i; }
  function lista(v, max) { return Array.isArray(v) ? v.slice(0, max) : []; }

  function pulisciPlan(d) {
    d = d || {};
    return {
      lingua: d.lingua === 'it' ? 'it' : 'en',
      crew: lista(d.crew, 100).map(function (r, i) {
        r = r || {};
        return { id: idv(r.id, i, 'c'), nome: t(r.nome, 80), ruolo: t(r.ruolo, 80), telefono: t(r.telefono, 30), email: t(r.email, 120) };
      }),
      giorni: lista(d.giorni, 31).map(function (g, gi) {
        g = g || {};
        return {
          id: idv(g.id, gi, 'g'), data: Util.isDate(g.data) ? g.data : '',
          righe: lista(g.righe, 400).map(function (r, i) {
            r = r || {};
            return { id: idv(r.id, i, 'r'), sez: t(r.sez, 40), ora: t(r.ora, 20), att: t(r.att, 120), loc: t(r.loc, 80), note: t(r.note, 600) };
          })
        };
      })
    };
  }
  /**
   * Material List. Le sezioni sono le location; in più c'è al massimo UNA sezione speciale "Noleggio" (noleggio: true), sempre in fondo,
   * con il nome fisso: ogni riga ha anche `fornitore` ("da chi" si noleggia). Documenti senza noleggio restano identici a prima.
   */
  function pulisciMateriali(d) {
    d = d || {};
    var trovato = false;
    var sezioni = lista(d.sezioni, 100).map(function (s, si) {
      s = s || {};
      var noleggio = !trovato && (s.noleggio === true || s.noleggio === 'true' || s.noleggio === '1' || s.noleggio === 1);
      if (noleggio) trovato = true;
      var out = {
        id: idv(s.id, si, 's'), nome: noleggio ? NOME_NOLEGGIO : t(s.nome, 80),
        righe: lista(s.righe, 500).map(function (r, i) {
          r = r || {};
          // preso: spunta della modalità Ritiro ('1' = già ritirato), salvata col documento ma assente dal PDF
          var riga = { id: idv(r.id, i, 'm'), voce: t(r.voce, 120), qta: t(r.qta, 12), unita: t(r.unita, 20), note: t(r.note, 300), preso: Util.bool(r.preso) ? '1' : '' };
          if (noleggio) riga.fornitore = t(r.fornitore, 80);
          return riga;
        })
      };
      if (noleggio) out.noleggio = true;
      return out;
    });
    // il noleggio sta sempre in fondo
    var nol = sezioni.filter(function (s) { return s.noleggio; });
    return { sezioni: sezioni.filter(function (s) { return !s.noleggio; }).concat(nol) };
  }
  var NOME_NOLEGGIO = 'Noleggio';
  /** Quante voci ha il Noleggio di una Material List (righe con una voce scritta). */
  function contaNoleggio(d) {
    var n = 0;
    ((d && d.sezioni) || []).forEach(function (s) { if (s.noleggio) s.righe.forEach(function (r) { if (r.voce) n++; }); });
    return n;
  }
  function pulisci(tipo, d) { return tipo === 'plan' ? pulisciPlan(d) : pulisciMateriali(d); }

  // ---------- suggerimenti dai documenti già scritti ----------
  function suggerimenti(tipo, escludiDoc) {
    var docs = Db.all('documenti').filter(function (d) { return d.tipo === tipo && vivo(d) && d.id !== escludiDoc; })
      .sort(function (a, b) { return String(b.aggiornato_il).localeCompare(String(a.aggiornato_il)); }).slice(0, 40);
    var visti = {}, out = [];
    docs.forEach(function (doc) {
      var j = leggi(doc);
      if (!j) return;
      if (tipo === 'plan') {
        j.crew.forEach(function (c) {
          var k = c.nome.toLowerCase();
          if (!k || visti[k]) return;
          visti[k] = true;
          out.push({ nome: c.nome, ruolo: c.ruolo, telefono: c.telefono, email: c.email });
        });
      } else {
        j.sezioni.forEach(function (s) {
          s.righe.forEach(function (r) {
            var k = r.voce.toLowerCase();
            if (!k || visti[k]) return;
            visti[k] = true;
            out.push({ voce: r.voce, unita: r.unita, note: r.note });
          });
        });
      }
    });
    return out.slice(0, 500);
  }

  function intestazione(pid) {
    var eventi = Db.all('eventi').filter(function (e) { return e.progetto_id === pid && Events.esiste(e); })
      .sort(function (a, b) { return String(a.data).localeCompare(String(b.data)); });
    return eventi.map(function (e) {
      return { id: e.id, titolo: e.titolo, data: e.data, data_fine: e.data_fine || e.data, ora_inizio: e.ora_inizio, luogo: e.luogo };
    });
  }

  /** Fornitori già scritti nei Noleggi degli altri documenti (i più recenti per primi, senza ripetizioni). */
  function fornitori(escludiDoc) {
    var visti = {}, out = [];
    Db.all('documenti').filter(function (d) { return d.tipo === 'materiali' && vivo(d) && d.id !== escludiDoc; })
      .sort(function (a, b) { return String(b.aggiornato_il).localeCompare(String(a.aggiornato_il)); }).slice(0, 40)
      .forEach(function (doc) {
        var j = leggi(doc);
        if (!j) return;
        j.sezioni.forEach(function (s) {
          if (!s.noleggio) return;
          s.righe.forEach(function (r) {
            var k = (r.fornitore || '').toLowerCase();
            if (!k || visti[k]) return;
            visti[k] = true;
            out.push(r.fornitore);
          });
        });
      });
    return out.slice(0, 200);
  }

  function vista(user, p, tipo, doc, dati) {
    return {
      produzione: { id: p.id, nome: p.nome, tipo: p.tipo || 'evento' },
      eventi: intestazione(p.id),
      tipo: tipo,
      versione: doc ? String(doc.versione) : '0',
      dati: dati,
      aggiornato_il: doc ? doc.aggiornato_il : '',
      aggiornato_da: doc ? doc.aggiornato_da : '',
      permessi: { modificare: Users.can(user, 'modificare') },
      catalogo_attivita: tipo === 'plan' ? CATALOGO_ATTIVITA.slice() : undefined,
      suggerimenti: suggerimenti(tipo, doc && doc.id),
      fornitori: tipo === 'materiali' ? fornitori(doc && doc.id) : undefined
    };
  }

  function get(user, p) {
    // Production Plan e Material List si aprono solo a chi li può modificare; gli altri leggono i file allegati
    Users.require(user, 'modificare');
    var tipo = tipoValido(p && p.tipo), pr = produzione(p && p.produzione_id);
    Staff.richiediProduzione(user, pr.id);
    var doc = trovaDoc(pr.id, tipo);
    return vista(user, pr, tipo, doc, doc ? leggi(doc) : null);
  }

  function scrivi(doc, testo) {
    var pezzi = [];
    for (var i = 0; i < testo.length; i += PARTE) pezzi.push(testo.slice(i, i + PARTE));
    var esist = Db.all('documenti_parti').filter(function (r) { return r.documento_id === doc.id; });
    var vecchie = {};
    esist.forEach(function (r) { vecchie[r.n] = r; });
    pezzi.forEach(function (txt, n) {
      if (vecchie[n]) Db.update('documenti_parti', 'id', vecchie[n].id, { testo: txt }, null, true);
      else Db.insert('documenti_parti', { id: doc.id + '_' + n, documento_id: doc.id, n: String(n), testo: txt });
    });
    return pezzi.length;
  }

  /** Scrive in ogni evento della produzione quante voci ha il Noleggio: l'icona in elenco la legge da lì, senza aprire i documenti. */
  function aggiornaNoleggio(pid, n) {
    Db.all('eventi').filter(function (e) { return e.progetto_id === pid && Events.esiste(e) && String(e.noleggio_n || '0') !== String(n); })
      .forEach(function (e) { Db.update('eventi', 'id', e.id, { noleggio_n: String(n) }, null, true); });
  }
  /** Voci di noleggio della Material List di una produzione (0 se non c'è). */
  function noleggioDi(pid) {
    var doc = trovaDoc(pid, 'materiali');
    return doc ? contaNoleggio(leggi(doc)) : 0;
  }

  function salva(user, p) {
    Users.require(user, 'modificare');
    var tipo = tipoValido(p && p.tipo);
    var pr = produzione(p && p.produzione_id);
    Staff.richiediProduzione(user, pr.id);
    var dati = pulisci(tipo, p && p.dati);
    var testo = JSON.stringify(dati);
    if (testo.length > MAX_CARATTERI) throw new CtrlError('INVALID', 'Documento troppo grande');
    return Db.withLock(function () {
      var doc = trovaDoc(pr.id, tipo);
      var attuale = doc ? String(doc.versione) : '0';
      if (String(p.versione || '0') !== attuale) {
        var out = vista(user, pr, tipo, doc, doc ? leggi(doc) : null);
        out.conflitto = true;
        return out;
      }
      var now = Util.nowIso(), nuova = String((parseInt(attuale, 10) || 0) + 1);
      if (!doc) {
        doc = Db.insert('documenti', { id: Util.newId('doc'), progetto_id: pr.id, tipo: tipo, versione: '0', parti: '0',
          creato_il: now, creato_da: user.email, aggiornato_il: now, aggiornato_da: user.email, eliminato: 'FALSE' });
      }
      var n = scrivi(doc, testo);
      Db.update('documenti', 'id', doc.id, { versione: nuova, parti: String(n), aggiornato_il: now, aggiornato_da: user.email }, null, true);
      if (tipo === 'materiali') aggiornaNoleggio(pr.id, contaNoleggio(dati));
      var ev = intestazione(pr.id)[0];
      Storico.log(user.email, ev ? ev.id : '', 'documento', 'salva', doc.id, '', { tipo: tipo, versione: nuova, caratteri: testo.length });
      return { conflitto: false, versione: nuova, aggiornato_il: now, aggiornato_da: user.email, dati: dati };
    });
  }

  var PDF = { plan: { sezione: 'piano', prefisso: 'Production Plan - ' }, materiali: { sezione: 'materiale', prefisso: 'Material List - ' } };

  /**
   * Archivia il PDF generato dal browser come file dell'evento (sezione piano o materiale).
   * Per i festival il PDF va in tutti gli eventi collegati, come il documento.
   */
  function salvaPdf(user, p) {
    Users.require(user, 'modificare');
    p = p || {};
    var tipo = tipoValido(p.tipo);
    var pr = produzione(p.produzione_id);
    Staff.richiediProduzione(user, pr.id);
    var conf = PDF[tipo];
    var nome = Util.text(p.nome, 150).replace(/[\\/]+/g, '-');
    if (nome.indexOf(conf.prefisso) !== 0 || !/\.pdf$/i.test(nome)) throw new CtrlError('INVALID', 'Nome del PDF non valido');
    if (typeof p.dati !== 'string' || !p.dati) throw new CtrlError('INVALID', 'PDF vuoto');
    if (p.dati.length > Math.ceil(Allegati.MAX_BYTE / 3) * 4 + 4) throw new CtrlError('TOO_LARGE', 'PDF troppo grande');
    var bytes;
    try { bytes = Utilities.base64Decode(p.dati); } catch (err) { throw new CtrlError('INVALID', 'PDF non leggibile'); }
    if (bytes.length < 5 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) throw new CtrlError('INVALID', 'Il file non è un PDF');
    return Db.withLock(function () {
      var eventi = Db.all('eventi').filter(function (e) { return e.progetto_id === pr.id && Events.esiste(e); });
      if (!eventi.length) throw new CtrlError('NOT_FOUND', 'Nessun evento collegato alla scheda');
      eventi.forEach(function (e) { Allegati.sostituisciPdf(user, e, conf.sezione, conf.prefisso, nome, bytes); });
      return { eventi: eventi.map(function (e) { return e.id; }), sezione: conf.sezione, nome: nome };
    });
  }

  /** "9:00", "9.30", "09:00" → "09:00"; qualunque altra cosa ("TBD", "dopo il soundcheck") → "". */
  function oraPlan_(v) {
    var m = /^\s*(\d{1,2})\s*[:.h]\s*(\d{2})\s*$/.exec(String(v || ''));
    if (!m) return '';
    var o = ('0' + m[1]).slice(-2) + ':' + m[2];
    return Util.isTime(o) ? o : '';
  }

  /**
   * Orari di Load-in e Load-out scritti nel Production Plan, giornata per giornata: { 'yyyy-mm-dd': { load_in, load_out } }.
   * Più righe nella stessa giornata: il Load-in è il più presto, il Load-out il più tardo. Orari non leggibili si ignorano.
   * Serve all'anteprima dell'evento in elenco; non scrive nulla.
   */
  function orariPlan(pid) {
    var out = {};
    var doc = pid ? trovaDoc(String(pid), 'plan') : null;
    var dati = doc ? leggi(doc) : null;
    if (!dati || !Array.isArray(dati.giorni)) return out;
    dati.giorni.forEach(function (g) {
      if (!g || !Util.isDate(g.data)) return;
      var inn = '', fuori = '';
      (g.righe || []).forEach(function (r) {
        var att = String((r && r.att) || '').toLowerCase().replace(/[\s_-]+/g, '');
        var o = oraPlan_(r && r.ora);
        if (!o) return;
        if (att.indexOf('loadin') === 0 && (!inn || o < inn)) inn = o;
        if (att.indexOf('loadout') === 0 && (!fuori || o > fuori)) fuori = o;
      });
      if (inn || fuori) out[g.data] = { load_in: inn, load_out: fuori };
    });
    return out;
  }

  return { TIPI: TIPI, CATALOGO_ATTIVITA: CATALOGO_ATTIVITA, MAX_CARATTERI: MAX_CARATTERI, leggi: leggi, scrivi: scrivi, intestazione: intestazione, tipoValido: tipoValido, orariPlan: orariPlan, get: get, salva: salva, salvaPdf: salvaPdf, pulisci: pulisci, contaNoleggio: contaNoleggio, noleggioDi: noleggioDi, riepilogo: function (pid) {
    var r = {};
    TIPI.forEach(function (tp) { var d = trovaDoc(pid, tp); r[tp] = d ? { versione: d.versione, aggiornato_il: d.aggiornato_il } : null; });
    return r;
  } };
})();

// ===== 25_Giorni.js =====
/**
 * CTRL · Giornate degli eventi.
 *
 * Ogni evento ha una o più giornate (tabella `giorni`), una per data. Le giornate nascono dal Calendar
 * (o dalle date di un evento manuale) e si possono correggere in CTRL: orari e nota per giornata.
 *
 * - Orario in vigore = ora_inizio / ora_fine. Origine dell'orario: "calendario" (segue il Calendar) o "manuale".
 * - Se un orario corretto a mano non coincide più con quello del Calendar, si segnala la differenza (diff):
 *   l'Owner o Production sceglie se tenere il proprio orario o usare quello nuovo del Calendar. Mai sovrascritto in silenzio.
 * - Fine prima dell'inizio = la giornata finisce dopo la mezzanotte (il giorno dopo).
 * - Evento di un solo giorno con orario a cavallo della mezzanotte = una sola giornata.
 * - Evento su più giorni: il primo giorno prende l'inizio, l'ultimo la fine, gli altri orari restano "da definire".
 * - Le giornate non si cancellano: `eliminato`. Una giornata tolta a mano non ritorna con la sincronizzazione.
 */
var Giorni = (function () {
  var MAX_GIORNI = 60;

  /** Giornate previste dalle date/orari dell'evento (Calendar o manuale). */
  function calGiorni(e) {
    var d0 = e.data, d1 = e.data_fine || e.data;
    if (!Util.isDate(d0)) return [];
    if (!Util.isDate(d1) || d1 < d0) d1 = d0;
    var n = Util.diffDays(d0, d1) + 1;
    var a = e.ora_inizio || '', b = e.ora_fine || '';
    // un solo evento a cavallo della mezzanotte (22:00 → 02:00 del giorno dopo) è una giornata
    if (n === 2 && a && b && Util.minuti(b) <= Util.minuti(a)) n = 1;
    if (n > MAX_GIORNI) n = MAX_GIORNI;
    var out = [];
    for (var i = 0; i < n; i++) {
      out.push({
        data: Util.addDays(d0, i),
        ora_inizio: n === 1 ? a : (i === 0 ? a : ''),
        ora_fine: n === 1 ? b : (i === n - 1 ? b : '')
      });
    }
    return out;
  }

  /** Intervallo in minuti assoluti (dal 1970) o null se manca un orario. Fine <= inizio = il giorno dopo. */
  function intervallo(data, inizio, fine) {
    var s = Util.minuti(inizio), e = Util.minuti(fine);
    if (s === null || e === null || !Util.isDate(data)) return null;
    var base = Util.dayNum(data) * 1440;
    return { s: base + s, e: base + e + (e <= s ? 1440 : 0) };
  }

  function dopoMezzanotte(inizio, fine) {
    var s = Util.minuti(inizio), e = Util.minuti(fine);
    return s !== null && e !== null && e <= s;
  }

  function attivo(r) { return !Util.bool(r.eliminato); }

  function righeEvento(eventoId) {
    return Db.all('giorni').filter(function (r) { return r.evento_id === eventoId; });
  }

  /** Giornate attive di un evento, in ordine di data. */
  function attive(eventoId) {
    return righeEvento(eventoId).filter(attivo).sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; });
  }

  function haTurni(giornoId) {
    return Db.all('turni').some(function (t) { return t.giorno_id === giornoId && !Util.bool(t.eliminato); });
  }

  /**
   * Allinea le giornate di un evento alle sue date. Da chiamare dentro Db.withLock, dopo ogni
   * creazione/aggiornamento dell'evento. Ritorna true se qualcosa è cambiato.
   */
  function riallinea(e, actorEmail) {
    var stamp = Util.nowIso();
    var autore = actorEmail || 'calendar';
    var righe = righeEvento(e.id);
    var perData = {};
    righe.forEach(function (r) { perData[r.data] = r; });
    var calc = calGiorni(e);
    var vive = {};
    var cambiato = false;

    calc.forEach(function (c) {
      vive[c.data] = true;
      var r = perData[c.data];
      if (!r) {
        Db.insert('giorni', {
          id: Util.newId('gi'), evento_id: e.id, data: c.data, ora_inizio: c.ora_inizio, ora_fine: c.ora_fine,
          origine: 'calendario', origine_orario: 'calendario', cal_inizio: c.ora_inizio, cal_fine: c.ora_fine, cal_base: '',
          nota: '', stato: 'attiva', eliminato: '', creato_il: stamp, aggiornato_il: stamp, aggiornato_da: autore, versione: '1'
        });
        cambiato = true;
        return;
      }
      if (!attivo(r) || r.origine !== 'calendario') return;   // tolta a mano o aggiunta a mano: non si tocca
      var patch = {};
      if (r.cal_inizio !== c.ora_inizio) patch.cal_inizio = c.ora_inizio;
      if (r.cal_fine !== c.ora_fine) patch.cal_fine = c.ora_fine;
      if (r.origine_orario !== 'manuale') {
        if (r.ora_inizio !== c.ora_inizio) patch.ora_inizio = c.ora_inizio;
        if (r.ora_fine !== c.ora_fine) patch.ora_fine = c.ora_fine;
      }
      if (r.stato === 'fuori_calendario') patch.stato = 'attiva';
      if (Object.keys(patch).length) {
        patch.aggiornato_il = stamp; patch.aggiornato_da = autore;
        Db.update('giorni', 'id', r.id, patch);
        cambiato = true;
      }
    });

    // giornate nate dal Calendar che il Calendar non indica più
    righe.forEach(function (r) {
      if (!attivo(r) || r.origine !== 'calendario' || vive[r.data]) return;
      var toccata = r.origine_orario === 'manuale' || !!r.nota || haTurni(r.id);
      if (!toccata) {
        Db.update('giorni', 'id', r.id, { eliminato: 'TRUE', aggiornato_il: stamp, aggiornato_da: autore });
        cambiato = true;
      } else if (r.stato !== 'fuori_calendario') {
        Db.update('giorni', 'id', r.id, { stato: 'fuori_calendario', aggiornato_il: stamp, aggiornato_da: autore });
        cambiato = true;
      }
    });

    // un evento ha sempre almeno una giornata
    if (calc.length && !attive(e.id).length) {
      var c0 = calc[0], r0 = perData[c0.data];
      if (r0) Db.update('giorni', 'id', r0.id, { eliminato: '', stato: 'attiva', aggiornato_il: stamp, aggiornato_da: autore });
      else Db.insert('giorni', {
        id: Util.newId('gi'), evento_id: e.id, data: c0.data, ora_inizio: c0.ora_inizio, ora_fine: c0.ora_fine,
        origine: 'calendario', origine_orario: 'calendario', cal_inizio: c0.ora_inizio, cal_fine: c0.ora_fine, cal_base: '',
        nota: '', stato: 'attiva', eliminato: '', creato_il: stamp, aggiornato_il: stamp, aggiornato_da: autore, versione: '1'
      });
      cambiato = true;
    }
    return cambiato;
  }

  // ---------- vista ----------
  function chiaveCal(r) { return (r.cal_inizio || '') + '|' + (r.cal_fine || ''); }

  /** La giornata ha un orario corretto a mano e il Calendar nel frattempo è cambiato. */
  function differenza(r) {
    return r.origine === 'calendario' && r.origine_orario === 'manuale' && r.stato !== 'fuori_calendario' && chiaveCal(r) !== (r.cal_base || '');
  }

  function vistaBase(r, n, di, accesso) {
    return {
      id: r.id, n: n, di: di, data: r.data, ora_inizio: r.ora_inizio, ora_fine: r.ora_fine,
      dopo_mezzanotte: dopoMezzanotte(r.ora_inizio, r.ora_fine),
      origine: r.origine, origine_orario: r.origine_orario, cal_inizio: r.cal_inizio, cal_fine: r.cal_fine,
      diff: differenza(r), stato: r.stato, nota: accesso ? r.nota : '', versione: r.versione, virtuale: false
    };
  }

  /**
   * Strumento per le liste: una sola lettura delle tabelle. `st` è il risultato di Staff.perLista(user).
   * di(e) → giornate dell'evento già pronte, con lo staff di ogni giornata.
   */
  function perLista(user, st) {
    var owner = !!(user && Users.can(user, 'admin'));
    var perEv = {};
    Db.all('giorni').forEach(function (r) {
      if (!attivo(r)) return;
      (perEv[r.evento_id] = perEv[r.evento_id] || []).push(r);
    });
    var turniPer = Turni.perGiorno();
    var analisi = owner ? Turni.analizza() : null;
    var planPer = {};
    /** Load-in e Load-out del Production Plan, solo a chi può vedere i documenti dell'evento. */
    function orariPlan(e, accesso) {
      if (!accesso || !e.progetto_id) return {};
      if (!planPer[e.progetto_id]) planPer[e.progetto_id] = Documenti.orariPlan(e.progetto_id);
      return planPer[e.progetto_id];
    }
    return {
      analisi: analisi,
      conflitti: function (eventoId) { return analisi ? analisi.sovrapposizioniEvento(eventoId) : 0; },
      di: function (e) {
        var righe = (perEv[e.id] || []).slice().sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; });
        var accesso = st.accesso(e);
        var plan = orariPlan(e, accesso);
        if (!righe.length) {
          // evento senza giornate scritte (non ancora allineato): si mostrano quelle previste, in sola lettura
          var calc = calGiorni(e);
          return calc.map(function (c, i) {
            return { id: '', n: i + 1, di: calc.length, data: c.data, ora_inizio: c.ora_inizio, ora_fine: c.ora_fine,
              dopo_mezzanotte: dopoMezzanotte(c.ora_inizio, c.ora_fine), origine: 'calendario', origine_orario: 'calendario',
              cal_inizio: c.ora_inizio, cal_fine: c.ora_fine, diff: false, stato: 'attiva', nota: '', versione: '0', virtuale: true, staff: [], plan: plan[c.data] || null };
          });
        }
        return righe.map(function (r, i) {
          var v = vistaBase(r, i + 1, righe.length, accesso);
          v.staff = Turni.staffGiorno(r.id, turniPer, owner, analisi);
          v.plan = plan[r.data] || null;
          return v;
        });
      }
    };
  }

  // ---------- azioni ----------
  function giornoDi_(id) {
    var r = Db.find('giorni', 'id', String(id || ''));
    if (!r || !attivo(r)) throw new CtrlError('NOT_FOUND', 'Giornata non trovata');
    return r;
  }

  function eventoDi_(id) {
    var e = Events.trova(String(id || ''));
    if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
    return e;
  }

  /** Orari e giornate: serve poter modificare. La nota è un contenuto riservato allo staff dell'evento. */
  function permessi_(user, e, conNota) {
    Users.require(user, 'modificare');
    if (conNota) Staff.richiediEvento(user, e);
    else if (!Staff.puoVedere(user, e)) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
  }

  function orario_(v, etichetta) {
    var t = v === undefined || v === null ? '' : String(v).trim();
    if (t && !Util.isTime(t)) throw new CtrlError('INVALID', etichetta + ' non valido');
    return t;
  }

  function rispondi_(user, eventoId) { return Events.get(user, { id: eventoId }); }

  /** Orari e nota di una giornata. Un orario diverso dal Calendar diventa "manuale". */
  function salva(user, p) {
    p = p || {};
    var r0 = giornoDi_(p.id);
    var e = eventoDi_(r0.evento_id);
    permessi_(user, e, 'nota' in p);
    var patch = {};
    var tocca = 'ora_inizio' in p || 'ora_fine' in p;
    var inizio = r0.ora_inizio, fine = r0.ora_fine;
    if ('ora_inizio' in p) inizio = orario_(p.ora_inizio, 'Orario di inizio');
    if ('ora_fine' in p) fine = orario_(p.ora_fine, 'Orario di fine');
    if (tocca && inizio && fine && inizio === fine) throw new CtrlError('INVALID', 'Inizio e fine coincidono');
    if ('nota' in p) patch.nota = Util.text(p.nota, 500);
    if (tocca && (inizio !== r0.ora_inizio || fine !== r0.ora_fine)) {
      patch.ora_inizio = inizio; patch.ora_fine = fine;
      if (r0.origine === 'calendario') {
        if (inizio === (r0.cal_inizio || '') && fine === (r0.cal_fine || '')) { patch.origine_orario = 'calendario'; patch.cal_base = ''; }
        else {
          patch.origine_orario = 'manuale';
          // si ricorda cosa diceva il Calendar quando l'orario è stato corretto
          if (r0.origine_orario !== 'manuale') patch.cal_base = chiaveCal(r0);
        }
      } else patch.origine_orario = 'manuale';
    }
    if (!Object.keys(patch).length) throw new CtrlError('INVALID', 'Nessuna modifica');
    patch.aggiornato_il = Util.nowIso(); patch.aggiornato_da = user.email;
    return Db.withLock(function () {
      var prima = JSON.parse(JSON.stringify(Db.find('giorni', 'id', r0.id)));
      var row = Db.update('giorni', 'id', r0.id, patch, p.versione);
      var d = Storico.diff(prima, row, ['ora_inizio', 'ora_fine', 'nota', 'origine_orario']);
      if (d.changed) { d.prima.giorno = row.data; Storico.log(user.email, e.id, 'giornata', 'modifica', row.id, d.prima, d.dopo); }
      return rispondi_(user, e.id);
    });
  }

  /** Davanti a una differenza col Calendar: usa il nuovo orario del Calendar oppure tieni il proprio. */
  function calendario(user, p) {
    p = p || {};
    var r0 = giornoDi_(p.id);
    var e = eventoDi_(r0.evento_id);
    permessi_(user, e);
    var scelta = String(p.scelta || '');
    if (scelta !== 'usa' && scelta !== 'tieni') throw new CtrlError('INVALID', 'Scelta non valida');
    if (r0.origine !== 'calendario') throw new CtrlError('INVALID', 'Questa giornata non arriva dal Calendar');
    return Db.withLock(function () {
      var prima = JSON.parse(JSON.stringify(Db.find('giorni', 'id', r0.id)));
      var patch = { aggiornato_il: Util.nowIso(), aggiornato_da: user.email };
      if (scelta === 'usa') {
        patch.ora_inizio = r0.cal_inizio; patch.ora_fine = r0.cal_fine; patch.origine_orario = 'calendario'; patch.cal_base = '';
      } else {
        patch.cal_base = chiaveCal(r0);
      }
      var row = Db.update('giorni', 'id', r0.id, patch, p.versione);
      Storico.log(user.email, e.id, 'giornata', scelta === 'usa' ? 'orario_calendario' : 'orario_tenuto', row.id,
        { giorno: row.data, ora_inizio: prima.ora_inizio, ora_fine: prima.ora_fine }, { ora_inizio: row.ora_inizio, ora_fine: row.ora_fine });
      return rispondi_(user, e.id);
    });
  }

  /** Aggiunge una giornata a mano (montaggio il giorno prima, smontaggio il giorno dopo…). */
  function aggiungi(user, p) {
    p = p || {};
    var e = eventoDi_(p.evento_id);
    permessi_(user, e);
    if (!Util.isDate(p.data)) throw new CtrlError('INVALID', 'Data non valida');
    var inizio = orario_(p.ora_inizio, 'Orario di inizio'), fine = orario_(p.ora_fine, 'Orario di fine');
    if (inizio && fine && inizio === fine) throw new CtrlError('INVALID', 'Inizio e fine coincidono');
    return Db.withLock(function () {
      var righe = righeEvento(e.id);
      if (righe.filter(attivo).length >= MAX_GIORNI) throw new CtrlError('INVALID', 'Troppe giornate per questo evento');
      var stamp = Util.nowIso();
      var esistente = righe.filter(function (r) { return r.data === p.data; })[0];
      var row;
      if (esistente && attivo(esistente)) throw new CtrlError('CONFLICT', 'Esiste già una giornata con questa data');
      if (esistente) {
        // giornata tolta in precedenza: si riattiva come giornata manuale
        row = Db.update('giorni', 'id', esistente.id, { eliminato: '', stato: 'attiva', origine: 'manuale', origine_orario: 'manuale',
          ora_inizio: inizio, ora_fine: fine, cal_inizio: '', cal_fine: '', cal_base: '', nota: '', aggiornato_il: stamp, aggiornato_da: user.email });
      } else {
        row = Db.insert('giorni', {
          id: Util.newId('gi'), evento_id: e.id, data: p.data, ora_inizio: inizio, ora_fine: fine, origine: 'manuale', origine_orario: 'manuale',
          cal_inizio: '', cal_fine: '', cal_base: '', nota: '', stato: 'attiva', eliminato: '', creato_il: stamp, aggiornato_il: stamp,
          aggiornato_da: user.email, versione: '1'
        });
      }
      Storico.log(user.email, e.id, 'giornata', 'aggiungi', row.id, '', { giorno: row.data, ora_inizio: inizio, ora_fine: fine });
      Turni.riallinea(e, user.email);
      return rispondi_(user, e.id);
    });
  }

  /** Toglie una giornata. Se c'è staff assegnato serve la conferma (conferma: true). Almeno una giornata resta. */
  function rimuovi(user, p) {
    p = p || {};
    var r0 = giornoDi_(p.id);
    var e = eventoDi_(r0.evento_id);
    permessi_(user, e);
    return Db.withLock(function () {
      var vive = attive(e.id);
      if (vive.length <= 1) throw new CtrlError('INVALID', 'L\'evento deve avere almeno una giornata');
      var turni = Db.all('turni').filter(function (t) { return t.giorno_id === r0.id && !Util.bool(t.eliminato); });
      if (turni.length && !p.conferma) return { richiede_conferma: true, turni: turni.length, giorno: r0.data };
      var stamp = Util.nowIso();
      turni.forEach(function (t) { Db.update('turni', 'id', t.id, { eliminato: 'TRUE', aggiornato_il: stamp, aggiornato_da: user.email }); });
      Db.update('giorni', 'id', r0.id, { eliminato: 'TRUE', aggiornato_il: stamp, aggiornato_da: user.email });
      Storico.log(user.email, e.id, 'giornata', 'rimuovi', r0.id, { giorno: r0.data, turni_tolti: turni.length }, '');
      return rispondi_(user, e.id);
    });
  }

  /**
   * Gli orari delle giornate tornano quelli del Calendar, togliendo le correzioni a mano (usato quando un evento si unisce
   * per la prima volta a Cantelmo PRODUZIONE, che è la fonte più precisa). Da chiamare dentro Db.withLock, dopo riallinea.
   */
  function usaCalendarioTutte(eventoId, autore) {
    var stamp = Util.nowIso(), n = 0;
    righeEvento(eventoId).forEach(function (r) {
      if (!attivo(r) || r.origine !== 'calendario' || r.origine_orario !== 'manuale') return;
      Db.update('giorni', 'id', r.id, { ora_inizio: r.cal_inizio, ora_fine: r.cal_fine, origine_orario: 'calendario', cal_base: '', aggiornato_il: stamp, aggiornato_da: autore });
      Storico.log(autore, eventoId, 'giornata', 'orario_calendario', r.id, { giorno: r.data, ora_inizio: r.ora_inizio, ora_fine: r.ora_fine }, { ora_inizio: r.cal_inizio, ora_fine: r.cal_fine });
      n++;
    });
    return n;
  }

  return {
    usaCalendarioTutte: usaCalendarioTutte,
    calGiorni: calGiorni, intervallo: intervallo, dopoMezzanotte: dopoMezzanotte, riallinea: riallinea, attive: attive,
    perLista: perLista, salva: salva, calendario: calendario, aggiungi: aggiungi, rimuovi: rimuovi, differenza: differenza,
    righeEvento: righeEvento, MAX_GIORNI: MAX_GIORNI
  };
})();

// ===== 26_Turni.js =====
/**
 * CTRL · Turni: chi lavora in quale giornata, con quale orario, e se è già impegnato altrove.
 *
 * - Un TURNO è una riga per tecnico e per giornata (tabella `turni`). Lo creano le assegnazioni confermate:
 *   "tutte le giornate" (giorni_tutti) oppure solo quelle scelte. È anche la base dello Staff Work Report.
 * - Orario del turno = il suo, se l'Owner lo ha scritto, altrimenti quello della giornata. Sempre orari PIANIFICATI.
 * - Controllo disponibilità (solo Owner, mai bloccante). Per ogni giornata, rispetto agli altri turni confermati
 *   di eventi che si vedono sul sito (attivi: non eliminati, archiviati né annullati) della stessa persona:
 *     sovrapposizione  orari che si incrociano (anche a cavallo della mezzanotte)   → rosso
 *     da_verificare    stessa data, ma manca un orario                               → arancione
 *     stesso_giorno    stessa data, orari che non si toccano                         → azzurro
 *     (nulla)          libero
 *   Due turni che si toccano soltanto (uno finisce alle 23:00, l'altro inizia alle 23:00) non si sovrappongono.
 * - Nessuna riga si cancella: `eliminato`.
 */
var Turni = (function () {
  var RANGO = { sovrapposizione: 3, da_verificare: 2, stesso_giorno: 1 };
  var MAX_ALTRI = 6;

  function attivo(r) { return !Util.bool(r.eliminato); }

  function utentiPerEmail_() {
    var m = {};
    Db.all('utenti').forEach(function (u) { m[Util.normEmail(u.email)] = u; });
    return m;
  }

  function nomeUtente_(m, email) {
    var u = m[email];
    return u ? Staff.nomeDi(u) : String(email).split('@')[0];
  }

  /** Turno con orari effettivi e intervallo assoluto. */
  function arricchisci_(t, g, e) {
    var i = t.ora_inizio || g.ora_inizio || '', f = t.ora_fine || g.ora_fine || '';
    return { t: t, g: g, e: e, email: t.email, data: g.data, ora_inizio: i, ora_fine: f, iv: Giorni.intervallo(g.data, i, f) };
  }

  function carica_() {
    var ev = {}, gi = {};
    Db.all('eventi').forEach(function (e) { ev[e.id] = e; });
    Db.all('giorni').forEach(function (g) { if (attivo(g)) gi[g.id] = g; });
    var out = [];
    Db.all('turni').forEach(function (t) {
      if (!attivo(t)) return;
      var g = gi[t.giorno_id], e = ev[t.evento_id];
      if (g && e && Events.esiste(e)) out.push(arricchisci_(t, g, e));
    });
    return out;
  }

  /** Livello di conflitto fra due impegni della stessa persona (null = nessuno). */
  function confronta_(a, b) {
    if (a.iv && b.iv && a.iv.s < b.iv.e && b.iv.s < a.iv.e) return 'sovrapposizione';
    if (a.data === b.data) return a.iv && b.iv ? 'stesso_giorno' : 'da_verificare';
    return null;
  }

  function altro_(o, livello) {
    return { evento_id: o.e.id, titolo: o.e.titolo, data: o.data, ora_inizio: o.ora_inizio, ora_fine: o.ora_fine, livello: livello };
  }

  function aggiungi_(res, o, livello) {
    if (!res.livello || RANGO[livello] > RANGO[res.livello]) res.livello = livello;
    res.altri.push(altro_(o, livello));
  }

  /** Analisi di tutti i turni attivi: conflitti per turno, per evento. */
  function analizza() {
    var tutti = carica_();
    var perEmail = {};
    tutti.forEach(function (x) {
      if (!Events.visibile(x.e)) return;
      (perEmail[x.email] = perEmail[x.email] || []).push(x);
    });
    var livelli = {};
    var res = function (x) { return livelli[x.t.id] || (livelli[x.t.id] = { livello: null, altri: [] }); };
    Object.keys(perEmail).forEach(function (em) {
      var l = perEmail[em].sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; });
      for (var i = 0; i < l.length; i++) {
        for (var j = i + 1; j < l.length; j++) {
          if (Util.dayNum(l[j].data) - Util.dayNum(l[i].data) > 1) break;
          var lv = confronta_(l[i], l[j]);
          if (!lv) continue;
          aggiungi_(res(l[i]), l[j], lv);
          aggiungi_(res(l[j]), l[i], lv);
        }
      }
    });
    return {
      tutti: tutti,
      livello: function (turnoId) { return livelli[turnoId] || { livello: null, altri: [] }; },
      sovrapposizioniEvento: function (eventoId) {
        var n = 0;
        tutti.forEach(function (x) { if (x.e.id === eventoId && Events.visibile(x.e) && livelli[x.t.id] && livelli[x.t.id].livello === 'sovrapposizione') n++; });
        return n;
      }
    };
  }

  /** Disponibilità di una persona nelle giornate indicate di un evento (anche se non ancora assegnata). */
  function valuta_(email, giorniRows, tutti) {
    var miei = tutti.filter(function (x) { return x.email === email && Events.visibile(x.e); });
    return giorniRows.map(function (g) {
      var proprio = miei.filter(function (x) { return x.g.id === g.id; })[0];
      var ora = proprio ? { data: g.data, iv: proprio.iv } : { data: g.data, iv: Giorni.intervallo(g.data, g.ora_inizio, g.ora_fine) };
      var res = { livello: null, altri: [] };
      miei.forEach(function (o) {
        if (o.g.id === g.id) return;
        var lv = confronta_(ora, o);
        if (lv) aggiungi_(res, o, lv);
      });
      res.altri = res.altri.slice(0, MAX_ALTRI);
      return { giorno_id: g.id, data: g.data, ora_inizio: proprio ? proprio.ora_inizio : g.ora_inizio, ora_fine: proprio ? proprio.ora_fine : g.ora_fine,
        livello: res.livello, altri: res.altri };
    });
  }

  function peggiore_(lista) {
    var best = null;
    lista.forEach(function (x) { if (x.livello && (!best || RANGO[x.livello] > RANGO[best])) best = x.livello; });
    return best;
  }

  // ---------- lettura per le viste ----------
  function perGiorno() {
    var by = {};
    Db.all('turni').forEach(function (t) { if (attivo(t)) (by[t.giorno_id] = by[t.giorno_id] || []).push(t); });
    return { by: by, utenti: utentiPerEmail_() };
  }

  /** Persone di una giornata. L'Owner vede anche email, orari del turno e conflitti. */
  function staffGiorno(giornoId, idx, owner, analisi) {
    var righe = idx.by[giornoId] || [];
    return righe.map(function (t) {
      var u = idx.utenti[t.email] || { email: t.email, nome: '' };
      var v = { id: u.id || '', nome: Staff.nomeDi(u), colore: Users.coloreDi(u) };
      if (owner) {
        v.email = t.email; v.turno_id = t.id; v.propri_inizio = t.ora_inizio; v.propri_fine = t.ora_fine; v.nota = t.nota;
        var l = analisi ? analisi.livello(t.id) : { livello: null, altri: [] };
        v.livello = l.livello; v.conflitti = l.altri.slice(0, MAX_ALTRI);
      }
      return v;
    }).sort(function (a, b) { return a.nome.toLowerCase() < b.nome.toLowerCase() ? -1 : a.nome.toLowerCase() > b.nome.toLowerCase() ? 1 : 0; });
  }

  /** Turni di una persona in un evento (scheda Staff dell'Owner). */
  function perPersona(e, email, analisi) {
    var giorni = Giorni.attive(e.id);
    var turni = {};
    Db.all('turni').forEach(function (t) { if (t.evento_id === e.id && t.email === email && attivo(t)) turni[t.giorno_id] = t; });
    var out = [];
    giorni.forEach(function (g, i) {
      var t = turni[g.id];
      if (!t) return;
      var x = arricchisci_(t, g, e);
      var l = analisi.livello(t.id);
      out.push({ turno_id: t.id, giorno_id: g.id, n: i + 1, di: giorni.length, data: g.data, ora_inizio: x.ora_inizio, ora_fine: x.ora_fine,
        propri_inizio: t.ora_inizio, propri_fine: t.ora_fine, nota: t.nota, versione: t.versione,
        dopo_mezzanotte: Giorni.dopoMezzanotte(x.ora_inizio, x.ora_fine), livello: l.livello, conflitti: l.altri.slice(0, MAX_ALTRI) });
    });
    return out;
  }

  /** Disponibilità dei candidati (utenti non ancora assegnati) per le giornate di un evento. */
  function perCandidati(e, emails, tutti) {
    var giorni = Giorni.attive(e.id);
    var out = {};
    emails.forEach(function (em) {
      var gg = valuta_(em, giorni, tutti);
      out[em] = { livello: peggiore_(gg), giorni: gg.map(function (x) { return { giorno_id: x.giorno_id, livello: x.livello }; }) };
    });
    return out;
  }

  // ---------- scrittura ----------
  function indice_(eventoId) {
    var m = {};
    Db.all('turni').forEach(function (t) {
      if (t.evento_id !== eventoId) return;
      var k = t.email + '|' + t.giorno_id;
      if (!m[k] || (attivo(t) && !attivo(m[k]))) m[k] = t;
    });
    return m;
  }

  function assicura_(e, email, g, autore, stamp, idx) {
    var k = email + '|' + g.id;
    var t = idx[k];
    if (t) {
      if (attivo(t)) return false;
      idx[k] = Db.update('turni', 'id', t.id, { eliminato: '', ora_inizio: '', ora_fine: '', nota: '', aggiornato_il: stamp, aggiornato_da: autore });
      return true;
    }
    idx[k] = Db.insert('turni', {
      id: Util.newId('tu'), evento_id: e.id, giorno_id: g.id, email: email, ora_inizio: '', ora_fine: '', nota: '', eliminato: '',
      creato_il: stamp, creato_da: autore, aggiornato_il: stamp, aggiornato_da: autore, versione: '1'
    });
    return true;
  }

  function togli_(t, autore, stamp) {
    if (!attivo(t)) return false;
    Db.update('turni', 'id', t.id, { eliminato: 'TRUE', aggiornato_il: stamp, aggiornato_da: autore });
    return true;
  }

  /**
   * Allinea i turni di un evento a giornate e assegnazioni. Da chiamare dentro Db.withLock.
   * Giornate tolte → turni tolti; assegnati a "tutte le giornate" → un turno per ogni giornata attiva.
   */
  function riallinea(e, autore) {
    autore = autore || 'sistema';
    var stamp = Util.nowIso();
    var giorni = Giorni.attive(e.id);
    var vive = {};
    giorni.forEach(function (g) { vive[g.id] = true; });
    var idx = indice_(e.id);
    var cambiato = false;
    Object.keys(idx).forEach(function (k) {
      if (!vive[idx[k].giorno_id] && togli_(idx[k], autore, stamp)) cambiato = true;
    });
    Db.all('assegnazioni').forEach(function (r) {
      if (r.evento_id !== e.id || r.stato !== 'confermata' || r.giorni_tutti === 'FALSE') return;
      giorni.forEach(function (g) { if (assicura_(e, r.email, g, autore, stamp, idx)) cambiato = true; });
    });
    return cambiato;
  }

  /** Giornate scelte per un'assegnazione: null = tutte; altrimenti elenco di id validi. Rifiuta scelte vuote. */
  function normalizzaGiorni(e, ids) {
    if (ids === undefined || ids === null) return null;
    if (!Array.isArray(ids)) throw new CtrlError('INVALID', 'Giornate non valide');
    var giorni = Giorni.attive(e.id);
    var sel = {};
    ids.forEach(function (id) { sel[String(id)] = true; });
    var validi = giorni.filter(function (g) { return sel[g.id]; });
    if (!validi.length) throw new CtrlError('INVALID', 'Scegli almeno una giornata');
    if (validi.length === giorni.length) return null;
    return validi.map(function (g) { return g.id; });
  }

  /** Imposta le giornate di una persona già confermata sull'evento. `ids` già normalizzato (null = tutte). */
  function imposta_(e, email, ids, autore) {
    var stamp = Util.nowIso();
    var riga = Db.all('assegnazioni').filter(function (r) { return r.evento_id === e.id && r.email === email; })[0];
    if (!riga) throw new CtrlError('NOT_FOUND', 'Assegnazione non trovata');
    Db.update('assegnazioni', 'id', riga.id, { giorni_tutti: ids ? 'FALSE' : 'TRUE' });
    var sel = null;
    if (ids) { sel = {}; ids.forEach(function (id) { sel[id] = true; }); }
    var idx = indice_(e.id);
    Giorni.attive(e.id).forEach(function (g) {
      if (!sel || sel[g.id]) assicura_(e, email, g, autore, stamp, idx);
      else if (idx[email + '|' + g.id]) togli_(idx[email + '|' + g.id], autore, stamp);
    });
  }

  /** Toglie tutti i turni di una persona in un evento (assegnazione rimossa dall'Owner). */
  function togli(eventoId, email, autore) {
    var stamp = Util.nowIso(), n = 0;
    Db.all('turni').forEach(function (t) {
      if (t.evento_id === eventoId && t.email === email && togli_(t, autore, stamp)) n++;
    });
    return n;
  }

  /** Utente eliminato: spariscono i turni da oggi in poi, lo storico delle giornate già svolte resta. */
  function togliFuturi(email, autore) {
    var stamp = Util.nowIso(), oggi = Util.today(), n = 0;
    var gi = {};
    Db.all('giorni').forEach(function (g) { gi[g.id] = g; });
    Db.all('turni').forEach(function (t) {
      var g = gi[t.giorno_id];
      if (t.email === email && g && g.data >= oggi && togli_(t, autore, stamp)) n++;
    });
    return n;
  }

  /** Cambio email di un utente. */
  function rinomina(vecchia, nuova, autore) {
    var stamp = Util.nowIso();
    Db.all('turni').forEach(function (t) {
      if (t.email === vecchia) Db.update('turni', 'id', t.id, { email: nuova, aggiornato_il: stamp, aggiornato_da: autore });
    });
  }

  /** Allinea tutti gli eventi (migrazione). */
  function riallineaTutti(autore) {
    var n = 0;
    Db.all('eventi').forEach(function (e) {
      if (Giorni.riallinea(e, autore)) n++;
      Turni.riallinea(e, autore);
    });
    return n;
  }

  // ---------- azioni dell'Owner ----------
  function eventoDi_(id) {
    var e = Events.trova(String(id || ''));
    if (!e) throw new CtrlError('NOT_FOUND', 'Evento non trovato');
    return e;
  }

  function orario_(v, etichetta) {
    var t = v === undefined || v === null ? '' : String(v).trim();
    if (t && !Util.isTime(t)) throw new CtrlError('INVALID', etichetta + ' non valido');
    return t;
  }

  /** Orario e nota di un turno. Orari vuoti = come la giornata. */
  function salva(actor, p) {
    Users.require(actor, 'impostazioni');
    p = p || {};
    var e = eventoDi_(p.evento_id);
    var email = Util.normEmail(p.email);
    var g = Db.find('giorni', 'id', String(p.giorno_id || ''));
    if (!g || !attivo(g) || g.evento_id !== e.id) throw new CtrlError('NOT_FOUND', 'Giornata non trovata');
    var inizio = orario_(p.ora_inizio, 'Orario di inizio'), fine = orario_(p.ora_fine, 'Orario di fine');
    if (inizio && fine && inizio === fine) throw new CtrlError('INVALID', 'Inizio e fine coincidono');
    var nota = Util.text(p.nota, 500);
    Db.withLock(function () {
      var t = Db.all('turni').filter(function (x) { return x.evento_id === e.id && x.giorno_id === g.id && x.email === email && attivo(x); })[0];
      if (!t) throw new CtrlError('NOT_FOUND', 'Questa persona non lavora in questa giornata');
      var prima = JSON.parse(JSON.stringify(t));
      var row = Db.update('turni', 'id', t.id, { ora_inizio: inizio, ora_fine: fine, nota: nota, aggiornato_il: Util.nowIso(), aggiornato_da: actor.email }, p.versione);
      var d = Storico.diff(prima, row, ['ora_inizio', 'ora_fine', 'nota']);
      if (d.changed) { d.prima.giorno = g.data; d.prima.persona = email; Storico.log(actor.email, e.id, 'turno', 'modifica', row.id, d.prima, d.dopo); }
    });
    // come staff.gestisci: insieme alla lista c'è l'evento aggiornato, così il frontend non lo rilegge
    var out = Staff.lista(actor, { evento_id: e.id });
    out.evento = Events.get(actor, { id: e.id });
    return out;
  }

  /** Controllo disponibilità prima di assegnare: per ogni giornata dice se la persona è libera. Non scrive nulla. */
  function verifica(actor, p) {
    Users.require(actor, 'impostazioni');
    p = p || {};
    var e = eventoDi_(p.evento_id);
    var email = Util.normEmail(p.email);
    if (!Util.isEmail(email)) throw new CtrlError('INVALID', 'Email non valida');
    var giorni = Giorni.attive(e.id);
    var scelti = normalizzaGiorni(e, p.giorni);
    if (scelti) giorni = giorni.filter(function (g) { return scelti.indexOf(g.id) >= 0; });
    var tutti = carica_();
    var gg = valuta_(email, giorni, tutti);
    var utenti = utentiPerEmail_();
    return {
      evento_id: e.id, email: email, nome: nomeUtente_(utenti, email), livello: peggiore_(gg),
      giorni: gg.map(function (x, i) { x.n = i + 1; return x; }),
      // "liberi" = nessuna sovrapposizione e nessun orario da verificare (l'azzurro non è un problema)
      liberi: gg.filter(function (x) { return !x.livello || x.livello === 'stesso_giorno'; }).map(function (x) { return x.giorno_id; })
    };
  }

  return {
    analizza: analizza, perGiorno: perGiorno, staffGiorno: staffGiorno, perPersona: perPersona, perCandidati: perCandidati,
    riallinea: riallinea, normalizzaGiorni: normalizzaGiorni, imposta_: imposta_, togli: togli, togliFuturi: togliFuturi,
    rinomina: rinomina, riallineaTutti: riallineaTutti, salva: salva, verifica: verifica, carica_: carica_, RANGO: RANGO
  };
})();

// ===== 27_Report.js =====
/**
 * CTRL · Staff Work Report (solo Owner).
 *
 * Nessun archivio a parte: il report si legge dai turni (`turni`), una riga per tecnico e per giornata, quindi si
 * aggiorna da solo con assegnazioni, giornate e orari. Orari sempre PIANIFICATI (quelli effettivi si aggiungeranno dopo).
 * Il report conta solo le giornate degli eventi visibili sul sito (attivi): un evento archiviato o eliminato è una data annullata
 * o un tecnico che non ha lavorato, e non compare né conta (0.18.0). Gli eventi annullati restano nel report, segnalati, ma non entrano nei totali. Le giornate che finiscono dopo la
 * mezzanotte appartengono alla data di inizio e durano fino all'orario del giorno dopo.
 */
var Report = (function () {
  var GIORNI = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

  function nomeCognome_(u, email) {
    var completo = u ? Staff.nomeDi(u) : String(email).split('@')[0];
    var p = String(completo).trim().split(/\s+/);
    return { nome: p[0] || '', cognome: p.slice(1).join(' '), completo: completo };
  }

  function giornoSettimana_(data) { return GIORNI[(Util.dayNum(data) + 4) % 7]; }

  function minutiDi_(x) { return x.iv ? x.iv.e - x.iv.s : null; }

  function ore_(min) { return Math.round(min / 60 * 100) / 100; }

  function tutteLeRighe_() {
    var utenti = {};
    Db.all('utenti').forEach(function (u) { utenti[Util.normEmail(u.email)] = u; });
    var posizione = {};
    var perEv = {};
    Db.all('giorni').forEach(function (g) { if (!Util.bool(g.eliminato)) (perEv[g.evento_id] = perEv[g.evento_id] || []).push(g); });
    Object.keys(perEv).forEach(function (id) {
      perEv[id].sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; })
        .forEach(function (g, i, l) { posizione[g.id] = { n: i + 1, di: l.length }; });
    });
    // solo ciò che si vede sul sito: eventi attivi (gli annullati dei dati vecchi restano segnalati); archiviati ed eliminati non esistono
    return Turni.carica_().filter(function (x) { return Events.visibile(x.e) || x.e.stato === 'annullato'; }).map(function (x) {
      var nc = nomeCognome_(utenti[x.email], x.email);
      var pos = posizione[x.g.id] || { n: 1, di: 1 };
      var min = minutiDi_(x);
      return {
        id: x.t.id, data: x.data, giorno: giornoSettimana_(x.data), email: x.email, nome: nc.nome, cognome: nc.cognome, tecnico: nc.completo,
        evento_id: x.e.id, evento: x.e.titolo, location: x.e.luogo || '', ora_inizio: x.ora_inizio, ora_fine: x.ora_fine,
        durata_min: min, durata_ore: min === null ? null : ore_(min), dopo_mezzanotte: Giorni.dopoMezzanotte(x.ora_inizio, x.ora_fine),
        nota: x.t.nota || x.g.nota || '', annullato: x.e.stato === 'annullato', stato_evento: x.e.stato, n: pos.n, di: pos.di,
        _iv: x.iv
      };
    });
  }

  function pulisci_(r) { var o = {}; Object.keys(r).forEach(function (k) { if (k.charAt(0) !== '_') o[k] = r[k]; }); return o; }

  /** Righe del report con filtri (anno, mese, da/a, tecnico, evento) e riepiloghi. */
  function righe(user, p) {
    Users.require(user, 'report');
    p = p || {};
    var tutte = tutteLeRighe_();
    var anno = p.anno ? String(p.anno) : '';
    var mese = p.mese ? String(p.mese).padStart(2, '0') : '';
    if (mese && !anno) anno = Util.today().slice(0, 4);
    if (anno && !/^\d{4}$/.test(anno)) throw new CtrlError('INVALID', 'Anno non valido');
    if (mese && !/^(0[1-9]|1[0-2])$/.test(mese)) throw new CtrlError('INVALID', 'Mese non valido');
    if (p.da && !Util.isDate(p.da)) throw new CtrlError('INVALID', 'Data non valida');
    if (p.a && !Util.isDate(p.a)) throw new CtrlError('INVALID', 'Data non valida');
    var email = p.email ? Util.normEmail(p.email) : '';
    var conAnnullati = p.annullati !== false;

    var filtrate = tutte.filter(function (r) {
      if (anno && r.data.slice(0, 4) !== anno) return false;
      if (mese && r.data.slice(5, 7) !== mese) return false;
      if (p.da && r.data < p.da) return false;
      if (p.a && r.data > p.a) return false;
      if (email && r.email !== email) return false;
      if (p.evento_id && r.evento_id !== String(p.evento_id)) return false;
      if (!conAnnullati && r.annullato) return false;
      return true;
    }).sort(function (a, b) {
      var ka = a.data + (a.ora_inizio || '99:99') + a.tecnico.toLowerCase(), kb = b.data + (b.ora_inizio || '99:99') + b.tecnico.toLowerCase();
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });

    var conta = filtrate.filter(function (r) { return !r.annullato; });
    var minTot = 0, senza = 0;
    var perTec = {};
    conta.forEach(function (r) {
      var t = perTec[r.email] = perTec[r.email] || { email: r.email, nome: r.tecnico, giornate: 0, minuti: 0 };
      t.giornate++;
      if (r.durata_min === null) senza++; else { t.minuti += r.durata_min; minTot += r.durata_min; }
    });
    var anni = {}, tecnici = {}, eventi = {};
    tutte.forEach(function (r) {
      anni[r.data.slice(0, 4)] = true;
      tecnici[r.email] = r.tecnico;
      eventi[r.evento_id] = r.evento;
    });
    return {
      righe: filtrate.map(pulisci_),
      totali: { giornate: conta.length, minuti: minTot, ore: ore_(minTot), senza_orario: senza, annullate: filtrate.length - conta.length },
      per_tecnico: Object.keys(perTec).map(function (k) { var t = perTec[k]; t.ore = ore_(t.minuti); return t; })
        .sort(function (a, b) { return a.nome.toLowerCase() < b.nome.toLowerCase() ? -1 : 1; }),
      filtri: {
        anni: Object.keys(anni).sort(),
        tecnici: Object.keys(tecnici).map(function (e) { return { email: e, nome: tecnici[e] }; }).sort(function (a, b) { return a.nome.toLowerCase() < b.nome.toLowerCase() ? -1 : 1; }),
        eventi: Object.keys(eventi).map(function (i) { return { id: i, titolo: eventi[i] }; }).sort(function (a, b) { return a.titolo.toLowerCase() < b.titolo.toLowerCase() ? -1 : 1; })
      },
      periodo: { anno: anno, mese: mese, da: p.da || '', a: p.a || '' }
    };
  }

  /**
   * Numeri del popup sui nomi: mese corrente, un conteggio per persona.
   * Giornate lavorate = turni già conclusi (fine passata; senza orari: da domani); future = ancora da svolgere (oggi
   * incluso finché non finisce); ore lavorate = ore pianificate dei turni conclusi. Eventi annullati esclusi.
   * `adesso` ("yyyy-MM-ddTHH:mm") serve solo ai test.
   */
  function statistiche(user, p) {
    Users.require(user, 'impostazioni');
    var adesso = p && p.adesso ? String(p.adesso) : '';
    var oggi, ora;
    if (adesso) {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(adesso)) throw new CtrlError('INVALID', 'Momento non valido');
      oggi = adesso.slice(0, 10); ora = adesso.slice(11, 16);
    } else { oggi = Util.today(); ora = Util.fmtTime(new Date()); }
    var adessoAbs = Util.dayNum(oggi) * 1440 + Util.minuti(ora);
    var mese = oggi.slice(0, 7);
    var utenti = {};
    Db.all('utenti').forEach(function (u) { utenti[Util.normEmail(u.email)] = u; });
    var per = {};
    tutteLeRighe_().forEach(function (r) {
      if (r.annullato || r.data.slice(0, 7) !== mese) return;
      var s = per[r.email] = per[r.email] || { email: r.email, id: (utenti[r.email] || {}).id || '', giornate_lavorate: 0, giornate_future: 0, minuti: 0 };
      var finita = r._iv ? r._iv.e <= adessoAbs : r.data < oggi;
      if (finita) { s.giornate_lavorate++; if (r.durata_min !== null) s.minuti += r.durata_min; }
      else s.giornate_future++;
    });
    return {
      mese: mese, aggiornato: oggi + 'T' + ora,
      persone: Object.keys(per).map(function (k) {
        var s = per[k];
        return { email: s.email, id: s.id, giornate_lavorate: s.giornate_lavorate, giornate_future: s.giornate_future, ore_lavorate: ore_(s.minuti) };
      })
    };
  }

  return { righe: righe, statistiche: statistiche };
})();

// ===== 28_Modelli.js =====
/**
 * CTRL · Modelli di Production Plan e Material List: liste e piani ricorrenti da richiamare quando servono.
 *
 * - Un modello è un documento senza evento: Material List = location e voci (senza spunte del Ritiro);
 *   Production Plan = crew e attività per giornata, senza date (le giornate si abbinano in ordine a quelle dell'evento).
 * - Si parte anche da un documento di un altro evento: `get` con produzione_id lo restituisce nella stessa forma.
 * - Solo chi può modificare i documenti (Owner, Production, permesso "modifica"). Nessuna cancellazione fisica.
 */
var Modelli = (function () {
  var MAX_NOME = 80;

  function vivo(r) { return r && !Util.bool(r.eliminato); }
  function trova(id) {
    var m = Db.find('modelli', 'id', String(id || ''));
    if (!vivo(m)) throw new CtrlError('NOT_FOUND', 'Modello non trovato');
    return m;
  }
  function nomeValido(n) {
    var nome = Util.text(n, MAX_NOME);
    if (!nome) throw new CtrlError('INVALID', 'Dai un nome al modello');
    return nome;
  }
  function stessoNome(tipo, nome, tranne) {
    var k = nome.toLowerCase();
    return Db.all('modelli').some(function (m) { return vivo(m) && m.tipo === tipo && m.id !== tranne && String(m.nome).toLowerCase() === k; });
  }

  /** Una riga del Production Plan è usata se ha attività, luogo o note (come nell'app: le righe vuote di base non si copiano). */
  function rigaUsata(r) { return !!(r && (r.att || r.loc || r.note)); }

  /** Dati di un documento ridotti a modello: niente spunte, niente date, niente righe vuote. */
  function forma(tipo, dati) {
    var d = Documenti.pulisci(tipo, dati || {});
    if (tipo === 'materiali') {
      // il noleggio è dell'evento, non del modello
      return { sezioni: d.sezioni.filter(function (s) { return !s.noleggio; }).map(function (s) {
        return { id: s.id, nome: s.nome, righe: s.righe.filter(function (r) { return r.voce; })
          .map(function (r) { return { id: r.id, voce: r.voce, qta: r.qta, unita: r.unita, note: r.note, preso: '' }; }) };
      }).filter(function (s) { return s.nome || s.righe.length; }) };
    }
    return {
      lingua: d.lingua,
      crew: d.crew.filter(function (c) { return c.nome || c.ruolo || c.telefono || c.email; }),
      giorni: d.giorni.map(function (g, i) {
        return { id: 'g' + (i + 1), data: '', righe: g.righe.filter(rigaUsata) };
      }).filter(function (g) { return g.righe.length; })
    };
  }
  function conta(tipo, d) {
    if (tipo === 'materiali') return d.sezioni.reduce(function (n, s) { return n + s.righe.length; }, 0);
    return d.crew.length + d.giorni.reduce(function (n, g) { return n + g.righe.length; }, 0);
  }
  function riassunto(m) {
    return { id: m.id, tipo: m.tipo, nome: m.nome, voci: parseInt(m.voci, 10) || 0, aggiornato_il: m.aggiornato_il, aggiornato_da: m.aggiornato_da, versione: String(m.versione || '1') };
  }

  /** I miei modelli e i documenti più recenti di altri eventi, per il menu "Parti da…". */
  function lista(user, p) {
    Users.require(user, 'modificare');
    p = p || {};
    var tipo = p.tipo ? Documenti.tipoValido(p.tipo) : '';
    var modelli = Db.all('modelli').filter(function (m) { return vivo(m) && (!tipo || m.tipo === tipo); })
      .sort(function (a, b) { return String(a.nome).localeCompare(String(b.nome), 'it'); }).map(riassunto);
    var recenti = [];
    if (tipo) {
      var escludi = String(p.escludi_produzione || '');
      Db.all('documenti').filter(function (d) { return d.tipo === tipo && !Util.bool(d.eliminato) && d.progetto_id !== escludi; })
        .sort(function (a, b) { return String(b.aggiornato_il).localeCompare(String(a.aggiornato_il)); })
        .forEach(function (d) {
          if (recenti.length >= 15) return;
          try { Staff.richiediProduzione(user, d.progetto_id); } catch (e) { return; }
          var ev = Documenti.intestazione(d.progetto_id)[0];
          var dati = Documenti.leggi(d);
          if (!ev || !dati) return;
          var n = conta(tipo, forma(tipo, dati));
          if (!n) return;
          recenti.push({ produzione_id: d.progetto_id, titolo: ev.titolo, data: ev.data, voci: n });
        });
    }
    return { modelli: modelli, recenti: recenti };
  }

  /** Contenuto di un modello ({ id }) o di un documento di un altro evento ({ produzione_id, tipo }), in forma di modello. */
  function get(user, p) {
    Users.require(user, 'modificare');
    p = p || {};
    if (p.produzione_id) {
      var tipo = Documenti.tipoValido(p.tipo);
      Staff.richiediProduzione(user, String(p.produzione_id));
      var doc = Db.all('documenti').filter(function (d) { return d.progetto_id === String(p.produzione_id) && d.tipo === tipo && !Util.bool(d.eliminato); })[0];
      var dati = doc ? Documenti.leggi(doc) : null;
      if (!dati) throw new CtrlError('NOT_FOUND', 'Documento non trovato');
      var ev = Documenti.intestazione(String(p.produzione_id))[0];
      return { tipo: tipo, nome: ev ? ev.titolo : '', dati: forma(tipo, dati) };
    }
    var m = trova(p.id);
    var out = riassunto(m);
    out.dati = forma(m.tipo, Documenti.leggi(m) || {});
    if (m.tipo === 'plan') out.catalogo_attivita = Documenti.CATALOGO_ATTIVITA.slice();   // per modificare il modello come un foglio
    return out;
  }

  /** Crea (senza id) o aggiorna nome e contenuto (con id e versione letta). */
  function salva(user, p) {
    Users.require(user, 'modificare');
    p = p || {};
    var tipo = Documenti.tipoValido(p.tipo);
    var nome = nomeValido(p.nome);
    var dati = forma(tipo, p.dati);
    var testo = JSON.stringify(dati);
    if (testo.length > Documenti.MAX_CARATTERI) throw new CtrlError('INVALID', 'Modello troppo grande');
    return Db.withLock(function () {
      var now = Util.nowIso(), m;
      if (p.id) {
        m = trova(p.id);
        if (m.tipo !== tipo) throw new CtrlError('INVALID', 'Tipo del modello diverso');
        if (stessoNome(tipo, nome, m.id)) throw new CtrlError('INVALID', 'Esiste già un modello con questo nome');
        // la versione si controlla PRIMA di scrivere il contenuto: un salvataggio rifiutato non deve toccare nulla
        if (p.versione !== undefined && p.versione !== null && String(p.versione) !== String(m.versione || '0')) {
          throw new CtrlError('CONFLICT', 'Il modello è stato modificato nel frattempo. Riaprilo e riprova.');
        }
        var n = Documenti.scrivi(m, testo);
        m = Db.update('modelli', 'id', m.id, { nome: nome, parti: String(n), voci: String(conta(tipo, dati)), aggiornato_il: now, aggiornato_da: user.email }, p.versione);
        Storico.log(user.email, '', 'modelli', 'aggiorna', m.id, '', { tipo: tipo, nome: nome });
      } else {
        if (stessoNome(tipo, nome)) throw new CtrlError('INVALID', 'Esiste già un modello con questo nome');
        m = Db.insert('modelli', { id: Util.newId('mod'), tipo: tipo, nome: nome, parti: '0', voci: String(conta(tipo, dati)),
          creato_il: now, creato_da: user.email, aggiornato_il: now, aggiornato_da: user.email, versione: '1', eliminato: 'FALSE' });
        var parti = Documenti.scrivi(m, testo);
        m = Db.update('modelli', 'id', m.id, { parti: String(parti) }, null, true);
        Storico.log(user.email, '', 'modelli', 'crea', m.id, '', { tipo: tipo, nome: nome });
      }
      var out = riassunto(m);
      out.dati = dati;
      return out;
    });
  }

  function rinomina(user, p) {
    Users.require(user, 'modificare');
    p = p || {};
    var nome = nomeValido(p.nome);
    return Db.withLock(function () {
      var m = trova(p.id);
      if (stessoNome(m.tipo, nome, m.id)) throw new CtrlError('INVALID', 'Esiste già un modello con questo nome');
      var prima = m.nome;
      m = Db.update('modelli', 'id', m.id, { nome: nome, aggiornato_il: Util.nowIso(), aggiornato_da: user.email }, p.versione);
      Storico.log(user.email, '', 'modelli', 'rinomina', m.id, prima, nome);
      return riassunto(m);
    });
  }

  function duplica(user, p) {
    Users.require(user, 'modificare');
    var m = trova(p && p.id);
    var base = String(m.nome).slice(0, MAX_NOME - 10) + ' (copia)', nome = base;
    for (var i = 2; stessoNome(m.tipo, nome); i++) nome = String(m.nome).slice(0, MAX_NOME - 12) + ' (copia ' + i + ')';
    return salva(user, { tipo: m.tipo, nome: nome, dati: Documenti.leggi(m) || {} });
  }

  function elimina(user, p) {
    Users.require(user, 'modificare');
    return Db.withLock(function () {
      var m = trova(p && p.id);
      Db.update('modelli', 'id', m.id, { eliminato: 'TRUE', aggiornato_il: Util.nowIso(), aggiornato_da: user.email });
      Storico.log(user.email, '', 'modelli', 'elimina', m.id, m.nome, '');
      return { id: m.id, eliminato: true };
    });
  }

  return { lista: lista, get: get, salva: salva, rinomina: rinomina, duplica: duplica, elimina: elimina, forma: forma };
})();

// ===== 29_Push.js =====
/**
 * CTRL · Notifiche push (0.19.0).
 *
 * - Ogni telefono che attiva le notifiche è una riga della tabella `push` (una per `endpoint`). Nessuna riga si cancella: `attivo`.
 * - Ogni sera alle 18:00 (trigger `pushPromemoria`) si guardano gli eventi attivi di DOMANI e per ciascuno parte una notifica:
 *     titolo  "Domani · <evento>"
 *     testo   "Load-in 16:00" + "Tecnici: A, B" (oppure "Nessun tecnico assegnato")
 *   La ricevono i tecnici con un turno quel giorno E sempre l'Owner e chi ha ruolo Production (oggi Alessio e Cesare), anche se non sono
 *   assegnati. Il ruolo, non il nome, decide: se cambia chi fa produzione, cambia chi riceve.
 * - Load-in: prima l'orario "Load-in" scritto nel Production Plan, poi quello della giornata se l'evento arriva da Cantelmo PRODUZIONE
 *   (lì l'orario è già il load-in) o se la descrizione dice "Load-in hh:mm"; altrimenti l'orario d'inizio, scritto "Inizio hh:mm".
 * - L'invio vero lo fa una funzione Netlify (libreria web-push, chiave VAPID privata solo lì). Apps Script la chiama con un segreto
 *   condiviso. Proprietà dello script: PUSH_URL, PUSH_SECRET, VAPID_PUBLIC (nessun segreto nel repository).
 * - Il promemoria di un giorno parte una sola volta (config `push_promemoria`): un secondo trigger alle 19:00 riprova se alle 18:00 l'invio è fallito.
 */
var Push = (function () {
  var MAX_INVII = 150;
  var HOST_PUSH = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/i;

  function configurato_() {
    return !!(Config.get('PUSH_URL') && Config.get('PUSH_SECRET') && Config.get('VAPID_PUBLIC'));
  }

  function attivo_(r) { return Util.bool(r.attivo); }

  function utenteAttivo_(u) {
    if (!u || !Util.bool(u.attivo) || Util.bool(u.eliminato)) return false;
    return !(u.scade_il && String(u.scade_il) < Util.today());
  }

  function hostDi_(endpoint) {
    var m = /^https:\/\/([^\/:?#]+)(?::\d+)?\//.exec(String(endpoint || ''));
    return m ? m[1] : '';
  }

  /** I telefoni (sottoscrizioni attive) di una persona. */
  function dispositiviDi_(email) {
    var e = Util.normEmail(email);
    return Db.all('push').filter(function (r) { return attivo_(r) && Util.normEmail(r.email) === e; });
  }

  /** Riga di un telefono per il frontend (senza chiavi). questo = è il telefono che sta chiedendo. */
  function pubblico_(r, endpoint) {
    return { id: r.id, dispositivo: r.dispositivo, creato_il: r.creato_il, ultimo_invio: r.ultimo_invio, errore: r.errore, questo: !!endpoint && r.endpoint === endpoint };
  }

  function ricevePerSempre_(u) {
    var r = Users.ruoloDi(u);
    return r === 'OWNER' || r === 'PRODUCTION';
  }

  /** Stato per la schermata Notifiche: server pronto? chiave pubblica, telefoni di chi chiede (p.endpoint = quello in uso). */
  function stato(user, p) {
    var endpoint = String((p && p.endpoint) || '');
    return {
      configurato: configurato_(),
      pubblica: configurato_() ? Config.get('VAPID_PUBLIC') : '',
      sempre: ricevePerSempre_(user),
      dispositivi: dispositiviDi_(user.email).map(function (r) { return pubblico_(r, endpoint); })
    };
  }

  function salva(user, p) {
    if (!configurato_()) throw new CtrlError('INVALID', 'Le notifiche non sono ancora attive su questo server.');
    var endpoint = String((p && p.endpoint) || '');
    var keys = (p && p.keys) || {};
    var p256dh = String(keys.p256dh || ''), auth = String(keys.auth || '');
    if (endpoint.length > 700 || !HOST_PUSH.test(hostDi_(endpoint))) throw new CtrlError('INVALID', 'Indirizzo di notifica non valido.');
    if (!/^[\w-]{20,200}$/.test(p256dh) || !/^[\w-]{10,60}$/.test(auth)) throw new CtrlError('INVALID', 'Chiavi di notifica non valide.');
    var nome = Util.text(p.dispositivo, 80);
    var email = Util.normEmail(user.email);
    return Db.withLock(function () {
      var now = Util.nowIso();
      var r = Db.find('push', 'endpoint', endpoint);
      var patch = { email: email, p256dh: p256dh, auth: auth, dispositivo: nome, attivo: 'TRUE', errore: '', aggiornato_il: now };
      if (r) Db.update('push', 'id', r.id, patch);
      else r = Db.insert('push', Object.assign({ id: Util.newId('psh'), endpoint: endpoint, creato_il: now }, patch));
      Storico.log(email, '', 'push', 'attivate', r.id, '', nome);
      return stato(user, { endpoint: endpoint });
    });
  }

  function rimuovi(user, p) {
    var endpoint = String((p && p.endpoint) || '');
    return Db.withLock(function () {
      var r = Db.find('push', 'endpoint', endpoint);
      if (r && attivo_(r) && Util.normEmail(r.email) === Util.normEmail(user.email)) {
        Db.update('push', 'id', r.id, { attivo: 'FALSE', aggiornato_il: Util.nowIso() });
        Storico.log(user.email, '', 'push', 'disattivate', r.id, r.dispositivo, '');
      }
      return stato(user);
    });
  }

  /** Chiama la funzione Netlify: invii = [{ riga, notifica }]. Ritorna per ogni invio { stato: ok|gone|errore, codice }. */
  function invia_(invii) {
    if (!invii.length) return [];
    var corpo = {
      invii: invii.map(function (x) {
        return { sub: { endpoint: x.riga.endpoint, keys: { p256dh: x.riga.p256dh, auth: x.riga.auth } }, notifica: x.notifica };
      })
    };
    var resp = UrlFetchApp.fetch(Config.require('PUSH_URL'), {
      method: 'post', contentType: 'application/json', headers: { 'x-ctrl-secret': Config.require('PUSH_SECRET') },
      payload: JSON.stringify(corpo), muteHttpExceptions: true
    });
    var code = resp.getResponseCode();
    var dati;
    try { dati = JSON.parse(resp.getContentText()); } catch (e) { dati = null; }
    if (code !== 200 || !dati || !Array.isArray(dati.risultati) || dati.risultati.length !== invii.length) {
      throw new CtrlError('SERVER', 'Il servizio notifiche non risponde (' + code + ').');
    }
    return dati.risultati;
  }

  /** Scrive l'esito di ogni invio sulle righe: telefoni non più validi (gone) si disattivano. */
  function registraEsiti_(invii, risultati) {
    var ok = 0, gone = 0, errori = 0;
    Db.withLock(function () {
      var now = Util.nowIso();
      invii.forEach(function (x, i) {
        var s = risultati[i] && risultati[i].stato;
        if (s === 'ok') { ok++; Db.update('push', 'id', x.riga.id, { ultimo_invio: now, errore: '' }); }
        else if (s === 'gone') { gone++; Db.update('push', 'id', x.riga.id, { attivo: 'FALSE', errore: 'non più valida', aggiornato_il: now }); }
        else { errori++; Db.update('push', 'id', x.riga.id, { errore: Util.text('errore ' + ((risultati[i] && risultati[i].codice) || ''), 60) }); }
      });
    });
    return { ok: ok, gone: gone, errori: errori };
  }

  /** Notifica di prova ai telefoni di chi la chiede. */
  function prova(user) {
    if (!configurato_()) throw new CtrlError('INVALID', 'Le notifiche non sono ancora attive su questo server.');
    var righe = dispositiviDi_(user.email);
    if (!righe.length) throw new CtrlError('INVALID', 'Attiva prima le notifiche su questo telefono.');
    var cache = CacheService.getScriptCache(), chiave = 'push_prova_' + Util.normEmail(user.email);
    if (cache.get(chiave)) throw new CtrlError('INVALID', 'Aspetta qualche secondo prima di una nuova prova.');
    cache.put(chiave, '1', 20);
    var notifica = { title: 'CTRL · prova', body: 'Se leggi questo messaggio, le notifiche funzionano.', url: '/#/', tag: 'ctrl-prova' };
    var invii = righe.map(function (r) { return { riga: r, notifica: notifica }; });
    return registraEsiti_(invii, invia_(invii));
  }

  /** "Load-in hh:mm" scritto nella descrizione dell'evento (o ''). */
  function loadInDescrizione_(testo) {
    var m = /\bload\s*-?\s*in\b[^0-9]{0,20}(\d{1,2})\s*[:.h]\s*(\d{2})/i.exec(String(testo || ''));
    if (!m || +m[1] > 23 || +m[2] > 59) return '';
    return ('0' + m[1]).slice(-2) + ':' + m[2];
  }

  /** Orario da mostrare per una giornata: { etichetta, ora }. */
  function orario_(e, g, plan) {
    var inPlan = plan && plan.load_in;
    if (inPlan) return { etichetta: 'Load-in', ora: inPlan };
    var daCantelmo = /cantelmo/.test(String(e.fonti || ''));
    var ora = g.ora_inizio || '';
    if (ora && daCantelmo) return { etichetta: 'Load-in', ora: ora };
    var desc = loadInDescrizione_(e.descrizione);
    if (desc) return { etichetta: 'Load-in', ora: desc };
    if (ora) return { etichetta: 'Inizio', ora: ora };
    return { etichetta: '', ora: '' };
  }

  /**
   * I messaggi di una giornata: uno per evento attivo. Non scrive e non invia nulla.
   * ogni messaggio: { evento_id, titolo, data, ora, etichetta, tecnici: [nomi], destinatari: [email], notifica }
   */
  function messaggi(data) {
    var eventi = {}, piani = {};
    Db.all('eventi').forEach(function (e) { eventi[e.id] = e; });
    var turniDelGiorno = {};
    Db.all('turni').forEach(function (t) {
      if (Util.bool(t.eliminato)) return;
      (turniDelGiorno[t.giorno_id] = turniDelGiorno[t.giorno_id] || []).push(t);
    });
    var sempre = Db.all('utenti').filter(function (u) { return utenteAttivo_(Users.byEmail(u.email)) && ricevePerSempre_(Users.byEmail(u.email)); })
      .map(function (u) { return Util.normEmail(u.email); });
    var adminEmail = Util.normEmail(Users.adminEmail());
    if (adminEmail && sempre.indexOf(adminEmail) < 0) sempre.push(adminEmail);

    var out = [];
    Db.all('giorni').forEach(function (g) {
      if (Util.bool(g.eliminato) || g.data !== data || g.stato === 'fuori_calendario') return;
      var e = eventi[g.evento_id];
      if (!e || !Events.visibile(e)) return;
      if (e.progetto_id && !(e.progetto_id in piani)) piani[e.progetto_id] = Documenti.orariPlan(e.progetto_id);
      var plan = e.progetto_id ? (piani[e.progetto_id][data] || null) : null;
      var o = orario_(e, g, plan);

      var tecnici = [], emailTecnici = [];
      (turniDelGiorno[g.id] || []).forEach(function (t) {
        var em = Util.normEmail(t.email);
        var u = Users.byEmail(em);
        if (!utenteAttivo_(u) || emailTecnici.indexOf(em) >= 0) return;
        emailTecnici.push(em);
        tecnici.push({ email: em, nome: Staff.nomeDi(u) });
      });
      tecnici.sort(function (a, b) { return a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0; });

      var destinatari = emailTecnici.slice();
      sempre.forEach(function (em) { if (destinatari.indexOf(em) < 0) destinatari.push(em); });

      var riga1 = o.ora ? o.etichetta + ' ' + o.ora : 'Orario da definire';
      var riga2 = tecnici.length ? 'Tecnici: ' + tecnici.map(function (t) { return t.nome; }).join(', ') : 'Nessun tecnico assegnato';
      out.push({
        evento_id: e.id, titolo: e.titolo, data: data, ora: o.ora, etichetta: o.etichetta,
        tecnici: tecnici.map(function (t) { return t.nome; }), destinatari: destinatari,
        notifica: { title: Util.text('Domani · ' + e.titolo, 90), body: riga1 + '\n' + riga2, url: '/#/e/' + e.id, tag: 'ctrl-' + e.id + '-' + data }
      });
    });
    out.sort(function (a, b) { return (a.ora || '99:99') + a.titolo < (b.ora || '99:99') + b.titolo ? -1 : 1; });
    return out;
  }

  /** Per l'Owner: cosa partirebbe stasera, senza inviare. */
  function anteprima(user, p) {
    Users.require(user, 'impostazioni');
    var domani = Util.addDays(Util.today(), 1);
    var base = messaggi(domani).map(function (m) {
      var righe = [];
      m.destinatari.forEach(function (em) { dispositiviDi_(em).forEach(function (r) { righe.push(r); }); });
      return { evento_id: m.evento_id, titolo: m.notifica.title, testo: m.notifica.body, destinatari: m.destinatari.length, telefoni: righe.length };
    });
    return { data: domani, configurato: configurato_(), messaggi: base, gia_inviato: Settings.getRaw('push_promemoria') === domani };
  }

  /** Il promemoria della sera: chiamato dal trigger. opts.oggi / opts.forza servono ai test. */
  function promemoria(opts) {
    opts = opts || {};
    if (!configurato_()) return { saltato: 'non configurato' };
    var domani = Util.addDays(opts.oggi || Util.today(), 1);
    if (!opts.forza && Settings.getRaw('push_promemoria') === domani) return { saltato: 'già inviato', per: domani };
    var msgs = messaggi(domani);
    var invii = [], visti = {};
    msgs.forEach(function (m) {
      m.destinatari.forEach(function (em) {
        dispositiviDi_(em).forEach(function (r) {
          var k = r.id + '|' + m.evento_id;
          if (visti[k]) return;
          visti[k] = true;
          invii.push({ riga: r, notifica: m.notifica });
        });
      });
    });
    if (invii.length > MAX_INVII) invii = invii.slice(0, MAX_INVII);
    var esito = { ok: 0, gone: 0, errori: 0 };
    if (invii.length) esito = registraEsiti_(invii, invia_(invii));
    Db.withLock(function () {
      Settings.setRaw('push_promemoria', domani);
      Storico.log('sistema', '', 'push', 'promemoria', domani, '', JSON.stringify({ eventi: msgs.length, invii: invii.length, ok: esito.ok, gone: esito.gone, errori: esito.errori }));
    });
    return { per: domani, eventi: msgs.length, invii: invii.length, ok: esito.ok, gone: esito.gone, errori: esito.errori };
  }

  return { stato: stato, salva: salva, rimuovi: rimuovi, prova: prova, anteprima: anteprima, messaggi: messaggi, promemoria: promemoria,
    loadInDescrizione: loadInDescrizione_ };
})();

// ===== 80_Api.js =====
/**
 * CTRL · Punto di ingresso dell'API.
 *
 * Il frontend invia POST con corpo JSON in text/plain (evita il preflight CORS,
 * che Apps Script non gestisce): { action, token, payload }.
 * Risposta: { ok: true, data } oppure { ok: false, error: { code, message } }.
 */
var ACTIONS = {
  'auth.requestCode': { pub: true, fn: function (u, p) { return Auth.requestCode(p); } },
  'auth.verifyCode': { pub: true, fn: function (u, p) { return Auth.verifyCode(p); } },
  'accesso.richiedi': { pub: true, fn: function (u, p) { return Richieste.crea(p); } },
  'auth.me': { fn: function (u) { return Users.publicProfile(u); } },
  'auth.logout': { fn: function (u, p, token) { return Auth.logout(token); } },
  // avvio dell'app in una sola chiamata: profilo, impostazioni ed elenco eventi (prima erano tre chiamate in fila)
  'app.avvio': { fn: function (u) { return { utente: Users.publicProfile(u), impostazioni: Settings.get(), eventi: Events.list(u, {}) }; } },

  'eventi.list': { fn: function (u, p) { return Events.list(u, p); } },
  'eventi.get': { fn: function (u, p) { return Events.get(u, p); } },
  'eventi.create': { fn: function (u, p) { return Events.create(u, p); } },
  'eventi.update': { fn: function (u, p) { return Events.update(u, p); } },
  'eventi.calendario': { fn: function (u, p) { return Events.calendario(u, p); } },
  'eventi.unisci': { fn: function (u, p) { return Events.unisciCalendari(u, p); } },
  'eventi.separa': { fn: function (u, p) { return Events.separaCalendari(u, p); } },
  'eventi.diversi': { fn: function (u, p) { return Events.diversi(u, p); } },
  'eventi.stato': { fn: function (u, p) { return Events.setStato(u, p); } },
  'eventi.elimina': { fn: function (u, p) { return Events.elimina(u, p); } },

  'allegati.carica': { fn: function (u, p) { return Allegati.carica(u, p); } },
  'allegati.scarica': { fn: function (u, p) { return Allegati.scarica(u, p); } },
  'allegati.elimina': { fn: function (u, p) { return Allegati.elimina(u, p); } },

  'produzione.assicura': { fn: function (u, p) { return Produzioni.assicura(u, p); } },
  'produzione.collega': { fn: function (u, p) { return Produzioni.collega(u, p); } },
  'produzione.scollega': { fn: function (u, p) { return Produzioni.scollega(u, p); } },
  'documento.get': { fn: function (u, p) { return Documenti.get(u, p); } },
  'documento.salva': { fn: function (u, p) { return Documenti.salva(u, p); } },
  'documento.pdf': { fn: function (u, p) { return Documenti.salvaPdf(u, p); } },
  'modelli.lista': { fn: function (u, p) { return Modelli.lista(u, p); } },
  'modelli.get': { fn: function (u, p) { return Modelli.get(u, p); } },
  'modelli.salva': { fn: function (u, p) { return Modelli.salva(u, p); } },
  'modelli.rinomina': { fn: function (u, p) { return Modelli.rinomina(u, p); } },
  'modelli.duplica': { fn: function (u, p) { return Modelli.duplica(u, p); } },
  'modelli.elimina': { fn: function (u, p) { return Modelli.elimina(u, p); } },

  'sync.run': { fn: function (u) { Users.require(u, 'impostazioni'); return CalendarSync.run(u.email); } },

  'impostazioni.get': { fn: function () { return Settings.get(); } },
  'impostazioni.lista': { fn: function (u, p) { return Settings.saveList(u, p); } },

  'utenti.list': { fn: function (u) { return Users.list(u); } },
  'utenti.save': { fn: function (u, p) { return Users.save(u, p); } },
  'utenti.elimina': { fn: function (u, p) { return Users.elimina(u, p); } },
  'utenti.proroga': { fn: function (u, p) { return Users.proroga(u, p); } },
  'utenti.sessioni': { fn: function (u, p) { Users.require(u, 'impostazioni'); return Auth.sessionsOf(Util.normEmail(p.email)); } },
  'utenti.disconnetti': { fn: function (u, p) { Users.require(u, 'impostazioni'); return Auth.revoke(u, Util.normEmail(p.email), p.id); } },

  'staff.evento': { fn: function (u, p) { return Staff.lista(u, p); } },
  'staff.gestisci': { fn: function (u, p) { return Staff.gestisci(u, p); } },

  'staff.verifica': { fn: function (u, p) { return Turni.verifica(u, p); } },
  'turni.salva': { fn: function (u, p) { return Turni.salva(u, p); } },

  'report.righe': { fn: function (u, p) { return Report.righe(u, p); } },
  'report.statistiche': { fn: function (u, p) { return Report.statistiche(u, p); } },

  'giorni.salva': { fn: function (u, p) { return Giorni.salva(u, p); } },
  'giorni.calendario': { fn: function (u, p) { return Giorni.calendario(u, p); } },
  'giorni.aggiungi': { fn: function (u, p) { return Giorni.aggiungi(u, p); } },
  'giorni.rimuovi': { fn: function (u, p) { return Giorni.rimuovi(u, p); } },

  'push.stato': { fn: function (u, p) { return Push.stato(u, p); } },
  'push.salva': { fn: function (u, p) { return Push.salva(u, p); } },
  'push.rimuovi': { fn: function (u, p) { return Push.rimuovi(u, p); } },
  'push.prova': { fn: function (u) { return Push.prova(u); } },
  'push.anteprima': { fn: function (u, p) { return Push.anteprima(u, p); } },

  'accesso.richieste': { fn: function (u) { return Richieste.lista(u); } },
  'accesso.gestisci': { fn: function (u, p) { return Richieste.gestisci(u, p); } },
  'accessi.list': { fn: function (u, p) { return Accessi.list(u, p); } }
};

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Esegue un'azione: separato da doPost per poterlo testare. */
function handleRequest(body) {
  var req;
  try {
    req = typeof body === 'string' ? JSON.parse(body) : body;
  } catch (e) {
    return { ok: false, error: { code: 'INVALID', message: 'Richiesta non valida' } };
  }
  try {
    if (!req || typeof req.action !== 'string' || !ACTIONS.hasOwnProperty(req.action)) {
      throw new CtrlError('INVALID', 'Azione sconosciuta');
    }
    var def = ACTIONS[req.action];
    var payload = req.payload && typeof req.payload === 'object' ? req.payload : {};
    // ogni richiesta parte da fogli riletti; la cache si svuota PRIMA dell'autenticazione, così le tabelle
    // lette per verificare la sessione (utenti) servono anche all'azione senza una seconda lettura
    Db.clearCache();
    var user = def.pub ? null : Auth.current(req.token);
    var data = def.fn(user, payload, req.token);
    return { ok: true, data: data };
  } catch (err) {
    if (err instanceof CtrlError) {
      var out = { ok: false, error: { code: err.code, message: err.message } };
      if (err.code === 'CONFLICT' && err.extra) out.error.attuale = err.extra.attuale ? { versione: err.extra.attuale.versione } : null;
      if (err.code === 'DOPPIONE' && err.extra) out.error.doppione = err.extra.doppione;
      return out;
    }
    console.error('CTRL errore interno', req && req.action, err && err.stack || err);
    return { ok: false, error: { code: 'SERVER', message: 'Errore interno. Riprova; se continua, avvisa l\'amministratore.' } };
  }
}

function doPost(e) {
  var body = e && e.postData ? e.postData.contents : '';
  return jsonOut(handleRequest(body));
}

/** Verifica rapida dal browser: mostra solo che l'API è attiva, nessun dato. */
function doGet() {
  return jsonOut({ ok: true, data: { servizio: 'CTRL API', versione: CTRL_VERSION, ambiente: Config.get('ENV', '?') } });
}

// ===== 90_Setup.js =====
/**
 * CTRL · Installazione e manutenzione automatica.
 *
 * Da eseguire UNA volta dall'editor Apps Script (menu "Esegui"):
 *   - setupProduzione()  nel progetto "CTRL API"
 *   - setupTest()        nel progetto "CTRL API TEST"
 * Sono idempotenti: rieseguirle non cancella dati, aggiunge solo ciò che manca.
 */
var ENVIRONMENTS = {
  prod: {
    ENV: 'prod',
    DB_ID: '1QULIEIzC0ckd7oZ9aeNvyObtM3vNA-5P-hEVDBQpO4I',
    EVENTI_ID: '1tm4vwnFy7DuOI7WKOhBwO-5V8e58njld',
    FESTIVAL_ID: '10DavyTdm5PDRGJoFzHgJqJjNydEw_DQM',
    BACKUP_ID: '1Dpcp7dkr_KGV6t_yYPNxJAkjjLt7-l1H',
    CALENDAR_ID: 's0qardtva2jj8r09ihdl0gh1qc@group.calendar.google.com',                                        // CoolClub PRODUZIONE (sola lettura)
    CALENDAR_ID_CANTELMO: '8af8e3910c097743e5f061ea800fb4df4914de1ac7365c6c5fe892fb39d3c0df@group.calendar.google.com',   // Cantelmo PRODUZIONE (sola lettura)
    // Notifiche push: funzione Netlify che invia e chiave pubblica VAPID (non segreti). Il segreto PUSH_SECRET si imposta a mano nelle
    // Proprietà script e mai qui: senza di esso le notifiche restano spente.
    PUSH_URL: 'https://ctrl-leo.netlify.app/.netlify/functions/push-invia',
    VAPID_PUBLIC: 'BIRn79s8lzweKuwM_ooubet31Rgq4UFuR6Q3EEjfHpDsSskmaHt4DNiG4iCcV8Oi6I_PW6Z4sp0ruQGDgWTOSAo'
  },
  test: {
    ENV: 'test',
    DB_ID: '1LGIPUlgNmDBmDX5HkJ3r_67IMnd_zeoRGhZxdNQe-bM',
    EVENTI_ID: '17x8B43it-ZGY9XAk5J2RswHak-UGL_aI',
    FESTIVAL_ID: '1qFvBZKd8V2Wv6VISeC_KmHnx6U9Hfqc0',
    BACKUP_ID: '1spPomhPXAVE41odgK1aAkCi56fNDZmCm',
    // Il test legge gli stessi calendari (sola lettura): i dati scritti restano nel database di test.
    CALENDAR_ID: 's0qardtva2jj8r09ihdl0gh1qc@group.calendar.google.com',
    CALENDAR_ID_CANTELMO: '8af8e3910c097743e5f061ea800fb4df4914de1ac7365c6c5fe892fb39d3c0df@group.calendar.google.com'
  }
};

function setupProduzione() { return setup_('prod'); }
function setupTest() { return setup_('test'); }

function setup_(env) {
  var conf = ENVIRONMENTS[env];
  var admin = Session.getEffectiveUser().getEmail();
  var props = {};
  Object.keys(conf).forEach(function (k) { props[k] = conf[k]; });
  props.ADMIN_EMAIL = Util.normEmail(admin);
  Config.setAll(props);
  Db.clearCache();

  var log = [];
  var ss = SpreadsheetApp.openById(conf.DB_ID);
  ss.setSpreadsheetTimeZone(CTRL_TZ);
  log.push('Fuso orario del foglio: ' + CTRL_TZ);

  Object.keys(SCHEMA).forEach(function (name) {
    var cols = SCHEMA[name];
    var sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      log.push('Creata tabella ' + name);
    }
    var lastCol = Math.max(sh.getLastColumn(), 1);
    var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    var added = [];
    cols.forEach(function (c) {
      if (head.indexOf(c) < 0) {
        var pos = head.filter(function (h) { return h; }).length + 1;
        sh.getRange(1, pos).setValue(c);
        head[pos - 1] = c;
        added.push(c);
      }
    });
    if (added.length) log.push(name + ': aggiunte colonne ' + added.join(', '));
    var width = head.filter(function (h) { return h; }).length;
    sh.getRange(1, 1, sh.getMaxRows(), width).setNumberFormat('@');
    sh.getRange(1, 1, 1, width).setFontWeight('bold');
    sh.setFrozenRows(1);
  });

  // Rimuove il foglio iniziale vuoto creato con il file.
  // Il nome si legge prima di eliminare: dopo deleteSheet il foglio non è più utilizzabile.
  ss.getSheets().forEach(function (sh) {
    var nome = sh.getName();
    if (!SCHEMA[nome] && ss.getSheets().length > 1 && sh.getLastRow() <= 2) {
      ss.deleteSheet(sh);
      log.push('Rimosso foglio iniziale ' + nome);
    }
  });

  Db.clearCache();
  if (!Db.find('utenti', 'email', props.ADMIN_EMAIL)) {
    Db.insert('utenti', {
      id: Util.newId('usr'), email: props.ADMIN_EMAIL, nome: Users.nomeOwner(''), ruolo: 'OWNER', puo_caricare: 'TRUE',
      puo_modificare: 'TRUE', attivo: 'TRUE', creato_il: Util.nowIso(), aggiornato_il: Util.nowIso(), versione: '1'
    });
    log.push('Creato proprietario ' + props.ADMIN_EMAIL);
  }
  migraRuoli_(log);
  migraColori_(log);
  migraNomeOwner_(log);
  migraGiorni_(log);
  migraEliminati_(log);
  if (!Settings.getRaw('schema_versione')) Settings.setRaw('schema_versione', String(SCHEMA_VERSION));

  installTriggers_();
  log.push('Attività automatiche: sincronizzazione ogni ora, backup ogni lunedì, pulizia sessioni ogni notte, promemoria push alle 18:00');

  var res = CalendarSync.run('setup');
  log.push('Prima sincronizzazione: ' + JSON.stringify(res));

  console.log(log.join('\n'));
  return log;
}

/**
 * 0.16.0: gli eventi che la sincronizzazione aveva messo "annullato" (spariti dal Calendar) vengono tolti dal sito ("eliminato"),
 * come fa ora la sincronizzazione. Idempotente. Gli "annullato" impostati da una persona restano come sono.
 */
function migraEliminati_(log) {
  var n = 0;
  Db.all('eventi').forEach(function (e) {
    if (e.origine !== 'calendar' || e.stato !== 'annullato' || e.aggiornato_da !== 'calendar') return;
    Db.update('eventi', 'id', e.id, { stato: 'eliminato' }, null, true);
    Storico.log('calendar', e.id, 'evento', 'eliminato', e.id, 'annullato', 'eliminato');
    n++;
  });
  if (n) log.push('Eventi "annullato" tolti dal sito: ' + n);
}

/**
 * Riscrive i ruoli vecchi (ADMIN, COLLABORATORE, LETTURA) in OWNER / PRODUCTION / VIEWER.
 * Idempotente. Chi perde permessi (altri ADMIN) viene disconnesso. Il proprietario è solo ADMIN_EMAIL.
 */
function migraRuoli_(log) {
  Db.clearCache();
  Db.all('utenti').forEach(function (u) {
    var nuovo = Users.ruoloDi(u);
    var daScrivere = u.ruolo !== nuovo;
    if (!daScrivere) return;
    var prima = JSON.parse(JSON.stringify(u));
    var rw = nuovo === 'VIEWER' ? 'FALSE' : 'TRUE';
    Db.update('utenti', 'email', u.email, { ruolo: nuovo, puo_caricare: rw, puo_modificare: rw, aggiornato_il: Util.nowIso() });
    Storico.log('setup', '', 'utenti', 'ruolo_migrato', u.email, prima.ruolo, nuovo);
    if (String(prima.ruolo).toUpperCase() === 'ADMIN' && nuovo !== 'OWNER') Auth.revokeAll(u.email);
    log.push('Ruolo ' + u.email + ': ' + prima.ruolo + ' → ' + nuovo);
  });
}

/** Dà un colore a chi non ne ha ancora (il meno usato). Idempotente: non cambia i colori già assegnati. */
function migraColori_(log) {
  Db.clearCache();
  Db.all('utenti').forEach(function (u) {
    if (COLORI_UTENTE.indexOf(u.colore) >= 0) return;
    var c = Users.scegliColore(Util.normEmail(u.email));
    Db.update('utenti', 'email', u.email, { colore: c }, null, true);
    log.push('Colore ' + u.email + ': ' + c);
  });
}

function installTriggers_() {
  var wanted = { syncOraria: true, backupSettimanale: true, puliziaNotturna: true, pushPromemoria: true };
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (wanted[t.getHandlerFunction()]) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncOraria').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('backupSettimanale').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(4).create();
  ScriptApp.newTrigger('puliziaNotturna').timeBased().everyDays(1).atHour(3).create();
  // promemoria della sera prima: 18:00, e alle 19:00 un secondo tentativo (non reinvia se il primo è andato a buon fine)
  ScriptApp.newTrigger('pushPromemoria').timeBased().everyDays(1).atHour(18).create();
  ScriptApp.newTrigger('pushPromemoria').timeBased().everyDays(1).atHour(19).create();
}

/** Attività automatiche (trigger). */
function syncOraria() {
  try { CalendarSync.run(''); }
  catch (e) { Settings.setRaw('sync_esito', { errore: String(e.message || e) }); throw e; }
}

function backupSettimanale() { return Backup.run(); }

/** Ogni sera: notifica degli eventi di domani (load-in e tecnici). */
function pushPromemoria() {
  try { return Push.promemoria(); }
  catch (e) { console.error('Promemoria push non inviato: ' + (e && e.message || e)); throw e; }
}

/** Ogni notte: sessioni scadute, accessi scaduti, registro oltre 180 giorni. */
function puliziaNotturna() {
  return { sessioni: Auth.purgeExpired(), scaduti: Auth.closeExpiredUsers(), registro: Accessi.purge() };
}

var Backup = (function () {
  var KEEP = 8;
  function run() {
    var folder = DriveApp.getFolderById(Config.require('BACKUP_ID'));
    var src = DriveApp.getFileById(Config.require('DB_ID'));
    var name = 'CTRL backup ' + Utilities.formatDate(new Date(), CTRL_TZ, 'yyyy-MM-dd HH.mm');
    src.makeCopy(name, folder);
    var files = [];
    var it = folder.getFiles();
    while (it.hasNext()) {
      var f = it.next();
      if (f.getName().indexOf('CTRL backup ') === 0) files.push(f);
    }
    files.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
    files.slice(KEEP).forEach(function (f) { f.setTrashed(true); });
    return { creato: name, conservati: Math.min(files.length, KEEP) };
  }
  return { run: run };
})();

/** Il proprietario si chiama col suo nome (non "Admin" o "Owner"): lo vedono anche gli altri tecnici. Idempotente. */
function migraNomeOwner_(log) {
  Db.clearCache();
  var u = Db.find('utenti', 'email', Util.normEmail(Users.adminEmail()));
  if (!u) return;
  var nome = Users.nomeOwner(u.nome);
  if (nome === String(u.nome || '').trim()) return;
  Db.update('utenti', 'email', u.email, { nome: nome, aggiornato_il: Util.nowIso() }, null, true);
  log.push('Nome del proprietario: ' + nome);
}

/**
 * Dalla 0.11.0 ogni evento ha le sue giornate e ogni assegnazione confermata i suoi turni. Per gli eventi già presenti
 * si creano le giornate dalle date del Calendar e un turno per ogni persona già assegnata. Non modifica né toglie nulla:
 * idempotente, rieseguirla non cambia niente.
 */
function migraGiorni_(log) {
  Db.clearCache();
  var prima = Db.all('giorni').length, turniPrima = Db.all('turni').length;
  Db.withLock(function () { Turni.riallineaTutti('setup'); });
  var g = Db.all('giorni').length - prima, t = Db.all('turni').length - turniPrima;
  if (g || t) log.push('Giornate create: ' + g + ' · turni creati: ' + t);
}
