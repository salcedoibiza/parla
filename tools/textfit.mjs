// Busca textos que se pisan, se cortan o se salen, en móviles estrechos y con la letra grande de Android.
// El WebView multiplica todos los tamaños de letra por el ajuste «Tamaño de fuente» del móvil: aquí se imita.
// Uso: node tools/textfit.mjs [--shots]
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { startServers } from './testserver.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'out/textfit');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const S = await startServers();
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
let bad = 0;
const SAY = '¿Podríais decirme a qué hora sale mañana el último barco hacia Formentera, por favor?';

function mock({ zoom }) {
  delete window.Translator;
  window.__zoomed = new WeakSet();
  // Igual que textZoom: cada tamaño de letra declarado, por el factor
  const px = (v) => v.replace(/([\d.]+)px/g, (_, n) => `${n * zoom}px`);
  window.__zoom = () => {
    if (zoom === 1) return;
    const walk = (rules) => { for (const r of rules) {
      if (r.cssRules && r.cssRules.length) walk(r.cssRules);
      if (!r.style || window.__zoomed.has(r)) continue;
      window.__zoomed.add(r);
      if (r.style.fontSize) r.style.fontSize = r.style.fontSize.includes('var(') ? `calc(${r.style.fontSize} * ${zoom})` : px(r.style.fontSize);
    } };
    for (const s of document.styleSheets) walk(s.cssRules);
    for (const e of document.querySelectorAll('[style*="font-size"]')) if (!window.__zoomed.has(e)) { window.__zoomed.add(e); e.style.fontSize = px(e.style.fontSize); }
  };
  const emit = (ev) => window.__parlaNative && window.__parlaNative(ev);
  window.ParlaNative = {
    info: () => JSON.stringify({ version: 't', sdk: 34, speech: true, mic: true }), getInitialLink: () => '', log() {}, hasMicPermission: () => true, hasCameraPermission: () => true,
    isSystemDark: () => false, setQuiet() {}, keepAwake() {}, vibrate() {}, setSystemBars() {}, stopSpeaking() {}, speak() {}, cancelListening() {},
    startListening(sid) { this.startContinuous(sid); },
    startContinuous(sid) { window.__sid = sid; setTimeout(() => emit({ type: 'stt', sid, ev: 'partial', text: window.__say }), 60); if (!window.__hold) setTimeout(() => { emit({ type: 'stt', sid, ev: 'final', text: window.__say }); emit({ type: 'stt', sid, ev: 'end' }); }, 200); },
    stopListening() { emit({ type: 'stt', sid: window.__sid, ev: 'end' }); },
    nanoCheck() { emit({ type: 'nanostatus', status: 'downloadable', model: '' }); }, nanoDownload() {},
    speechOfflineCheck(l) { emit({ type: 'sttoffline', lang: l, status: 'downloadable' }); }, speechOfflineDownload() {},
  };
}

