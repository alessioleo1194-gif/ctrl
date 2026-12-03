import { h } from './ui.js';
import { store } from './app.js';
import { collegaStatistiche } from './stats-popup.js';

/** Colori delle persone: stessi nomi del backend (COLORI_UTENTE). */
export const COLORI = [['blu', 'Blu'], ['verde', 'Verde'], ['arancio', 'Arancio'], ['viola', 'Viola'], ['rosa', 'Rosa'], ['turchese', 'Turchese'], ['giallo', 'Giallo'], ['rosso', 'Rosso']];

export function primoNome(nome) {
  return String(nome || '').trim().split(/\s+/)[0] || '?';
}

export function iniziali(nome) {
  const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}

/** Etichetta colorata con il primo nome; piena se è la persona che sta guardando. */
export function nomeTag(p) {
  const io = !!(p.id && store.user && p.id === store.user.id);
  const el = h('span', { class: 'nm pc-' + p.colore + (io ? ' me' : ''), title: p.nome + (io ? ' (tu)' : '') }, primoNome(p.nome));
  collegaStatistiche(el, p);     // solo Owner: statistiche del mese sul nome
  return el;
}

/** Nomi dello staff per le card: i primi quattro e "+N" solo oltre. */
export const NOMI_IN_ANTEPRIMA = 4;
export function staffNomi(staff, max = NOMI_IN_ANTEPRIMA) {
  const out = staff.slice(0, max).map(nomeTag);
  if (staff.length > max) {
    out.push(h('span', { class: 'nm more', title: staff.slice(max).map(s => s.nome).join(', ') }, '+' + (staff.length - max)));
  }
  return out;
}
