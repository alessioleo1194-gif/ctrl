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