function audit() {
  window.__zoom();
  const res = [];
  // Solo la capa de arriba (hoja, menú o diálogo abiertos tapan lo de debajo a propósito)
  const layer = document.querySelector('.dialog') || document.querySelector('.sheet') || document.querySelector('.drawer') || document.querySelector('.screen');
  const items = [];
  const w = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    const n = w.currentNode;
    const text = n.data.trim();
    const el = n.parentElement;
    if (!text || el.closest('.toasts, .visually-hidden, .avatar, .badge, [aria-hidden=true], style')) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.opacity === '0') continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    const box = r.getBoundingClientRect();
    if (!box.width) continue;
    // Recorte por los contenedores
    let v = { l: box.left, t: box.top, r: box.right, b: box.bottom };
    let ell = false;
    for (let p = el; p && p !== layer.parentElement; p = p.parentElement) {
      const pc = getComputedStyle(p);
      const pb = p.getBoundingClientRect();
      if (pc.textOverflow === 'ellipsis' && pc.overflowX !== 'visible') ell = true;
      if (/(auto|scroll)/.test(pc.overflowY)) { v = { l: Math.max(v.l, pb.left), t: Math.max(v.t, pb.top), r: Math.min(v.r, pb.right), b: Math.min(v.b, pb.bottom) }; }
    }
    if (v.b - v.t < 3) continue; // fuera de la vista por desplazamiento
    if (!ell && (box.right > innerWidth + 1 || box.left < -1)) res.push(`se sale de la pantalla: «${text.slice(0, 40)}»`);
    const host = el.closest('button, .btn, .chip, .row, .seg button, .bubble, .banner, .field-wrap, .info-card, .toast, .phrase, .mode');
    if (host && !ell) {
      const h = host.getBoundingClientRect();
      const s = /rotate\(180/.test('') ? 0 : 2;
      if (box.left < h.left - s || box.right > h.right + s || box.top < h.top - s || box.bottom > h.bottom + s) res.push(`no cabe en su botón o caja: «${text.slice(0, 40)}»`);
    }
    const lines = [...r.getClientRects()].map((q) => ({ l: Math.max(q.left, v.l), t: Math.max(q.top, v.t), r: Math.min(q.right, v.r), b: Math.min(q.bottom, v.b) })).filter((q) => q.r > q.l && q.b > q.t);
    items.push({ text, el, lines, ell });
  }
  for (const c of layer.querySelectorAll('.chip, .btn, .seg button')) if (c.scrollWidth > c.clientWidth + 1) res.push(`se corta: «${c.innerText.trim().slice(0, 40)}»`);
  // Iconos: cuentan como algo que no se puede pisar
  for (const s of layer.querySelectorAll('svg')) {
    const b = s.getBoundingClientRect();
    if (!b.width || s.closest('.toasts, [aria-hidden=true]:not(svg)')) continue;
    items.push({ text: '(icono)', el: s, svg: true, lines: [{ l: b.left + 2, t: b.top + 2, r: b.right - 2, b: b.bottom - 2 }] });
  }
  const pinned = (e) => e.closest('.topbar, .footer, .lang-search, .sheet-head, .home-head');
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i]; const b = items[j];
    if (a.svg && b.svg) continue;
    if (a.el.closest('h1') && a.el.closest('h1') === b.el.closest('h1')) continue; // dos líneas del mismo titular
    if (a.el.contains(b.el) && a.el !== b.el && b.svg === undefined && a.svg) continue;
    if (pinned(a.el) !== pinned(b.el)) continue;
    for (const p of a.lines) for (const q of b.lines) {
    const x = Math.min(p.r, q.r) - Math.max(p.l, q.l);
    const y = Math.min(p.b, q.b) - Math.max(p.t, q.t);
    // Las líneas de un titular apretado se rozan sin pisarse: se mira que coincidan de verdad
    if (x > 3 && y > Math.max(4, Math.min(p.b - p.t, q.b - q.t) * 0.25) && !a.ell && !b.ell) res.push(`se pisan: «${a.text.slice(0, 30)}» y «${b.text.slice(0, 30)}»`);
    }
  }
  return [...new Set(res)];
}

