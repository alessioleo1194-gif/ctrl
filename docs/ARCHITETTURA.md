# CTRL · Architettura

```
Telefono / computer
  └─ App CTRL (PWA, Netlify, cartella app/)
        │  POST text/plain {action, token, payload}
        ▼
  API Apps Script (backend/dist/Codice.gs) — esegue come Alessio
        ├─ Google Sheet  CTRL · DATABASE   (dati)
        ├─ Google Drive  CTRL/EVENTI…       (file, Fase 2)
        └─ Google Calendar CoolClub PRODUZIONE (sola lettura)
```

## Ambienti

| Ambiente | Server Apps Script | Database | Chi lo usa |
|---|---|---|---|
| Produzione | CTRL API | `CTRL/CTRL · DATABASE` | sito principale Netlify |
| Test | CTRL API TEST | `CTRL/_TEST/CTRL · DATABASE TEST` | anteprime Netlify (pull request) e sviluppo |

La scelta è automatica in `app/js/config.js`: i domini elencati in `PROD_HOSTS` usano la produzione, tutto il resto il test.
In alto compare il badge **TEST** quando si è sull'ambiente di prova.

## Sicurezza

- Accesso con codice di 6 cifre via email: 10 minuti, 5 tentativi, 1 invio al minuto e 5 all'ora per indirizzo.
  La risposta non rivela se un'email è autorizzata.
