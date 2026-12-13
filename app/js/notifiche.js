import { api } from './api.js';
import { h, icon, sheet, toast, loading } from './ui.js';
import { ambiente, motivoNonDisponibile, permessoAttuale, sottoscrizioneCorrente, attiva, disattiva } from './push.js';
import { stamp } from './format.js';

/**
 * Finestra «Notifiche» (campanella nella barra, per tutti): attivare o spegnere le notifiche su questo telefono,
 * provarle e, per l'Owner, vedere cosa partirebbe stasera.
 */
export async function apriNotifiche() {
  const corpo = h('div', { class: 'notifiche-corpo' }, loading('Caricamento…'));
  const dlg = sheet(h('div', { class: 'notifiche' },
    h('div', { class: 'ore-testa' },
      h('h2', {}, 'Notifiche'),
      h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Chiudi', onclick: () => dlg.close() }, icon('x'))),
    corpo));
  try { await disegna(corpo); }
  catch (e) { corpo.replaceChildren(h('div', { class: 'banner' }, e.message || 'Notifiche non disponibili')); }
}

async function disegna(corpo) {
  const qui = await sottoscrizioneCorrente();
  const stato = await api('push.stato', { endpoint: qui ? qui.endpoint : '' });
  const miei = stato.dispositivi || [];
  // attivo su questo telefono: il browser ha la sottoscrizione, il permesso c'è e il server la conosce come attiva
  const questoAttivo = !!qui && permessoAttuale() === 'granted' && miei.some(d => d.questo);
  const motivo = motivoNonDisponibile();
  const rinnova = () => disegna(corpo).catch(e => corpo.replaceChildren(h('div', { class: 'banner' }, e.message)));

  const testo = stato.sempre
    ? 'Ogni sera alle 18:00 ricevi un avviso per ogni evento di domani, con load-in e tecnici. Come Owner o Production li ricevi sempre, anche se non sei assegnato.'
    : 'La sera prima di ogni evento in cui lavori, alle 18:00, ricevi un avviso con load-in e tecnici.';
  const parti = [h('p', { class: 'help', style: { margin: 0 } }, testo)];

  if (!stato.configurato) {
    parti.push(h('div', { class: 'banner' }, 'Le notifiche non sono ancora attive su questo server.'));
  } else if (motivo) {
    parti.push(h('div', { class: 'banner' }, motivo));
  } else {
    parti.push(h('div', { class: 'row' },
      h('span', { class: 'tag' + (questoAttivo ? ' ok' : '') }, questoAttivo ? 'Attive su questo telefono' : permessoAttuale() === 'denied' ? 'Bloccate dal telefono' : 'Non attive su questo telefono')));
    const azioni = h('div', { class: 'actions', style: { justifyContent: 'flex-start' } });
    if (!questoAttivo) {
      const b = h('button', { class: 'btn primary', type: 'button' }, icon('bell'), 'Attiva notifiche');
      b.onclick = async () => {
        b.disabled = true;
        try { await attiva(stato.pubblica); toast('Notifiche attivate'); await rinnova(); }
        catch (e) { toast(e.message || 'Non è stato possibile attivare le notifiche', 'err'); b.disabled = false; }
      };
      azioni.append(b);
    } else {
      const p = h('button', { class: 'btn', type: 'button' }, 'Invia notifica di prova');
      p.onclick = async () => {
        p.disabled = true;
        try { const r = await api('push.prova', {}); toast(r.ok ? 'Notifica inviata' : 'Invio non riuscito', r.ok ? '' : 'err'); }
        catch (e) { toast(e.message, 'err'); }
        finally { p.disabled = false; }
      };
      const s = h('button', { class: 'btn', type: 'button' }, 'Disattiva');
      s.onclick = async () => {
        s.disabled = true;
        try { await disattiva(); toast('Notifiche disattivate'); await rinnova(); }
        catch (e) { toast(e.message, 'err'); s.disabled = false; }
      };
      azioni.append(p, s);
    }
    parti.push(azioni);
    if (!questoAttivo && ambiente().ios) parti.push(h('p', { class: 'help', style: { margin: 0 } }, 'Dopo aver toccato il pulsante, rispondi «Consenti» alla richiesta del telefono.'));
  }

  if (miei.length) {
    parti.push(h('div', {},
      h('p', { class: 'help', style: { margin: '0 0 4px' } }, 'I tuoi telefoni con le notifiche attive'),
      h('ul', { class: 'plain' }, ...miei.map(d => h('li', {}, d.dispositivo || 'Telefono', d.ultimo_invio ? h('span', { class: 'help' }, ' · ultimo avviso ' + stamp(d.ultimo_invio)) : null)))));
  }

  corpo.replaceChildren(...parti);
  if (stato.sempre && stato.configurato) corpo.append(await anteprimaStasera());
}

/** Per l'Owner: cosa partirebbe alla prossima 18:00. */
async function anteprimaStasera() {
  const box = h('div', { class: 'notifiche-anteprima' });
  try {
    const a = await api('push.anteprima', {});
    box.append(h('p', { class: 'help', style: { margin: '8px 0 4px' } }, a.messaggi.length
      ? `Alle 18:00 partono ${a.messaggi.length} avvisi per domani${a.gia_inviato ? ' (già inviati)' : ''}:`
      : 'Domani non ci sono eventi: alle 18:00 non parte nulla.'));
    a.messaggi.forEach(m => box.append(h('div', { class: 'card', style: { padding: '8px 12px', margin: '0 0 6px' } },
      h('div', { style: { fontWeight: 600 } }, m.titolo),
      h('div', { class: 'help', style: { whiteSpace: 'pre-line' } }, m.testo),
      h('div', { class: 'help' }, `${m.telefoni} telefoni`))));
  } catch { /* l'anteprima è un di più: senza non si blocca la finestra */ }
  return box;
}