async function run(width, zoom, ui) {
  const tag = `${width}px letra ${Math.round(zoom * 100)}% ${ui}`;
  const found = new Map();
  const phone = async (name, lang) => {
    const ctx = await browser.newContext({ viewport: { width, height: width < 350 ? 640 : 780 }, deviceScaleFactor: 1.5, locale: ui === 'es' ? 'es-ES' : 'en-US' });
    await ctx.addInitScript(({ m, t }) => { window.__PARLA_BROKERS__ = [m, m, m]; window.__PARLA_TRANSLATE_URL__ = t; }, { m: S.urls.mqtt, t: S.urls.tr });
    await ctx.addInitScript(mock, { zoom });
    const p = await ctx.newPage();
    p.setDefaultTimeout(9000);
    await p.goto(S.urls.web);
    await p.waitForSelector('.welcome');
    p.nm = name;
    p.lg = lang;
    return p;
  };
  const enter = async (p) => {
    await p.fill('input[autocomplete="name"]', p.nm);
    await p.click('.welcome .select-row');
    await p.fill('.lang-search input', p.lg);
    await p.click('.lang-item >> nth=0');
    await p.click('.welcome .btn.block');
    await p.waitForSelector('.modes');
  };
  const see = async (p, where) => {
    await p.waitForTimeout(330);
    await p.evaluate(() => window.__zoom());
    await p.waitForTimeout(60);
    let r = await p.evaluate(audit);
    // También la parte de abajo de las pantallas largas
    const scrolled = await p.evaluate(() => { const l = document.querySelector('.sheet .sheet-body') || document.querySelector('.sheet .body, .screen .body'); if (!l || l.scrollHeight <= l.clientHeight + 4) return false; l.scrollTop = 1e6; return true; });
    if (process.argv.includes('--shots') || r.length) await p.screenshot({ path: path.join(out, `${width}-${zoom}-${ui}-${where}.png`) });
    if (scrolled) { await p.waitForTimeout(80); r = r.concat(await p.evaluate(audit)); await p.evaluate(() => { const l = document.querySelector('.sheet .sheet-body') || document.querySelector('.sheet .body, .screen .body'); l.scrollTop = 0; }); }
    if (r.length) found.set(where, [...new Set(r)]);
  };
  const a = await phone('Maximiliano Fernández', ui === 'es' ? 'espa' : 'engl');
  await see(a, '01-bienvenida');
  await enter(a);
  await see(a, '02-inicio');
  await a.click('.home-head .icon-btn');
  await see(a, '03-menu');
  const rows = await a.$$eval('.drawer .menu-list .row', (e) => e.length);
  for (let i = 0; i < rows; i++) {
    if (i) await a.click('.home-head .icon-btn');
    await a.click(`.drawer .menu-list .row >> nth=${i}`);
    await see(a, `04-menu-${i}`);
    await a.click('.topbar .icon-btn >> nth=0');
    await a.waitForSelector('.modes');
  }
  await a.click('.mode.m-talk');
  await see(a, '05-nuevo-discurso');
  await a.click('.sheet-head .icon-btn');
  await a.click('.mode.m-listen');
  await see(a, '06-escucha');
  await a.click('.topbar .icon-btn >> nth=0');
  await a.click('.mode.m-join');
  await see(a, '07-unirse');
  await a.click('.topbar .icon-btn >> nth=0');
  // Un solo móvil
  await a.evaluate((x) => { window.__say = x; }, SAY);
  await a.click('.mode.m-conv');
  await see(a, '08-nueva-conversacion');
  await a.click('.sheet .seg button >> nth=2');
  await see(a, '09-un-movil');
  await a.click('.sheet .btn.block');
  await a.waitForSelector('.face');
  await see(a, '10-cara');
  await a.click('.face-half:not(.other) .mic');
  await a.waitForTimeout(700);
  await see(a, '11-cara-hablando');
  await a.click('.face-bar .icon-btn >> nth=0');
  // Conversación
  await a.click('.mode.m-conv');
  await a.click('.sheet .seg button >> nth=0');
  await a.click('.sheet .btn.block');
  await a.waitForSelector('.code-big');
  await see(a, '12-invitar');
  const code = (await a.textContent('.code-big')).trim();
  await a.click('.sheet-head .icon-btn');
  await see(a, '13-conversacion-vacia');
  const b = await phone('Bartholomäus Schwarzenegger', 'deut');
  await enter(b);
  await b.click('.mode.m-join');
  await b.fill('.input.code', code);
  await b.click('.pad .btn.block');
  await b.waitForSelector('.composer');
  await b.waitForTimeout(500);
  await a.click('.quick');
  await see(a, '14-frases');
  await a.click('.phrase button >> nth=0');
  await a.waitForTimeout(700);
  await b.fill('.composer textarea', SAY);
  await b.waitForTimeout(400);
  await b.press('.composer textarea', 'Enter');
  await a.waitForTimeout(900);
  await see(a, '15-conversacion');
  await a.evaluate(() => { window.__hold = true; });
  await a.click('.composer .mic, .footer .mic');
  await a.waitForTimeout(900);
  await see(a, '16-dictando');
  await see(b, '17-otro-habla');
  await a.click('.composer .mic, .footer .mic');
  const leave = async (p) => {
    await p.click('.topbar .icon-btn >> nth=0');
    await p.waitForTimeout(300);
    if (await p.$('.dialog')) { await see(p, '18-salir'); await p.click('.dialog .actions .btn >> nth=0'); }
    await p.waitForSelector('.modes');
  };
  await b.context().close();
  await a.waitForTimeout(500);
  await leave(a);
  // Discurso
  await a.click('.mode.m-talk');
  await a.click('.sheet .btn.block');
  await a.waitForSelector('.code-big');
  const code2 = (await a.textContent('.code-big')).trim();
  await a.click('.sheet-head .icon-btn');
  await see(a, '19-discurso-vacio');
  const c = await phone('Bartholomäus Schwarzenegger', ui === 'es' ? 'espa' : 'engl');
  await enter(c);
  await c.click('.mode.m-join');
  await c.fill('.input.code', code2);
  await c.click('.pad .btn.block');
  await c.waitForSelector('.stage');
  await see(c, '20-oyente');
  await c.click('.footer .btn');
  await see(c, '21-mano');
  await a.click('.mic.big');
  await a.waitForTimeout(900);
  await see(a, '22-guia');
  await see(c, '23-oyente-directo');
  await c.context().close();
  await a.click('.mic.big');
  await leave(a);
  await a.click('.home-head .icon-btn');
  await a.click('.drawer .menu-list .row >> nth=0');
  await see(a, '24-historial');
  await a.click('.hist-item >> nth=0');
  await see(a, '25-historial-detalle');
  await a.context().close();
  console.log(`${found.size ? '✗' : '✓'} ${tag}`);
  for (const [k, v] of found) for (const x of v) { bad++; console.log(`    ${k}: ${x}`); }
}

const SIZES = [[320, 1], [360, 1], [360, 1.15], [360, 1.3], [412, 1.3], [393, 1.5]];
for (const [w, z] of SIZES) for (const ui of w === 360 ? ['es', 'en'] : ['es']) {
  try { await run(w, z, ui); } catch (e) { bad++; console.log(`✗ ${w} ${z} ${ui}: ${e.message.split('\n').slice(0, 4).join(' | ')}`); }
}
console.log(bad ? `\n${bad} PROBLEMAS` : '\nTODO OK');
await browser.close();
process.exit(bad ? 1 : 0);
