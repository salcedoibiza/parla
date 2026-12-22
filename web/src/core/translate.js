// Traducción con el servicio web gratuito de Google Translate.
// Se llama directamente desde la página (una sola conexión que se reutiliza, más rápido);
// si falla, se prueba a través de Android y después con alternativas gratuitas.
import { native, onNative } from './native.js';
import { log } from './log.js';
import { canLocal, translateLocal, translateLocalMany } from './localtr.js';
import { canNano, translateNano } from './nano.js';

const cache = new Map();
const inflight = new Map();
const detected = new Map();
const CACHE_MAX = 1500;

// ---------- descanso cuando un servicio nos limita ----------
// Si Google (u otro) responde "demasiadas peticiones", se deja de insistir un rato: mientras tanto
// traduce el propio móvil o el servicio de reserva. Cada vez que repite, el descanso es más largo.
class LimitError extends Error {}
const LIMIT_CODES = new Set([403, 429, 503]);
const gates = { google: { until: 0, strikes: 0, slow: 0 }, dict: { until: 0, strikes: 0, slow: 0 }, memory: { until: 0, strikes: 0, slow: 0 } };

export function serviceResting(name = 'google') { return Date.now() < gates[name].until; }

function rest(name, ms) {
  const g = gates[name];
  g.strikes = Math.min(g.strikes + 1, 5);
  g.until = Date.now() + Math.min(10 * 60000, ms * 2 ** (g.strikes - 1));
  log('translate rest', name, Math.round((g.until - Date.now()) / 1000), 's');
}

async function through(name, fn) {
  const g = gates[name];
  if (serviceResting(name)) throw new LimitError(`${name} resting`);
  try {
    const out = await fn();
    g.strikes = 0;
    g.slow = 0;
    return out;
  } catch (e) {
    // Varias peticiones van a la vez: solo cuenta la primera que avisa del límite
    if (serviceResting(name)) throw e;
    if (e instanceof LimitError) rest(name, 30000);
    else if (e && e.message === 'timeout' && ++g.slow >= 3) { g.slow = 0; rest(name, 10000); }
    throw e;
  }
}

function checkStatus(res, name) {
  if (res.ok) return;
  if (LIMIT_CODES.has(res.status)) throw new LimitError(`${name} ${res.status}`);
  throw new Error(`${name} ${res.status}`);
}

/** Parte un texto largo por frases (o por palabras) en trozos de como mucho `max` según `size`. */
export function splitText(text, max, size = (s) => s.length) {
  if (size(text) <= max) return [text];
  const out = [];
  let cur = '';
  const add = (piece) => {
    if (cur && size(cur + piece) > max) { out.push(cur); cur = ''; }
    cur += piece;
  };
  for (const sentence of text.match(/[^.!?…。！？\n]+[.!?…。！？\n]*\s*|[.!?…。！？\n]+\s*/g) || [text]) {
    if (size(sentence) <= max) { add(sentence); continue; }
    for (const word of sentence.match(/\S+\s*|\s+/g) || [sentence]) {
      if (size(word) <= max) { add(word); continue; }
      // Idiomas sin espacios o palabras larguísimas
      for (const ch of word) add(ch);
    }
  }
  if (cur) out.push(cur);
  return out;
}
const bytes = (s) => new TextEncoder().encode(s).length;
let seq = 0;
const pending = new Map();

onNative((ev) => {
  if (ev.type !== 'translate') return;
  const p = pending.get(ev.id);
  if (!p) return;
  pending.delete(ev.id);
  if (ev.ok) p.resolve(ev.text);
  else p.reject(/http (403|429|503)/.test(ev.error || '') ? new LimitError(ev.error) : new Error(ev.error || 'translate failed'));
});

function nativeTranslate(text, sl, tl) {
  return new Promise((resolve, reject) => {
    const id = `t${++seq}`;
    pending.set(id, { resolve, reject });
    try {
      native.translate(id, text, sl, tl);
    } catch (e) {
      pending.delete(id);
      reject(e);
      return;
    }
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error('timeout')); }
    }, 8000);
  });
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

