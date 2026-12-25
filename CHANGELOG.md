# Registro delle modifiche

## 0.19.2 · Campanella delle notifiche nascosta per ora

- Su richiesta di Alessio la campanella non compare più nella barra, per nessuno: le notifiche push si riprendono più avanti. Il codice resta; per riaccenderla basta `NOTIFICHE_VISIBILI = true` in `app/js/config.js`.
- Test: la campanella non c'è nella barra; i test delle notifiche continuano a girare. Corretto un test delle statistiche con una data fissa (20/11), uscita dalla finestra di 30 giorni della sincronizzazione: ora usa date relative. Solo app (`sw.js` 0.19.2): Apps Script non cambia.

## 0.19.1 · Correzione: finestra Notifiche bloccata se il service worker non è pronto

- Se il service worker non era registrato (prima apertura, registrazione non riuscita) la finestra Notifiche restava su «Caricamento…» per sempre. Ora dopo 6 secondi smette di aspettare: si apre comunque e, se si prova ad attivare, dice «L'app non è ancora pronta per le notifiche: chiudi CTRL, riaprila e riprova».
- Test: unit (attesa che scade, sottoscrizione assente senza errore) ed e2e (finestra aperta e messaggio). Solo app (`sw.js` 0.19.1): Apps Script non cambia.

## 0.19.0 · Notifiche push: promemoria della sera prima

- **Ogni sera alle 18:00** parte una notifica per ogni evento di domani: «Domani · <evento>», con il **load-in** e i **tecnici** incaricati («Nessun tecnico assegnato» se mancano).
  La ricevono i tecnici con un turno quel giorno **e sempre l'Owner e chi ha ruolo Production** (oggi Alessio e Cesare), anche se non sono assegnati. Conta il ruolo, non il nome.
  Un secondo tentativo alle 19:00 riprova solo se alle 18:00 l'invio è fallito (il promemoria di un giorno parte una volta sola).
- **Load-in**: prima quello scritto nel Production Plan, poi quello della giornata se l'evento arriva da Cantelmo PRODUZIONE, poi un «Load-in hh:mm» nella descrizione; altrimenti l'orario d'inizio, scritto «Inizio».
- **Campanella** nella barra (per tutti, anche i tecnici): attiva o disattiva le notifiche su quel telefono, invia una notifica di prova, elenca i telefoni attivi. L'Owner vede anche cosa partirebbe stasera. Su iPhone spiega che serve prima «Aggiungi alla schermata Home».
- Il tocco sulla notifica apre CTRL sull'evento. Il service worker mostra sempre una notifica a ogni push (Safari revoca il permesso a chi non lo fa).
- **Invio**: funzione Netlify `netlify/functions/push-invia.mjs` (libreria `web-push` 4.0.0, versione bloccata). Chiave VAPID privata e segreto condiviso **solo** nelle variabili d'ambiente di Netlify e nelle Proprietà script, mai nel repository. Accetta solo servizi push noti (Google, Mozilla, Apple, Microsoft).
- Schema 13: nuova scheda `push` (un telefono per riga, mai cancellata: `attivo`). Nuovi trigger `pushPromemoria` (18:00 e 19:00). Nuove azioni `push.stato`, `push.salva`, `push.rimuovi`, `push.prova`, `push.anteprima`.
- **Per attivarle in produzione servono passaggi a mano** (variabili Netlify, proprietà script, aggiornare Apps Script, eseguire `setupProduzione`): vedi la PR. Senza il segreto le notifiche restano spente e la finestra lo dice.
- Test: 13 backend (registro, destinatari, load-in, eventi esclusi, una volta sola, telefoni non più validi, prova, anteprima, trigger), 5 della funzione Netlify (con la cifratura vera di web-push provata senza rete), 2 sul browser, 10 e2e su desktop e telefono.
  Non provato: l'invio reale a un telefono vero (richiede le chiavi in Netlify e un telefono con CTRL installata).

## 0.18.1 · Correzione: eventi già staccati da Cantelmo non vengono tolti

- La 0.18.0 toglieva dal sito anche gli eventi che la vecchia sincronizzazione aveva già staccato da Cantelmo PRODUZIONE (la riga conservava la vecchia chiave di Cantelmo, `fonti` era già «coolclub»).
  Ora un evento sparisce da Cantelmo solo se la sua riga risultava ancora di Cantelmo (`fonti` con «cantelmo»). Gli altri restano, come deciso.
- Test: evento con vecchia chiave Cantelmo e `fonti = coolclub` resta attivo, con i suoi tecnici. Solo server (`CTRL_VERSION` 0.18.1): Apps Script da aggiornare, nessun cambio di schema, nessun cambio all'app.

## 0.18.0 · Cantelmo PRODUZIONE comanda; il sito (e il report) è solo ciò che si vede

- **Eventi di Cantelmo solo da Cantelmo PRODUZIONE.** Un evento di CoolClub PRODUZIONE che riguarda Cantelmo (titolo che inizia con «Cantelmo» o «Mediateca», oppure luogo con «Cantelmo»)
  entra in CTRL solo se è anche in Cantelmo PRODUZIONE (stessa logica di abbinamento della 0.15.0). Senza, non si crea: in Impostazioni la sincronizzazione mostra quanti ne ha saltati.
  Gli eventi di CoolClub che non riguardano Cantelmo non cambiano. Si legge prima Cantelmo, poi CoolClub. Se Cantelmo PRODUZIONE non si legge (o arriva vuoto in modo sospetto) non si crea né si toglie nulla di Cantelmo.
- **Un evento tolto da Cantelmo PRODUZIONE sparisce anche da CTRL**, anche se CoolClub PRODUZIONE lo ha ancora e anche se ha tecnici assegnati (per Cantelmo non serve più assistenza).
- **Ciò che è eliminato non torna mai più.** Prima la sincronizzazione riattivava un evento tolto dal Calendar se ricompariva; ora l'eliminato resta eliminato (la riga resta come lapide e non si ricrea).
- **Staff Work Report solo con gli eventi visibili sul sito.** Gli eventi archiviati ed eliminati non compaiono e non contano: righe, totali, riepilogo, tendine, statistiche sul nome, Excel mensile e «Scarica ore».
  Ripristinando un evento archiviato le sue giornate tornano. Gli annullati dei dati vecchi restano segnalati, fuori dai totali.
