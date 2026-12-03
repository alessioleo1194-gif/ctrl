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