// Permite a las pruebas redirigir el traductor
const override = typeof window !== 'undefined' && window.__PARLA_TRANSLATE_URL__;
const GTX = override || 'https://translate.googleapis.com/translate_a/single';

async function gtx(text, sl, tl, ms = 4000) {
  const url = `${GTX}?client=gtx&dt=t&ie=UTF-8&oe=UTF-8&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}`;
  let res;
  if (text.length > 1500) {
    res = await withTimeout(fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `q=${encodeURIComponent(text)}`,
    }), ms);
  } else {
    res = await withTimeout(fetch(`${url}&q=${encodeURIComponent(text)}`), ms);
  }
  checkStatus(res, 'gtx');
  const data = await res.json();
  const segs = data && data[0];
  if (!Array.isArray(segs)) throw new Error('gtx format');
  if (sl === 'auto' && typeof data[2] === 'string') detected.set(text, data[2]);
  return segs.map((s) => (s && typeof s[0] === 'string' ? s[0] : '')).join('');
}

async function chromeDict(text, sl, tl) {
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(text)}`;
  const res = await withTimeout(fetch(url), 6000);
  checkStatus(res, 'dict');
  const data = await res.json();
  // Formatos posibles: ["texto"] | [["texto","es"]] | {sentences:[{trans}]}
  if (Array.isArray(data)) {
    const first = data[0];
    if (typeof first === 'string') return data.join('');
    if (Array.isArray(first)) return data.map((d) => d[0]).join('');
  }
  if (data && Array.isArray(data.sentences)) return data.sentences.map((s) => s.trans || '').join('');
  throw new Error('dict format');
}

// MyMemory admite 500 bytes por petición: los textos largos se traducen por partes
async function myMemory(text, sl, tl) {
  const parts = splitText(text, 480, bytes);
  if (parts.length > 12) throw new Error('mymemory too long');
  const out = [];
  for (const p of parts) out.push(await myMemoryOne(p.trim(), sl, tl));
  return out.join(' ');
}

async function myMemoryOne(text, sl, tl) {
  const s = sl === 'auto' ? 'autodetect' : sl;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(s)}|${encodeURIComponent(tl)}`;
  const res = await withTimeout(fetch(url), 6000);
  checkStatus(res, 'mymemory');
  const data = await res.json();
  const out = data && data.responseData && data.responseData.translatedText;
  // Al agotar el cupo diario responde con un aviso en lugar de la traducción
  if (Number(data && data.responseStatus) === 429 || /^MYMEMORY WARNING/i.test(out || '')) throw new LimitError('mymemory quota');
  if (!out) throw new Error('mymemory');
  return out;
}

function keyOf(text, sl, tl) {
  return `${sl}|${tl}|${text}`;
}

/** Traducción ya hecha (sin esperar). */
export function cachedTranslation(text, sl, tl) {
  const src = String(text || '').trim();
  if (!src) return '';
  if (sl === tl) return src;
  return cache.get(keyOf(src, sl, tl)) || null;
}

/** Idioma detectado por el traductor cuando se usó sl = 'auto'. */
export function detectedLang(text) {
  return detected.get(String(text || '').trim()) || null;
}

/** Abre la conexión con el traductor por adelantado, para que la primera traducción sea rápida. */
let warmed = 0;
export function warmUp() {
  if (Date.now() - warmed < 60000) return;
  warmed = Date.now();
  gtx('hola', 'es', 'en', 6000).catch(() => {});
}

async function gtxLong(text, sl, tl) {
  const parts = splitText(text, 4000);
  if (parts.length === 1) return gtx(text, sl, tl);
  const out = [];
  for (const p of parts) out.push(await gtx(p, sl, tl, 8000));
  return out.join(' ');
}