- Gli eventi CoolClub di Cantelmo già in CTRL non si toccano (restano e si aggiornano dal loro calendario). Pulizia una tantum fatta a mano dall'Owner dopo il rilascio: Winterparty CoolClub, Mediateca: Legacoop (28/12), Festa Mate (30/12).
- Server: `CTRL_VERSION` 0.18.0, nessun cambio di schema. Apps Script da aggiornare (nuovo codice + nuova versione della distribuzione, senza `setupProduzione`).
- Test: criterio con esempi reali, saltati e abbinati, eliminato mai riattivato (Calendar e sito), eliminazione senza eccezioni, report con archivia/elimina/ripristina; fixture non legati a Cantelmo rinominati.
- *Limite noto:* la sincronizzazione guarda da 30 giorni fa in avanti: un evento cancellato dal Calendar quando la sua data è più vecchia di 30 giorni non si vede e va eliminato dal sito.

## 0.17.1 · Permesso particolare «report»

- Nuovo **permesso particolare** (Impostazioni → Utenti → permessi particolari): «Vede lo Staff Work Report e scarica le ore (PDF/Excel)».
  Chi lo ha, qualunque sia il ruolo, vede l'icona dello Staff Work Report, le ore di tutti i tecnici, l'esportazione mensile e «Ore di …» (PDF/Excel con scelta di sezioni e giornate).
  Non apre le Impostazioni e non vede le statistiche sul nome (restano dell'Owner). Controllo sempre nel server (`report.righe` richiede il permesso `report`).
- **PDF delle ore**: il dettaglio è un unico elenco di tutti gli eventi in ordine di data, senza fasce per settimana (le ore per settimana restano nella tabella in alto, disattivabile).
- Nel report, chi non può aprire tutti gli eventi vede il titolo come testo (senza link).
- Server: `CTRL_VERSION` 0.17.1, nessun cambio di schema. Apps Script da aggiornare (nuovo codice + nuova versione della distribuzione, senza `setupProduzione`).

## 0.17.0 · Scarica ore di una persona (PDF ed Excel)

- **«Scarica ore…»** (solo Owner): nel popup che compare sul nome di un tecnico e nello Staff Work Report (quando è scelto un tecnico, pulsante «Ore di …»).
  Si apre una finestra con il periodo (mese, anno intero, date libere), le sezioni da includere (numeri in alto, ore per settimana, dettaglio giornate, colonna luogo, colonna note)
  e l'elenco delle giornate, ciascuna da spuntare; «Tutte» / «Nessuna». Il totale (ore e giornate) si aggiorna mentre si spunta.
- **PDF** nello stile dei piani di produzione (blu, fasce azzurre): ore totali, giorni lavorativi, media ore al giorno e alla settimana; ore per settimana (lunedì-domenica);
  dettaglio raggruppato per settimana con data, giorno, evento, luogo, load-in, load-out e ore. Il load-out dopo mezzanotte è segnato «(+1)» e conta nella giornata di inizio.
- **Excel** con gli stessi dati: foglio RIEPILOGO e foglio DETTAGLIO, con ore e totali come formule (cambiando un orario si aggiorna tutto). Con il dettaglio escluso il file ha solo il riepilogo.
- Si contano le **ore pianificate** (load-in → load-out). Le giornate senza orario si possono elencare (partono deselezionate) ma non contano nelle ore; gli eventi annullati non compaiono.
- File: `ORE_Alessio_Leo_Novembre_2026.pdf` / `.xlsx`. Solo frontend: **nessun aggiornamento di Apps Script** (il server resta 0.16.0).
- Test: unità (settimane ISO, totali, scelta giornate, formule Excel), e2e su desktop e telefono con PDF ed Excel scaricati e riletti (Excel ricalcolato con LibreOffice).

## 0.16.0 · Pulizia: eliminazioni, doppioni, colori per calendario, nomi in anteprima, Noleggio

- **Eliminare dal Calendar = eliminare dal sito.** Un evento tolto dal Calendar non diventa più «annullato»: sparisce dall'elenco, dalle sovrapposizioni e dal report
  (stato `eliminato`, riga tenuta nel foglio per non ricrearlo). Se il Calendar arriva vuoto per un errore di lettura, non si toglie nulla e in Impostazioni compare un avviso.
  Gli eventi «annullati» già presenti (4 al 03/12) sono migrati a `eliminato` da `setupProduzione`.
- **Mai doppioni.** Controllo in creazione (stesso giorno, titolo simile); la sincronizzazione unisce da sola un solo candidato con somiglianza ≥ 0,4 invece di lasciare «possibili doppioni»;
  creando a mano un evento simile a uno esistente compare un avviso e si conferma con «Crea comunque». *Limite noto:* due eventi davvero diversi lo stesso giorno con titoli quasi identici possono essere uniti: si risolve con «Separa».
- **Elimina evento (solo Owner).** Cestino in ogni riga dell'elenco (anche per gli eventi già in anteprima) e «Elimina evento» nel dettaglio, al posto di «Archivia evento»: una sola conferma
  (primo tocco arma, secondo elimina). Non tocca mai il Google Calendar. L'elenco si rilegge dopo ogni eliminazione.
- **Sovrapposizioni solo tra eventi visibili sul sito**: archiviati, eliminati e spariti dal Calendar non contano più.
  *Da sapere:* lo Staff Work Report non include più gli eventi eliminati (le giornate già lavorate di un evento eliminato spariscono dal report).
- **Nomi in anteprima**: i primi 4 nomi, «+N» solo oltre il quarto.
- **Colore per calendario**: eventi di Cantelmo PRODUZIONE (anche uniti con CoolClub) in arancione, solo CoolClub PRODUZIONE in rosso; manuali invariati. Barra dell'elenco e testata del dettaglio.
- **Icona di pericolo** sotto quella del materiale, accesa (rossa) se la Material List ha voci da noleggiare (tooltip «Materiale da noleggiare: N voci»).
- **Noleggio nella Material List**: compartimento fisso, sempre in fondo, con colonna «Da chi» (suggerimenti dai fornitori già usati). Compare nel PDF (in fondo, «Noleggio»/«Rental» con «Da chi»/«Rent from»),
  nel Ritiro («Da: …») e nel testo copiato; i modelli non lo includono.
- Server: `CTRL_VERSION` 0.16.0, schema 12 (`noleggio_n` in eventi), azione `eventi.elimina`, `Events.visibile/esiste/trova`. Apps Script da aggiornare (nuovo codice + `setupProduzione` + nuova versione della distribuzione).

## 0.15.1 · Cantelmo PRODUZIONE sostituisce le correzioni fatte prima dell'unione

- Quando un evento già in CTRL si unisce per la prima volta a un evento di Cantelmo PRODUZIONE (da solo o con «Unisci»), le correzioni a mano
  fatte prima (dati dell'evento e orari delle giornate) lasciano il posto ai dati di Cantelmo; nello Storico resta l'orario di prima.
  Le correzioni fatte dopo l'unione restano tue come sempre. Decisione di Alessio del 01/12.
- Dati del 01/12 sistemati a mano su richiesta: orari di Cantelmo su Festa Adisu, Carmine Del Grosso, Cecilia Forastieri, SEMAR, Angelo Amaro;
  Intima e Poetry Slam di nuovo attivi.
- Solo server (nessuna modifica all'app). Test aggiornati in `due-calendari.test.mjs`.

## 0.15.0 · Due calendari: CoolClub PRODUZIONE + Cantelmo PRODUZIONE

- CTRL legge anche il calendario **Cantelmo PRODUZIONE**, sempre e solo in lettura, ogni ora insieme a CoolClub PRODUZIONE.
- **Un evento solo**: lo stesso evento nei due calendari (stessa data, titolo simile: "Cantelmo: Festa ADISU" = "Festa Adisu",
  "Cantelmo: Cecilia Forastieri - standup" = "Cecilia Forastieri", "Cantelmo: Intima by HOLO" = "Intima") diventa un solo evento CTRL,
  che resta quello già esistente con Plan, Material List, file, staff e note.
- **Dati da Cantelmo**: titolo ("Cantelmo: " + nome), date, orari e descrizione arrivano da Cantelmo PRODUZIONE; luogo e colore da CoolClub
  (se l'evento è solo in Cantelmo: "Officine Cantelmo, Lecce" e il colore del calendario). Sotto la descrizione di Cantelmo resta, separata,
  quella di CoolClub, dove sono scritti i nomi dello staff: le proposte di staff non si perdono. Le correzioni fatte a mano in CTRL vincono ancora.
- **Load-in / Load-out dal calendario Cantelmo**: Load-in = "load in" (o "conv. tecnico") scritto nella descrizione, altrimenti l'inizio dell'evento;
  Load-out = la fine dell'evento o, per gli eventi "tutto il giorno", la "fine" scritta nella descrizione (oltre mezzanotte: +1, una giornata sola).
  Se l'inizio dell'evento e il load in scritto non coincidono (es. Festa Adisu 19:00 / 18:00) l'Owner vede l'avviso «Orari diversi nel calendario Cantelmo».
- **Scheda evento**: in Fonte le etichette Cantelmo PRODUZIONE / CoolClub PRODUZIONE. Solo per l'Owner: "Separa" su un evento unito,
  avviso «Possibile doppione» con Unisci / Sono eventi diversi quando l'abbinamento non è sicuro.
- Un evento unito diventa "annullato" solo se sparisce da tutti e due i calendari; se sparisce da uno resta con i dati dell'altro (Storico: "fonti").
  Se Cantelmo PRODUZIONE non si riesce a leggere, CoolClub si sincronizza lo stesso e l'errore compare in Impostazioni › Google Calendar.
- Server: colonne `cal_key_cantelmo`, `fonti`, `doppione`, `separati`, `orari_nota` in eventi (schema 11), proprietà `CALENDAR_ID_CANTELMO`
  (da `setupProduzione`), azioni `eventi.unisci|separa|diversi`.
- Correzione: in "Ultime modifiche" un valore lungo senza spazi andava oltre lo schermo del telefono e allargava la pagina.
- Correzione (0.14.0): in «Salva come modello», se il nome era già usato ma l'elenco dei modelli arrivava dopo averlo scritto, non compariva «salvando ne sostituisci il contenuto» (il server rifiutava comunque il doppione). Test con la rete lenta.
- Test: `tests/backend/due-calendari.test.mjs` (casi reali dei due calendari), `tests/e2e/due-calendari.spec.mjs` (desktop e telefono).

## 0.14.0 · PDF automatico e lettura in CTRL, Material List in modalità Ritiro, modelli di liste e piani

- **PDF automatico**: generando il documento ("Generate PdP" / "Generate list") e uscendo dal foglio dopo una modifica, il PDF si crea
  e si carica da solo tra i File allegati dell'evento (sezione Piano di produzione o Lista materiale), come un file allegato a mano:
  l'icona in elenco si accende e la scheda File allegati si aggiorna senza ricaricare. Sostituisce il PDF precedente. "Save Changes" resta.
- **Lettura senza scaricare**: toccando un PDF o una foto tra i File allegati si apre a tutto schermo dentro CTRL (tutte le pagine,
  zoom − / +, Chiudi); "Scarica" resta nella lettura e accanto al file. Word, Excel e gli altri tipi si scaricano soltanto.
  Vale per tutti quelli che vedono i file, compreso l'ospite assegnato. I PDF si disegnano con pdf.js 4.10.38 (build legacy, in `app/vendor`,
  caricato solo alla prima lettura) perché su iPhone un PDF in una cornice mostra solo la prima pagina.
- **Material List · Ritiro**: interruttore Modifica / Ritiro. In Ritiro la lista è una checklist da usare sul posto: tocchi la voce per spuntarla,
  contatore "Presi 12 / 40" con barra, filtro "Da prendere", conteggio per location, "Azzera spunte" con conferma. Le spunte si salvano col documento
  (campo `preso`), si uniscono con quelle di chi spunta insieme a te, senza rete restano segnate «non salvato» e si salvano da sole quando torna;
  non cambiano il PDF. La lista si riapre nella modalità usata l'ultima volta su quel dispositivo.
- **Modelli**: nel foglio "Parti da…" propone i tuoi modelli e le liste/piani degli eventi passati. Su un foglio vuoto lo riempie, su uno
  compilato aggiunge solo quello che manca (voci uguali saltate, location per nome). Per il Production Plan porta crew e attività senza date:
  le giornate si abbinano in ordine a quelle dell'evento (una giornata in più del modello resta fuori e lo dice). "Salva come modello" (con lo stesso
  nome chiede di sostituirlo). Pagina **Modelli** (da Impostazioni o da "Parti da… › Gestisci modelli"): elenco per tipo, Apri (il contenuto si modifica
  con lo stesso foglio e si salva con "Salva modello"), Rinomina, Duplica, Elimina con conferma. Solo chi può modificare i documenti.
  Server: tabella `modelli` (schema 10, da `setup`), azioni `modelli.lista|get|salva|rinomina|duplica|elimina`.
- Correzione trovata dai test: un salvataggio di modello rifiutato per versione vecchia non scrive più il contenuto.
- Sul telefono un messaggio di stato lungo nel foglio va a capo invece di allargare la pagina.
- Test: `documenti-pdf.spec.mjs`, `ritiro.spec.mjs`, `modelli.spec.mjs` (desktop e telefono), `tests/backend/modelli.test.mjs`, spunte in `documenti.test.mjs`.

## 0.13.3 · L'anteprima in elenco segue subito le modifiche, avviso di nuova versione

- **Correzione**: dopo una modifica all'evento (Modifica, orari della giornata, note, scelte sul Calendar, archiviazione) l'elenco restava con i dati vecchi
  finché non si cambiava schermata o arrivava la rilettura periodica. Causa: `upsertEvent` aggiornava i dati in memoria senza ridisegnare l'elenco
  (lo facevano solo staff e allegati). Ora l'elenco si ridisegna subito, una volta sola anche se arrivano più salvataggi insieme, e solo se cambia qualcosa che l'anteprima mostra.
  Sul computer si vede accanto al dettaglio, sul telefono è già aggiornato al ritorno all'elenco. Nessuna modifica al server.
- **Nuova versione di CTRL**: l'interfaccia si apre dalla copia sul dispositivo e la versione nuova arrivava solo alla riapertura successiva.
  Ora, quando il service worker nuovo prende il controllo, compare in basso la barra «Nuova versione di CTRL disponibile» con **Aggiorna** e **Più tardi**.
  Aggiorna non ricarica se ci sono modifiche aperte (nota in scrittura, finestra di modifica, foglio non salvato) e lo dice. Un'app tenuta aperta controlla la versione
  quando torna in primo piano e ogni 30 minuti. Funziona dalle versioni successive a questa: chi ha la 0.13.2 aperta vede la 0.13.3 alla riapertura.
  Rispetto all'anteprima grafica la barra è in basso invece che sotto la testata, per non coprire elenco e fogli agganciati alla testata.
- Test: `anteprima-aggiornata.spec.mjs` (titolo, luogo e Load-in/Load-out in elenco senza ricaricare, scritto prima della correzione e fallito senza di essa;
  barra della nuova versione con modifiche aperte, ricarica, Più tardi, prima installazione), desktop e telefono.

## 0.13.2 · Dati del Calendar correggibili, orario unico in elenco, il Viewer senza Plan e Material List

- **Correggere i dati del Calendar** (solo Owner): titolo, data/e, luogo e descrizione di un evento del Calendar si cambiano con **Modifica**. La correzione resta anche dopo la sincronizzazione.
  Sotto il dato corretto si vede «Modificato da te» e cosa diceva il Calendar, con **Ripristina Calendar**. Se il Calendar cambia quello stesso dato compare un avviso con **Tieni il mio** / **Usa quello del Calendar**
  (come già per gli orari delle giornate). Se il Calendar arriva da solo al valore che avevi scritto, la correzione decade. Il Calendar non viene mai modificato.
  Gli orari si correggono nella giornata, il colore resta quello del Calendar. Le date corrette ricalcolano le giornate; la descrizione corretta aggiorna le proposte staff.
  Server: colonne `modificati` e `cal_diff` in `eventi` (schema 9, da `setup`), azione `eventi.calendario`, `eventi.update` accetta i cinque campi anche per eventi del Calendar.
- **Anteprima in elenco**: l'orario compare una volta sola, come **Load-in** (inizio) e **Load-out** (fine) della giornata, quindi segue le correzioni che fai. Niente più riga di testo con lo stesso orario
  né riquadri Inizio/Fine. Il Production Plan non cambia l'anteprima. Nel dettaglio, «Orario» mostra quello della giornata se è una sola.
- **Viewer (ospite)**: vede solo gli eventi a cui è assegnato e legge/scarica i file allegati. Production Plan e Material List non compaiono più
  (prima c'erano i pulsanti "Da compilare" e si aprivano i fogli in sola lettura). Il blocco è anche nel server: `documento.get` e `produzione.assicura`
  rispondono FORBIDDEN, e `eventi.get` non restituisce più il riepilogo dei documenti né l'id della produzione. Chi ha il permesso particolare "modifica"
  (o è Production/Owner) non cambia. Gli indicatori piano/materiale nell'elenco restano: indicano i PDF allegati.
- Test: correzioni (server e interfaccia), Viewer (server e interfaccia, desktop e telefono), orario unico in elenco.

## 0.13.0 · Prestazioni: avvio in una chiamata, eventi che si aprono subito, cache dell'interfaccia (anteprima su TEST)

Causa principale: ogni chiamata ad Apps Script costa **1,2–1,9 s anche quando non fa quasi nulla** (misurato sul server di test), e l'app ne faceva molte **in fila**
e **bloccando lo schermo**. Nessuna funzione, regola, ruolo o dato è cambiato.

- **Avvio**: prima 3 chiamate una dopo l'altra (profilo → impostazioni → eventi), ora 1 (`app.avvio`). Se il server è una versione precedente, l'app ripiega sulle chiamate separate.
- **Apertura di un evento**: appare subito dai dati già in memoria (titolo, giornate, staff, note, documenti collegati); documenti, file e storico si riempiono quando arriva la risposta del server, che
  riallinea anche il resto. Se nel frattempo stai scrivendo una nota non viene mai ridisegnato sotto le mani. Un evento non più disponibile mostra lo stesso avviso di prima.
- **Cambio evento senza ricostruire la schermata**: la lista, la ricerca, i filtri e la posizione di scorrimento restano; cambia solo il dettaglio. Su telefono, tornando all'elenco si ritorna dove eri.
- **Elenco sempre aggiornato**: l'elenco in memoria si rilegge in background se ha più di 45 secondi e si ridisegna solo se qualcosa è cambiato (prima non si aggiornava mai nella stessa sessione).
- **Staff e turni**: assegnare, confermare, togliere, cambiare giornate o salvare un turno erano 3 chiamate in fila (modifica → rilettura evento → rilettura staff); ora è 1, perché `staff.gestisci` e `turni.salva`
  rispondono anche con l'evento aggiornato (campo `evento`, la lista dello staff resta com'era). La scheda si attenua subito al clic (feedback immediato) e non accetta doppi clic.
- **Backend**: la cache delle tabelle si svuota prima dell'autenticazione e non dopo: si evita una seconda lettura del foglio `utenti` in ogni richiesta (1 lettura in meno per chiamata).
- **Caricamento iniziale**: moduli dell'avvio 32 → 16 (210 → 97 KB); Impostazioni, Report, Production Plan e Material List si caricano solo quando le apri. I moduli dell'avvio si scaricano
  in parallelo (`modulepreload`). Il service worker ora serve tutti i file dell'interfaccia dalla memoria del dispositivo (prima ne riscaricava/rivalidava una cinquantina a ogni apertura).
  **Attenzione**: i file restano in cache finché `VERSION` in `app/sw.js` non cambia; il nuovo test controlla che l'elenco sia completo.
- **Impostazioni**: il Registro accessi (la tabella più grande) si carica dopo che la pagina è già visibile.
- **Ricerca**: la lista si ridisegna una volta sola quando ci si ferma un istante, non a ogni lettera.
- **Correzione collaterale**: l'indicatore dei file nella lista si aggiorna anche quando evento aperto ed evento dell'elenco sono lo stesso oggetto (con test già esistente).
- Test: 6 backend (`prestazioni.test.mjs`), 5 unit (`sw.test.mjs`), 8 e2e desktop+telefono (`prestazioni.spec.mjs`, con server finto lento). Misura delle letture dei fogli: `node scripts/perf-mock.mjs`.
- **CI**: il controllo automatico falliva dalla 0.12.0 perché sul server mancava `openpyxl` (serve al test dell'export Excel); ora viene installato, e girano anche i test unitari.
- Apps Script: nuova versione del deployment (schema invariato, setup non necessario). Il frontend resta compatibile con il server 0.12.1 (ripiega sulle chiamate separate).

## 0.12.1 · Load-in/Load-out nell'anteprima e striscia tra una giornata e l'altra (anteprima su TEST)

- **Elenco eventi**: nel riquadro dell'evento compaiono subito **Load-in** (bordo verde) e **Load-out** (bordo arancione), letti dal Production Plan giornata per giornata.
  Più righe nello stesso giorno: Load-in = il più presto, Load-out = il più tardo; orari non leggibili ("TBD") si ignorano; se il piano non li ha, non compare nulla.
  Li ricevono solo le persone che possono vedere i documenti dell'evento (Owner, staff assegnato). Nessuna scrittura: se cambi il piano, cambiano da soli.
- **Giorni separati**: a ogni cambio di giorno c'è una striscia colorata con la data per esteso e il numero di eventi ("GIOVEDÌ 19 NOVEMBRE · 2 eventi"); oggi è evidenziata
  a tinta piena, i giorni passati sono attenuati. Gli eventi dello stesso giorno restano insieme, ordinati per orario.
- Nuovo campo `plan` in ogni giornata di `eventi.list` / `eventi.get`. Schema invariato: dopo l'aggiornamento di Apps Script basta una nuova versione del deployment (setup non necessario).
- Test: 4 backend (`anteprima.test.mjs`), 3 e2e desktop+telefono (`anteprima.spec.mjs`).

## 0.12.0 · Staff Work Report, export Excel e statistiche sul nome (anteprima su TEST)

- **Staff Work Report (solo Owner, icona nella barra in alto)**: una riga per tecnico e per giornata, letta dai turni — niente archivio a parte, quindi si aggiorna da solo con
  assegnazioni, giornate e orari. Colonne: Data, Giorno, Tecnico, Evento, Location, Inizio, Fine, Durata, Nota. Filtri: anno, mese (di default il mese corrente), tecnico, evento, dal/al.
  Un tocco sul tecnico (o sul suo riepilogo) mostra lo storico di quella persona. Si contano solo le **giornate** (nessuna distinzione eventi/giornate) e le ore **pianificate**.
  Le giornate che finiscono dopo la mezzanotte restano nella data di inizio. Gli eventi annullati restano in elenco, barrati e segnalati, ma non entrano nei totali. Su telefono la tabella diventa a schede.
- **Esporta report mensile (.xlsx)**: file Excel vero con tre fogli (WORK LOG, TECHNICIAN SUMMARY, EVENT SUMMARY), intestazione bloccata, filtri, formule per le ore e per i riepiloghi
  (il file resta corretto se si cambia un orario), nome `STAFF_WORK_REPORT_NOVEMBER_2026.xlsx`. Gli eventi annullati non vengono esportati. Generato nel browser: nessun dato esce da CTRL.
- **Popup sul nome (solo Owner)**: sul desktop passando il cursore, su telefono e tablet toccando il nome (non apre l'evento; si chiude con Esc, tocco fuori o X). Mostra, per il mese corrente:
  Giornate lavorate, Giornate future, Ore lavorate (ore pianificate delle giornate già concluse; oggi conta come futura finché il turno non finisce). Dati riletti dal server, al massimo ogni 30 secondi.
- Solo l'Owner: i controlli sono nel server (`report.righe`, `report.statistiche` rifiutano chiunque altro, anche con chiamata diretta). Nessun dato storico viene modificato o cancellato.
- **Correzione (0.11.0)**: nella riga del turno di una giornata poteva comparire la scritta "null" (elemento assente scritto come testo). Corretto, con test.
- Test: 9 backend (`report.test.mjs`), 4 unit sul file Excel (`xlsx.test.mjs`), 5 e2e desktop+telefono (`report.spec.mjs`, con download e verifica del contenuto del file).

## 0.11.0 · Giornate, orari modificabili e disponibilità dello staff (anteprima su TEST)

- **Giornate**: ogni evento ha una sezione per giornata ("Giorno 2 di 3"), generata dal Calendar. Evento di un solo giorno = una giornata, anche se a cavallo della
  mezzanotte (22:00–02:00 = una giornata, "+1 giorno"). Su più giorni: il primo prende l'inizio, l'ultimo la fine, gli altri orari restano "da definire".
  Owner e Production correggono orari e nota di ogni giornata, aggiungono giornate a mano (montaggio, smontaggio) e le tolgono (almeno una resta; con staff assegnato serve conferma).
- **Orari che non si perdono**: un orario corretto in CTRL ("Modificato da te") non viene mai sovrascritto dalla sincronizzazione. Se il Calendar cambia dopo,
  compare la differenza e si sceglie "Tieni la mia" o "Usa quello del Calendar"; "Ripristina Calendar" riporta l'orario originale.
- **Elenco eventi**: una riga per giornata sotto la sua data. Ricerca e "Solo i miei" restano per evento.
- **Turni**: ogni persona assegnata ha un turno per giornata ("tutte le giornate" o solo alcune; le giornate aggiunte dopo vanno a chi lavora su tutte).
  Orario del turno = quello della giornata, o uno suo scritto dall'Owner. Solo l'Owner assegna e modifica i turni.
- **Controllo disponibilità (solo Owner, mai bloccante)**: prima di assegnare, per ogni giornata: rosso = orari che si sovrappongono (anche oltre la mezzanotte),
  arancione = stessa data ma orario mancante (da verificare), azzurro = stesso giorno, orari compatibili, verde = libero. Due orari che si toccano (23:00/23:00) non si sovrappongono.
  "Assegna comunque" e "Assegna solo i giorni liberi". Ricalcolato da solo se cambiano orari, giornate o staff; un evento annullato non occupa nessuno. ⚠ nell'elenco.
- Schema 8: tabelle `giorni` e `turni`, colonna `giorni_tutti` in `assegnazioni` (solo aggiunte). La migrazione crea le giornate degli eventi esistenti e un turno per ogni
  assegnazione confermata; è ripetibile e non modifica né toglie nulla. **Dopo l'aggiornamento di Apps Script va rilanciato il setup.**
- Nuove azioni API: `giorni.salva/calendario/aggiungi/rimuovi`, `staff.verifica`, `turni.salva`; `staff.gestisci` accetta `giorni` e l'azione `giorni`.
- Test: 21 backend nuovi (`giornate.test.mjs`), 10 e2e nuovi desktop+telefono (`giornate.spec.mjs`), 2 e2e adattati all'elenco per giornata.

## 0.10.2 · Indirizzo del sito operativo (17/11/2026)

- Il sito operativo si chiamerà **ctrl-leo.netlify.app** ("ctrl.netlify.app" è di un altro sito). `PROD_HOSTS` elenca sia il nuovo nome sia il vecchio,
  quindi l'app parla con la produzione con entrambi; qualsiasi altro indirizzo (anteprime, rami, locale) resta sul TEST. Test dedicato.
- Solo frontend (`CTRL_VERSION` del backend resta 0.10.1). Il rinomino su Netlify avviene al rilascio, non prima.

## 0.10.1 · Il Viewer vede solo i suoi eventi (17/11/2026)

- **Chi ha solo lettura (Viewer) vede soltanto gli eventi a cui è assegnato**, prossimi e passati. Gli altri non compaiono né nell'elenco né per nome né da link diretto
  ("Evento non trovato"): il blocco è nel server (`eventi.list`, `eventi.get`). Owner e Production vedono tutti gli eventi, passati compresi.
- Il permesso particolare "Vede i documenti di tutti gli eventi" apre anche l'elenco completo (come un Production, ma resta in sola lettura).
- Per il Viewer sparisce il filtro "Solo i miei" (inutile) e, senza assegnazioni, l'elenco dice "Non sei assegnato a nessun evento in programma.".
- Assegnare o togliere un evento vale subito, senza nuovo login. Una proposta dal Calendar non apre nulla finché l'Owner non conferma.
- Nel festival il Viewer assegnato a un giorno vede solo quel giorno nell'elenco; Plan, Material List e file della produzione restano accessibili come prima.
- Nuovo permesso nel profilo: `vedereEventi`. Nessuna modifica allo schema: **non serve rilanciare il setup**, basta aggiornare Apps Script.
- Test: 8 nuovi (`visibilita.test.mjs`), 4 adattati; backend 92, unit 7.
- La scritta TEST accanto al logo resta sull'anteprima e sul server di prova; sul sito di produzione non compare.

## 0.10.0 · Gestione utenti completa e telefono (17/11/2026)

- **Utenti**: campo unico "Nome e cognome"; **email modificabile** (stessa riga, stesso colore e assegnazioni, sessioni chiuse, nuovo codice al prossimo accesso;
  rifiutata se già in uso); stato **Attivo / Sospeso**; **Elimina utente** con doppia conferma (nessuna cancellazione fisica: `eliminato`, sessioni chiuse,
  assegnazioni confermate rimosse, proposte decadute; la stessa email può chiedere di nuovo l'accesso). Il proprietario è protetto e si chiama **"Alessio Leo"**
  (non "Admin"). Le modifiche valgono subito anche per chi è già dentro.
- **Permessi particolari** (spenti di default, per singolo utente): vede i documenti di tutti gli eventi, può caricare file, può modificare Plan e Material List.
- **Registro accessi**: nuovi eventi `email_cambiata`, `permessi`, `eliminato`.
- **Telefono**: Production Plan e Material List mostrano un **elenco di righe** con editor a schermo intero (un campo per colonna, Prec./Avanti, + Riga sotto,
  Elimina con conferma). Il documento non cambia. Sotto i 700 px tocchi da 44 px e campi da 16 px (niente zoom di iOS). Viewer: sola lettura.
  Su tablet e desktop resta il foglio a celle.
- **Correzione**: l'aggiornamento tecnico dell'ultimo accesso poteva dare un falso CONFLICT sulla riga utente; ora non cambia la versione (test dedicato).
- Backend: schema 7 (`utenti.permessi_extra`, `eliminato`, `eliminato_il`); azione nuova `utenti.elimina`.
  **Dopo aver aggiornato Apps Script rilancia `setupProduzione` / `setupTest`** (aggiunge le colonne e rinomina l'Owner in "Alessio Leo").
- Test: 84 backend, 7 unit, e2e desktop e telefono.

## 0.9.0 · Staff negli eventi (17/11/2026) · Fase 3 di 4

- **Assegnazione dello staff** (solo Owner): scheda "Staff" nel dettaglio evento con assegnati, proposte e aggiunta manuale.
  Dalle descrizioni del Calendar nascono **proposte** (cerca il "nome in calendario" di ogni utente, parola intera, senza maiuscole né accenti).
  Nessuna proposta vale finché l'Owner non la conferma; "Non è lui" la scarta e CTRL se lo ricorda; "Ripristina" la riporta in attesa.
  Conferme, assegnazioni manuali e scartati non cambiano con la sincronizzazione; una proposta non gestita decade se il nome sparisce.
- **Documenti riservati**: chi non è assegnato vede l'evento (titolo, data, luogo, descrizione, nomi dello staff) ma non Production Plan,
  Material List, file e note. Il blocco è nel server, anche chiamando le azioni a mano. Per i festival basta essere assegnati a un evento
  della produzione. L'Owner vede tutto. Gli eventi li vedono tutti.
- **Nomi colorati sulle card**: primi due nomi e "+N", colore per persona uguale ovunque; il tuo nome è pieno. L'Owner vede il badge "N da confermare".
- **Solo i miei**: filtro nella lista eventi.
- **Impostazioni → Utenti**: campi "Nome in calendario" e "Colore" (8 colori; assegnato in automatico il meno usato, modificabile).
- Backend: tabella nuova `assegnazioni`, colonne `nome_calendario` e `colore` in `utenti` (schema 6). Azioni nuove: `staff.evento`, `staff.gestisci`.
  `eventi.list` / `eventi.get` aggiungono `staff`, `mio`, `accesso`, `da_confermare`; le note escono solo per chi ha accesso.
  **Dopo aver aggiornato Apps Script, rilancia `setupProduzione` / `setupTest`** (crea la tabella, aggiunge le colonne e dà un colore a chi non lo ha).

## 0.8.0 · Accessi: scadenza, richieste, registro, disconnessione remota (17/11/2026) · Fase 2 di 4

- **Scadenza per utente**: campo "Accesso valido fino al" (ultimo giorno, ora italiana). Dal giorno dopo il login dice "Accesso scaduto",
  le sessioni aperte non valgono più e ogni notte vengono chiuse. Il proprietario non scade mai. Una data non valida nel foglio vale "scaduto".
  Nell'elenco: tag "Scade tra N giorni", "Scaduto il …", filtri Tutti / Attivi / In scadenza / Scaduti, pulsanti **+30 giorni** e **Riattiva +30 giorni**.
- **Richieste di accesso**: dalla schermata di login chi non ha un account può chiederlo (email, nome, messaggio). La risposta è sempre la stessa,
  esista o no l'account. Massimo 3 richieste all'ora in totale. Il proprietario riceve al più una email di avviso all'ora (senza testo scritto da chi richiede),
  approva scegliendo ruolo (Production / Viewer) e durata, oppure rifiuta (stessa email bloccata 7 giorni). Non parte nessuna email alla persona.
- **Registro accessi** (solo Owner): accessi, uscite, codici errati e accessi scaduti di utenti esistenti, richieste e loro esito, cambi di ruolo,
  scadenza e stato, disconnessioni remote. Con filtri e ricerca. Mai codici, token né tentativi di email sconosciute; l'IP non è disponibile.
  Si conserva 180 giorni, poi si cancella da solo (come le sessioni).
- **Dispositivi connessi** per utente, con **disconnessione remota** di uno o di tutti (efficace alla richiesta successiva del dispositivo).
- Layout impostazioni: la pagina non si allarga più su telefono.
- Backend: tabelle nuove `richieste_accesso` e `accessi`, colonna `scade_il` in `utenti` (schema 5). Azioni nuove: `accesso.richiedi`, `accesso.richieste`,
  `accesso.gestisci`, `accessi.list`, `utenti.proroga`, `utenti.sessioni`, `utenti.disconnetti`.
  **Dopo aver aggiornato Apps Script, rilancia `setupProduzione` / `setupTest`** (crea le tabelle e la colonna, non tocca i dati).

## 0.7.0 · Ruoli OWNER / PRODUCTION / VIEWER (17/11/2026) · Fase 1 di 4

- Ruoli nuovi, applicati dal server: **OWNER** (solo l'email `ADMIN_EMAIL`, non si assegna a nessuno e non si può declassare),
  **PRODUCTION** (vede tutto, scarica PDF, carica file, crea e modifica Production Plan e Material List),
  **VIEWER** (sola lettura). Eventi, impostazioni, utenti, template, sincronizzazione e storico restano solo dell'Owner.
- Gestione utenti: ruolo a scelta tra Production e Viewer, Owner mostrato e non modificabile; tolti i due interruttori "carica" e "modifica".
- Migrazione: il setup riscrive i ruoli vecchi (altri ADMIN e COLLABORATORE con modifica → Production, gli altri → Viewer) e
  disconnette chi perde permessi. Fino al setup i ruoli vecchi sono già letti come i nuovi. **Dopo aver aggiornato Apps Script, rilancia `setupProduzione` / `setupTest`.**
- Le colonne `puo_caricare` / `puo_modificare` restano nel foglio ma non contano più.

## 0.6.0 · PDF archiviato al salvataggio (17/11/2026)

- **Save Changes** su Production Plan e Material List salva il documento e genera il PDF, archiviato come file dell'evento
  (sezione piano o materiale, cartella Drive dell'evento). L'icona dell'evento si accende.
- Un solo PDF per documento: il salvataggio successivo lo sostituisce, il vecchio va nel cestino di Drive (30 giorni).
- Dopo il salvataggio automatico la barra dice "PDF da aggiornare (Save Changes)"; se il PDF non si crea il documento
  resta salvato e il messaggio lo spiega.
- Festival: il PDF compare in tutti gli eventi collegati.
- Backend: nuova azione `documento.pdf`, nessuna nuova tabella (serve solo aggiornare il codice Apps Script, non il setup).

## 0.5.1 · Material List senza colonna Unit (17/11/2026)

- Tolta la colonna **Unit** dalla Material List (foglio, PDF, Copy Text, incolla da Excel: Item · Quantity · Notes).
- I valori Unit già salvati restano nei dati, non si vedono né si esportano. Backend invariato.

## 0.5.0 · Production Plan e Material List come fogli di lavoro (17/11/2026)

Sostituisce la scheda di produzione e il programma a righe delle versioni 0.3–0.4 (mai andati in produzione).

- **Production Plan** e **Material List** si aprono direttamente dal dettaglio evento come fogli già pronti: nessuna
  panoramica, nessuna finestra, nessun pulsante "aggiungi".
- Griglia nativa: ogni cella si scrive direttamente, frecce/Tab/Invio, Ctrl+Invio inserisce riga, Ctrl+Canc la toglie,
  Ctrl+D riempie in basso, Ctrl+Z/Y annulla e ripete, selezione con Maiusc+frecce o trascinando, **copia/incolla di blocchi da Excel**.
- Plan: intestazione dall'evento, Technical Crew (suggerisce persone già usate e compila ruolo e contatti), Production Schedule
  00:00–24:00 ogni 30 minuti, 19 attività nel menu più testo libero, colonna Section (Pre Show / Show / altre),
  orari veloci (`1645`, `1645-1830`), una scheda per giornata dei festival, "Sort by time".
- Material List: location illimitate scrivendone il nome, voci con Quantity/Unit/Notes, **duplica location**, libreria
  dei materiali già usati (aiuto, non obbligo).
- Documento finale: Generate PdP / Generate list, Copy Text, Print / Save PDF, Download PDF, inglese o italiano.
- Salvataggio automatico con unione delle modifiche se due persone lavorano insieme; riprova da solo se manca la rete.
- Un festival (più eventi) condivide un solo Plan e una sola Material List (menu nel dettaglio evento).
- **Backend:** schema v4 (`documenti`, `documenti_parti`); rimossi giornate, spazi, squadra e rubrica dall'interfaccia
  (le tabelle restano nel foglio). Serve aggiornare Apps Script e rieseguire il setup.

## 0.4.0 · Scheda di produzione, tappa 2: programma (Production Schedule) e PDF (17/11/2026)

- Nuovo blocco **Programma** nella scheda di produzione: una tabella per giornata con Start, End, Activity,
  Location, Responsible, Details / Notes. Pulsante **Add Activity**, attività illimitate.
- **Activity** da un menu di 22 voci in inglese (Load-in, Soundcheck, Doors Open, Load-out…) più **Custom Activity**.
- Orari scritti in fretta (`1630`, `16.30`, `9`) diventano `16:30`, `09:00`; un orario sbagliato è segnalato e non salvato.
- **Ordine cronologico** automatico; la giornata operativa va dalle 06:00 alle 05:59 (un load-out all'01:00 resta
  nella giornata dello show). Le frecce ordinano solo le attività con lo stesso orario.
- **Duplica** (riparte dalla fine dell'originale, con la stessa durata), **togli** con conferma, **Invio** per scendere
  di riga o aggiungerne una nuova. Una nuova attività parte dalla fine della precedente.
- **Location** dagli spazi della struttura, con «+ Nuovo spazio…» direttamente dalla riga; **Responsible** con
  suggerimenti dalla squadra e dai nomi già usati.
- **Avvisi**: sovrapposizioni nello stesso spazio o con lo stesso responsabile, attività senza tipo o senza orario,
  durate oltre 12 ore. Non bloccano il salvataggio.
- **Note della giornata.**
- **Documento e PDF**: anteprima sul sito, PDF A4 scaricabile (italiano o inglese, una o tutte le giornate, contatti
  della squadra facoltativi) e stampa del solo documento. Il PDF si crea nell'app con jsPDF 4.2.1 e
  jspdf-autotable 5.0.9, copiati in `app/vendor` (versioni bloccate, nessun CDN).
- Le regole del programma sono scritte una volta (`backend/src/24_Programma.js`) e copiate nell'app da `npm run build`.
- Togliere una giornata toglie anche le sue attività (la conferma dice quante); togliere uno spazio lascia
  le attività senza spazio.
- Database: colonne aggiunte a `attivita` (`progetto_id`, `giornata_id`, `spazio_id`, `tipo`) e a `giornate` (`note`).
  Dopo l'aggiornamento del codice va rieseguito il setup.

## 0.3.0 · Scheda di produzione, tappa 1: fondamenta (16/11/2026)

Riprogettazione approvata: https://claude.ai/artifact/KA68oPNgFcFPLGdnNMJWYQ

- Nuova **scheda di produzione** per evento (pagina dedicata `#/p/<id>`): panoramica con stato dei blocchi
  e avvisi, **Struttura** (giornate e spazi), **Persone** (squadra dalla rubrica comune).
- Si crea dal dettaglio evento: giornate dalle date dell'evento, uno spazio dal suo luogo.
- **Festival:** più eventi del Calendar nella stessa scheda; le giornate si aggiungono da sole.
- **Salvataggio automatico** a lotti, con indicatore; se la rete cade riprova senza perdere né duplicare dati.
- **Rubrica persone** comune a tutti gli eventi: chi può modificare aggiunge e modifica, solo l'admin toglie.
- Le righe a mano di piano, materiale e scheda tecnica della 0.2.0 sono state tolte (mai andate in produzione):
  restano i **file allegati** su Drive, raggruppati in un unico riquadro.
- Corretto: le date inesistenti (es. 30 febbraio) non sono più accettate.
- Database: nuove tabelle `giornate`, `persone`, `squadra`; colonne aggiunte a `progetti` e `location`.
  Dopo l'aggiornamento del codice va rieseguito il setup (aggiunge solo ciò che manca).

## 0.2.0 · Fase 2, sezioni di produzione (16/11/2026)

- Ogni evento ha tre sezioni: **piano di produzione**, **lista materiale**, **scheda tecnica**.
  Ognuna si compila con righe strutturate, testo libero e file allegati, anche insieme.
  - Piano: inizio, fine, attività, responsabile, note.
  - Materiale: quantità, voce, area e provenienza (tendine delle impostazioni), note.
  - Scheda tecnica: channel list (n., sorgente, microfono, DI, asta, note) con numerazione automatica.
- File allegati salvati su Drive nella cartella dell'evento (creata al primo caricamento), massimo 20 MB per file.
  Download dall'app per tutti i ruoli; tolti finiscono nel cestino di Drive (solo admin o chi li ha caricati).
- Indicatori della lista aggiornati subito dopo ogni salvataggio.
- Protezione dalle sovrascritture per sezione: se un altro salva prima, l'app avvisa e non perde dati.
- Salvare la cartella Drive di un evento non invalida più le modifiche aperte sulle note.

## 0.1.1 · Correzione setup (16/11/2026)

- Setup: il nome del foglio iniziale ora si legge prima di eliminarlo. Su Google la vecchia versione si fermava
  con "Foglio … non trovato" dopo aver creato le tabelle, senza creare admin, attività automatiche e prima sincronizzazione.
- Simulatore dei test: un foglio eliminato non è più utilizzabile, come su Google.
- CI: lockfile rigenerato dal registro npm.

## 0.1.0 · Fase 1, fondamenta (16/11/2026)

- Server Apps Script con API unica, ambienti produzione e test separati.
- Accesso con codice via email, sessioni di 30 giorni, ruoli ADMIN / COLLABORATORE / LETTURA con interruttori.
- Sincronizzazione dal Calendar "CoolClub PRODUZIONE": aggiornamenti, eventi annullati e riattivati, più giorni,
  tutto il giorno, ricorrenze, descrizione e colore. Ogni ora in automatico.
- Eventi manuali (solo admin), note di produzione, archiviazione.
- Impostazioni: utenti, liste a tendina (aree, provenienze), sincronizzazione manuale, tema.
- Storico delle modifiche, backup settimanale del database.
- App installabile (PWA), progettata per telefono e computer, tema chiaro e scuro.
- Corretti i difetti del test precedente: id salvati come numero, fuso orario del foglio, eventi su più giorni,
  descrizione non importata, eventi spostati o cancellati non aggiornati.
