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