- Sessione di 30 giorni. Nel foglio c'è solo l'hash SHA-256 del token.
- Ruoli: OWNER (solo l'email in `ADMIN_EMAIL`), PRODUCTION (crea e modifica Plan e Material List, carica file),
  VIEWER (sola lettura). Ogni azione controlla i permessi nel backend (`Users.require`). Ogni utente può avere una scadenza
  (`scade_il`); richieste di accesso, registro accessi e dispositivi connessi sono in `13_Accessi.js` e `14_Richieste.js`.
- Visibilità degli eventi (`Staff.contesto().vede`): Owner e Production vedono tutti gli eventi; il VIEWER solo quelli a cui è assegnato
  (confermata), passati compresi, salvo il permesso `tutti_documenti` (`vedereEventi`). Un evento non visibile risponde NOT_FOUND.
- Staff (`15_Staff.js`): chi non è assegnato a un evento ne vede i dati ma non documenti, file e note; il controllo è nel
  backend (`Staff.richiediEvento` / `richiediProduzione`), non solo nell'interfaccia.
- Cambiare ruolo, email o stato, sospendere o eliminare un utente chiude subito le sue sessioni. L'eliminazione è logica
  (`utenti.eliminato`): la riga resta per lo Storico. Permessi particolari in `utenti.permessi_extra` (JSON: `tutti_documenti`,
  `carica`, `modifica`), applicati da `Users.perms`; l'Owner ha sempre tutto e non è modificabile. Il nome dell'Owner è sempre "Alessio Leo".
- Errori interni: al frontend arriva solo un messaggio generico, i dettagli restano nel registro di Apps Script.
- Netlify invia intestazioni di sicurezza (Content-Security-Policy, niente iframe, niente referrer): vedi `netlify.toml`.

## Dati

Tabelle in `backend/src/02_Schema.js`. Eventi:

- `origine = calendar`: titolo, date, orari, luogo, descrizione e colore arrivano dal Calendar (aggiornati ogni ora).
  Un evento sparito dal Calendar diventa `eliminato` (riga tenuta come promemoria, sparisce da elenco, sovrapposizioni e report) e non viene più ricreato né riattivato: **ciò che è eliminato non torna mai più** (0.18.0). Gli `archiviati` non vengono toccati. L'Owner può eliminare un evento anche da CTRL (`eventi.elimina`): resta `eliminato`. `annullato` esiste solo nei dati vecchi (migrati a `eliminato` da `setupProduzione`).
- `origine = manuale`: creati dall'admin in CTRL, modificabili interamente.
- Eventi ricorrenti: ogni occorrenza è un evento distinto (`cal_key = id@data`).
- Il colore è quello dell'evento sul Calendar; se l'evento non ne ha uno, quello del calendario.

Documenti di produzione: una produzione (`progetti`, `23_Produzioni.js`) raggruppa uno o più eventi (un festival ne ha
molti) e si crea da sola alla prima apertura (`produzione.assicura`). Ha due documenti, **Production Plan** (`plan`) e
**Material List** (`materiali`), gestiti da `24_Documenti.js`: ogni documento è un JSON salvato per intero in `documenti`,
spezzato in parti da 30.000 caratteri in `documenti_parti` (limite delle celle). Salvataggio ottimistico:
`documento.salva` manda la versione letta; se è cambiata risponde `{conflitto: true, dati}` (un dato, non un errore) e
l'app unisce le due versioni riga per riga e campo per campo (`app/js/unisci.js`) e rinvia. I dati in arrivo sono
ripuliti e limitati nel backend. I suggerimenti (crew e materiali già usati in altre produzioni) arrivano con `documento.get`.

Interfaccia a foglio: `app/js/grid.js` è la griglia nativa (celle di testo, tastiera, selezione, copia/incolla TSV da/verso
Excel con `tsv.js`, annulla/ripeti, elenchi filtrati); `views/plan.js` e `views/materiali.js` la usano dentro il guscio
`views/foglio.js` (caricamento, salvataggio automatico `salvataggio.js`, passaggio al documento). Il documento finale
(`views/doc.js`) usa `documento-dati.js` per anteprima, testo copiato e PDF (`pdf.js`, jsPDF in `app/vendor`, caricato solo quando serve).
Il PDF del documento si archivia da solo come file dell'evento (sezione piano o materiale, `documento.pdf`) quando si genera
il documento e quando si esce dal foglio dopo una modifica; "Save Changes" lo fa subito. Sostituisce il PDF precedente.
Material List in modalità **Ritiro**: checklist sul posto; la spunta è il campo `preso` della riga, salvata col documento
(stesso salvataggio e unione), non segna il PDF da aggiornare; la modalità scelta resta sul dispositivo (localStorage).
**Modelli** (`28_Modelli.js`, tabella `modelli`, contenuto in `documenti_parti` come i documenti): liste e piani senza evento,
senza spunte né date. Nel foglio "Parti da…" (modelli e documenti di altri eventi, `modelli.lista`/`modelli.get`) e
"Salva come modello"; pagina `#/modelli/<tipo>` e contenuto `#/modello/<id>` con lo stesso foglio (`crea` di plan/materiali).
Due calendari (0.15.0, `21_CalendarSync.js`), entrambi in sola lettura: CoolClub PRODUZIONE (`CALENDAR_ID`, chiave in `eventi.cal_key`)
e Cantelmo PRODUZIONE (`CALENDAR_ID_CANTELMO`, chiave in `eventi.cal_key_cantelmo`; gli ID sono in `90_Setup.js`). Lo stesso evento è
un solo evento CTRL: alla prima lettura un evento si aggancia a quello dell'altro calendario con stessa data e titolo simile
(`somiglianza`, ≥ 0,75 e unico); se l'abbinamento è incerto nasce separato con `doppione` (l'Owner sceglie Unisci o "Sono eventi
diversi", API `eventi.unisci|separa|diversi`, `separati` ricorda le scelte). Evento unito: titolo "Cantelmo: " + titolo, date, orari e
descrizione da Cantelmo; luogo e colore da CoolClub (luogo predefinito "Officine Cantelmo, Lecce"); sotto la descrizione Cantelmo la
riga "— Da CoolClub PRODUZIONE —" e la descrizione CoolClub (nomi dello staff per le proposte). Orari Cantelmo = Load-in / Load-out:
"load in" o "conv. tecnico" scritti nella descrizione, altrimenti l'inizio; la fine dell'evento o, se è tutto il giorno, "fine"
nella descrizione; differenza tra inizio e load in in `orari_nota`. Dalla 0.18.0 Cantelmo PRODUZIONE comanda per gli eventi di Cantelmo: un evento CoolClub che riguarda Cantelmo (titolo che inizia con Cantelmo o Mediateca, o luogo con Cantelmo, `CalendarSync.riguardaCantelmo`) entra solo se ha il corrispondente in Cantelmo PRODUZIONE (si legge prima Cantelmo; senza, è «saltato» e conteggiato in `sync_esito.saltati`); un evento che era in Cantelmo PRODUZIONE e ne sparisce viene eliminato anche se CoolClub lo ha ancora. Eliminato solo se sparisce da tutti i suoi calendari (o da Cantelmo, se ci era); se Cantelmo
non si legge, i suoi eventi restano come sono e l'errore va in `sync_esito.cantelmo`. Le correzioni a mano vincono come prima,
tranne quelle fatte prima che l'evento si unisse a Cantelmo: all'unione (`appenaUnitiCt`, `Giorni.usaCalendarioTutte`) lasciano il posto ai dati di Cantelmo (0.15.1).
Lettura degli allegati in CTRL (`views/lettore.js`): PDF disegnati con pdf.js 4.10.38 (build legacy in `app/vendor`, caricato
alla prima lettura) e foto; Word ed Excel si scaricano soltanto.
Nel Plan la colonna Section vale per tutte le righe sotto finché non ne scrivi un'altra (si parte da Pre Show);
le righe restano dove le scrivi, "Sort by time" le ordina, il documento è sempre ordinato per orario.

Telefono: sotto i 700 px `creaGriglia` (grid.js) restituisce `creaRigheMobile` (`righe-mobile.js`): elenco di righe e editor
a schermo intero, stesse opzioni e stessi dati del foglio a celle (che resta su tablet e desktop).

Staff e assegnazioni (`15_Staff.js`, tabella `assegnazioni`): solo l'Owner assegna. Dalla descrizione del Calendar nascono
**proposte**: CTRL cerca nel testo il "nome in calendario" di ogni utente attivo e non scaduto (`utenti.nome_calendario`,
alias separati da virgola; se vuoto, il primo nome di almeno 3 lettere), a parola intera, senza maiuscole né accenti.
Una proposta non dà alcun accesso finché l'Owner non la conferma. Stati: `proposta`, `confermata`, `scartata` ("non è lui",
ricordata), `rimossa` (tolta a mano), `decaduta` (il nome non c'è più). La sync e le modifiche a utenti ed eventi ricalcolano
le proposte (`Staff.ricalcola_`) senza toccare conferme, assegnazioni manuali e scartati. Accesso a documenti, file e note:
Owner sempre; gli altri se assegnati all'evento o a un evento della stessa produzione (festival). Ogni utente ha un colore
(`utenti.colore`, tavolozza `COLORI_UTENTE`), lo stesso su card, dettaglio e impostazioni.

Giornate e turni (`25_Giorni.js`, `26_Turni.js`, tabelle `giorni` e `turni`): ogni evento ha una riga per data. `Giorni.riallinea`
(dopo sync, creazione e modifica evento) le ricostruisce dalle date del Calendar senza mai toccare orari `manuali`: se il Calendar cambia dopo
una correzione a mano (`cal_base` ≠ `cal_inizio|cal_fine`) la giornata risulta in differenza (`diff`) finché l'utente sceglie (`giorni.calendario`).
Le giornate non si cancellano (`eliminato`); una giornata tolta a mano non ritorna con la sync. Fine ≤ inizio = giorno dopo (intervalli in minuti assoluti,
`Giorni.intervallo`). Un turno è una riga per tecnico e giornata, creato dalle assegnazioni confermate (`assegnazioni.giorni_tutti`); orari vuoti = come la giornata.
`Turni.analizza` confronta i turni della stessa persona su eventi visibili (attivi; non archiviati né eliminati): sovrapposizione / da_verificare / stesso_giorno. Solo l'Owner vede orari dei
turni, email e conflitti. I turni sono anche la base dello Staff Work Report (nessun archivio a parte).

Staff Work Report (`27_Report.js`, `app/js/views/report.js`): `report.righe` (righe + totali + riepilogo per tecnico + valori per le tendine) e `report.statistiche`
(numeri del popup sul nome: mese corrente, un conteggio per persona) leggono dai turni e richiedono `Users.require(user,'impostazioni')`, cioè solo Owner. Nessuna scrittura.
Il report conta solo gli eventi visibili sul sito (attivi; gli annullati dei dati vecchi restano segnalati): archiviati ed eliminati non compaiono né contano, in nessun conteggio (0.18.0).
Giornata "lavorata" = fine del turno passata (senza orari: dal giorno dopo); ore = ore pianificate dei turni conclusi; eventi annullati esclusi dai totali.
L'Excel si costruisce nel browser (`app/js/xlsx.js`: ZIP senza compressione + XML, nessuna libreria; `report-xlsx.js`: i tre fogli con formule e valori già calcolati).
Il popup (`app/js/stats-popup.js`) si aggancia a `nomeTag` solo se chi guarda è Owner: hover col mouse, tocco su touch (stopPropagation), bottom sheet sotto 700 px.

## Attività automatiche (trigger Apps Script)

| Funzione | Quando | Cosa fa |
|---|---|---|
| `syncOraria` | ogni ora | legge il Calendar da 30 giorni fa a 365 giorni avanti |
| `backupSettimanale` | lunedì ore 4 | copia il database in `BACKUP/`, ne tiene 8 |
| `puliziaNotturna` | ogni notte ore 3 | elimina le sessioni scadute, chiude gli accessi scaduti, pulisce il registro oltre 180 giorni |
| `pushPromemoria` | ogni sera ore 18 e ore 19 | notifica push per ogni evento di domani (vedi sotto); alle 19 riprova solo se alle 18 non è andata |

## Notifiche push (0.19.0)

- **Percorso**: trigger Apps Script (`Push.promemoria`, `backend/src/29_Push.js`) → funzione Netlify `push-invia` (`netlify/functions`, libreria `web-push`) → servizio push del browser → service worker (`app/sw.js`, eventi `push` e `notificationclick`).
  Apps Script sa chi lavora domani; Netlify ha la chiave VAPID privata.
- **Dati**: scheda `push` (un telefono per riga: `endpoint`, chiavi, `attivo`). Le chiavi non tornano mai al browser. `config.push_promemoria` = ultimo giorno già notificato.
- **Segreti** (mai nel repository): Netlify `VAPID_PRIVATE_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`, `PUSH_SECRET`; Proprietà script `PUSH_SECRET`. `PUSH_URL` e `VAPID_PUBLIC` (non segreti) li scrive `setupProduzione` dal blocco `ENVIRONMENTS`.
  Il server di test non ha `PUSH_URL`: lì le notifiche sono spente.
- **Destinatari**: tecnici con un turno attivo nella giornata di domani + tutti gli utenti attivi con ruolo OWNER o PRODUCTION. Eventi: solo attivi (non archiviati né eliminati), giornata non `fuori_calendario`.
- **Sicurezza**: la funzione risponde solo con l'intestazione `x-ctrl-secret` giusta, accetta solo endpoint di Google, Mozilla, Apple e Microsoft, al massimo 200 invii per chiamata. Un telefono che risponde 404/410 si disattiva da solo.
- **iPhone**: le notifiche funzionano solo dall'app aggiunta alla schermata Home (iOS 16.4 o successivo), con il permesso chiesto da un tocco. A ogni push si mostra sempre una notifica.

## Limiti noti

- Ogni chiamata all'API impiega circa 1-2 secondi (Apps Script): stima da misurare sul campo.
- Massimo 100 email al giorno da Apps Script con account Gmail: bastano perché i codici servono una volta ogni 30 giorni.
- Netlify gratuito: 300 crediti al mese (circa 20 pubblicazioni).

## Prestazioni (0.13.0)

- Ogni chiamata ad Apps Script costa 1,2–1,9 s di base: contano **quante chiamate si fanno in fila**, non quanto lavora ciascuna. Regola: una schermata = una chiamata, il resto in parallelo o dopo.
- `app.avvio` = profilo + impostazioni + elenco eventi. `staff.gestisci` e `turni.salva` rispondono con la lista staff **e** `evento` aggiornato.
- L'evento si disegna subito da `store.events` (stale-while-revalidate): `eventi.get` arriva in background; i riquadri che dipendono dai dati completi hanno `data-slot` (produzione, allegati, storico) e si sostituiscono da soli.
- Service worker: cache-first per l'interfaccia, mai per l'API. **Ogni modifica a `app/` richiede di aumentare `VERSION` in `app/sw.js`**; ogni nuovo modulo va aggiunto a `SHELL` (e al `modulepreload` di `index.html` se è nell'avvio): `tests/unit/sw.test.mjs` lo controlla.
- Sezioni pesanti (impostazioni, report, piano, materiali) con `import()` dinamico: non vanno importate in modo statico dai moduli dell'avvio.
- Misura: `node scripts/perf-mock.mjs` (letture dei fogli per azione, con Google simulato).
