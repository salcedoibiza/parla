// Dictado sin internet (solo app, Android 12 o posterior): estado y descarga por idioma.
import { native, onNative } from './native.js';

const state = new Map(); // bcp → installed | pending | downloadable | unsupported | unknown
const listeners = new Set();
export function onSttOffline(fn) { listeners.add(fn); return () => listeners.delete(fn); }

onNative((ev) => {
  if (ev.type !== 'sttoffline') return;
  state.set(ev.lang, ev.status);
  for (const l of listeners) { try { l(); } catch { /* */ } }
});

export function sttOfflineState(bcp) { return state.get(bcp) || null; }
export function checkSttOffline(bcp) {
  if (native && native.speechOfflineCheck) { try { native.speechOfflineCheck(bcp); } catch { /* */ } }
}
export function downloadSttOffline(bcp) {
  if (native && native.speechOfflineDownload) { try { native.speechOfflineDownload(bcp); } catch { /* */ } }
}
