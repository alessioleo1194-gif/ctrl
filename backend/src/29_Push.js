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
