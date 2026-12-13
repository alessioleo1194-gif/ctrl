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
