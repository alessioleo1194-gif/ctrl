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