async function doTranslate(src, sl, tl, live) {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  // En el móvil: Gemini Nano si lo hay (más natural) y, si no, el traductor de siempre
  const local = [];
  if (!live && canNano(sl, tl)) local.push(() => translateNano(src, sl, tl));
  if (canLocal(sl, tl)) local.push(() => translateLocal(src, sl, tl, 5000));
  const google = [() => through('google', () => gtxLong(src, sl, tl))];
  // Lo que se traduce mientras alguien habla no gasta los servicios de reserva
  if (native && !override && !live) google.push(() => through('google', () => nativeTranslate(src, sl, tl)));
  // Sin conexión, o si Google nos ha limitado, primero la traducción del móvil
  const attempts = offline || serviceResting() ? [...local, ...google] : [...google, ...local];
  if (!override && !live) {
    attempts.push(() => through('dict', () => chromeDict(src, sl, tl)));
    attempts.push(() => through('memory', () => myMemory(src, sl, tl)));
  }
  let lastErr = null;
  for (const a of attempts) {
    try {
      const out = await a();
      if (out && out.trim()) return out;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('translate failed');
}

/**
 * Traduce un texto. sl/tl son códigos del traductor (ver langs.js -> tr). sl puede ser 'auto'.
 * live: texto a medias mientras alguien habla (no usa los servicios de reserva).
 */
export function translate(text, sl, tl, { live = false } = {}) {
  const src = String(text || '').trim();
  if (!src) return Promise.resolve('');
  if (sl === tl) return Promise.resolve(src);
  const key = keyOf(src, sl, tl);
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  // Si ya se está traduciendo lo mismo, se espera a esa misma petición
  if (inflight.has(key)) return live ? inflight.get(key) : inflight.get(key).catch(() => doTranslate(src, sl, tl, false));
  const p = doTranslate(src, sl, tl, live)
    .then((out) => {
      cache.set(key, out);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      return out;
    })
    .catch((e) => {
      if (!live) log('translate failed', sl, tl, e && e.message);
      throw e;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Traduce a varios idiomas a la vez. Devuelve { tl: texto } con los que salieron bien. */
export async function translateMany(text, sl, tls, timeoutMs = 6000) {
  const out = {};
  await Promise.all(tls.map(async (tl) => {
    if (tl === sl) return;
    try {
      out[tl] = await withTimeout(translate(text, sl, tl), timeoutMs);
    } catch { /* el receptor lo traducirá por su cuenta */ }
  }));
  return out;
}

/** Traduce una lista de frases cortas en pocas peticiones (una por línea). */
export async function translateLines(lines, sl, tl) {
  // Sin conexión, todas a la vez con el traductor del dispositivo
  if (typeof navigator !== 'undefined' && navigator.onLine === false && canLocal(sl, tl)) {
    try {
      const out = await translateLocalMany(lines, sl, tl);
      if (out.every((x) => x != null)) return out;
    } catch { /* se intenta como siempre */ }
  }
  const result = new Array(lines.length).fill(null);
  const BATCH = 35;
  for (let i = 0; i < lines.length; i += BATCH) {
    const chunk = lines.slice(i, i + BATCH);
    try {
      const joined = chunk.join('\n');
      const out = await translate(joined, sl, tl);
      const parts = out.split('\n');
      if (parts.length === chunk.length) {
        parts.forEach((p, j) => { result[i + j] = p.trim(); });
        continue;
      }
    } catch { /* se intenta una a una */ }
    // De una en una en grupos pequeños para no saturar el servicio
    for (let k = 0; k < chunk.length; k += 5) {
      await Promise.all(chunk.slice(k, k + 5).map(async (line, j) => {
        try { result[i + k + j] = await translate(line, sl, tl); } catch { /* */ }
      }));
    }
  }
  return result;
}

/**
 * Traducción rápida para enseñar al momento: en el móvil si se puede (casi instantánea);
 * si no, la de Google.
 */
export function translateFast(text, sl, tl, opts) {
  const src = String(text || '').trim();
  if (!src) return Promise.resolve('');
  const done = cachedTranslation(src, sl, tl);
  if (done) return Promise.resolve(done);
  if (canLocal(sl, tl)) return translateLocal(src, sl, tl, 2500).catch(() => translate(src, sl, tl, opts));
  return translate(src, sl, tl, opts);
}
