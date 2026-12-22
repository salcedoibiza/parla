// Traductor integrado en Chrome (Translator API): ordenador y, desde Chrome 161, también Android.
// Es gratis, funciona dentro del navegador y no hay que descargar los modelos de Mozilla (más pesados).
// La app de Android no lo tiene (el WebView no lo incluye): allí se usa ML Kit.
import { isApp } from './native.js';
import { log } from './log.js';

const API = !isApp && typeof self !== 'undefined' && self.Translator && typeof self.Translator.availability === 'function'
  ? self.Translator : null;
export const supported = !!API;

const pairs = new Map(); // "es>en" → { state, tr, promise }
const listeners = new Set();
export function onChrome(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function notify() { for (const l of listeners) { try { l(); } catch { /* */ } } }

const keyOf = (a, b) => `${a}>${b}`;
const opts = (a, b) => ({ sourceLanguage: a, targetLanguage: b });

export function stateOf(a, b) { const p = pairs.get(keyOf(a, b)); return p ? p.state : 'unknown'; }
export function isReady(a, b) { return stateOf(a, b) === 'ready'; }

/** Mira si se puede traducir entre dos idiomas; si ya está descargado, lo deja listo. */
export async function check(a, b) {
  if (!API || !a || !b || a === b) return;
  const k = keyOf(a, b);
  if (pairs.has(k)) return;
  pairs.set(k, { state: 'checking' });
  try {
    const av = await API.availability(opts(a, b));
    pairs.set(k, { state: av === 'available' ? 'downloadable' : av });
    if (av === 'available') await create(a, b);
  } catch (e) {
    pairs.set(k, { state: 'unavailable' });
    log('chrome tr', k, e && e.message);
  }
  notify();
}

async function create(a, b) {
  const k = keyOf(a, b);
  const cur = pairs.get(k);
  if (cur && (cur.state === 'ready' || cur.state === 'downloading')) return;
  pairs.set(k, { state: 'downloading' });
  notify();
  try {
    const tr = await API.create(opts(a, b));
    pairs.set(k, { state: 'ready', tr });
  } catch (e) {
    // Sin un toque del usuario no deja descargar: se ofrecerá el botón
    pairs.set(k, { state: e && e.name === 'NotAllowedError' ? 'downloadable' : 'unavailable' });
    log('chrome tr create', k, e && e.message);
  }
  notify();
}

/** Descarga (si hace falta) los dos sentidos. Las dos llamadas salen a la vez para aprovechar el mismo toque. */
export function prepare(a, b) {
  if (!API) return;
  create(a, b);
  create(b, a);
}

export async function translate(text, a, b) {
  const p = pairs.get(keyOf(a, b));
  if (!p || !p.tr) throw new Error('chrome not ready');
  try {
    return await p.tr.translate(text);
  } catch (e) {
    // Chrome puede cerrar el traductor si falta memoria: se vuelve a preparar para la próxima
    if (e && e.name === 'InvalidStateError') { pairs.delete(keyOf(a, b)); check(a, b); }
    throw e;
  }
}
