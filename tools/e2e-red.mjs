// Pruebas de la 0.5.0: cortes de red, reparto de idiomas, frases rápidas, cara a cara, PDF y web en ordenador.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { startServers } from './testserver.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const shots = path.join(root, 'out/shots5');
fs.mkdirSync(shots, { recursive: true });
const S = await startServers();
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
let bad = 0;
const ok = (c, m) => { console.log(c ? '  ✓' : '  ✗', m); if (!c) bad++; };

function mockNative() {
  const emit = (ev) => window.__parlaNative && window.__parlaNative(ev);
  window.__spoken = [];
  window.ParlaNative = {
    info: () => JSON.stringify({ version: 't', sdk: 34, speech: true, mic: true }), getInitialLink: () => '', log() {},
    hasMicPermission: () => true, hasCameraPermission: () => true, isSystemDark: () => false,
    setQuiet() {}, keepAwake() {}, vibrate() {}, setSystemBars() {}, stopSpeaking() {},
    speak(id, text, bcp) { window.__spoken.push({ text, bcp }); setTimeout(() => emit({ type: 'tts', id, ev: 'done' }), 50); },
    startListening(sid) { this.startContinuous(sid); },
    startContinuous(sid) {
      window.__sid = sid;
      const words = (window.__say || '').split(' ');
      let i = 0;
      clearInterval(window.__iv);
      window.__iv = setInterval(() => {
        i++;
        const text = window.__say ? words.slice(0, i).join(' ') : Array.from({ length: i }, (_, k) => `palabra${k}`).join(' ');
        emit({ type: 'stt', sid, ev: 'partial', text });
        if (window.__say && i >= words.length) { clearInterval(window.__iv); emit({ type: 'stt', sid, ev: 'final', text }); emit({ type: 'stt', sid, ev: 'end' }); }
      }, window.__say ? 120 : 300);
    },
    stopListening() { clearInterval(window.__iv); emit({ type: 'stt', sid: window.__sid, ev: 'end' }); },
    cancelListening() { clearInterval(window.__iv); },
    printHtml(html, title) { window.__pdf = { html, title }; },
    nanoCheck() { emit({ type: 'nanostatus', status: 'downloadable', model: '' }); }, nanoDownload() { emit({ type: 'nanostatus', status: 'available', model: 'nano-v4' }); },
    speechOfflineCheck(l) { emit({ type: 'sttoffline', lang: l, status: 'downloadable' }); }, speechOfflineDownload(l) { emit({ type: 'sttoffline', lang: l, status: 'installed' }); },
  };
}

async function phone(name, lang, { app = false, dark = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'es-ES', colorScheme: dark ? 'dark' : 'light' });
  await ctx.addInitScript(({ m, t }) => { delete window.Translator; window.__PARLA_BROKERS__ = [m, m, m]; window.__PARLA_TRANSLATE_URL__ = t; }, { m: S.urls.mqtt, t: S.urls.tr });
  if (app) await ctx.addInitScript(mockNative);
  const p = await ctx.newPage();
  p.reqs = 0;
  p.on('request', (r) => { if (r.url().includes('translate_a')) p.reqs++; });
  p.on('pageerror', (e) => { ok(false, `${name}: ${e.message}`); });
  await p.goto(S.urls.web);
  await p.fill('input[autocomplete="name"]', name);
  await p.click('.welcome .select-row');
  await p.fill('.lang-search input', lang);
  await p.click('.lang-item >> nth=0');
  await p.click('.welcome .btn.block');
  await p.waitForSelector('.modes');
  return p;
}
const shot = async (p, n) => { await p.waitForTimeout(300); await p.screenshot({ path: path.join(shots, `${n}.png`) }); };
async function host(p, sel) {
  await p.click(sel);
  await p.click('.sheet .btn.block');
  await p.waitForSelector('.code-big');
  const c = (await p.textContent('.code-big')).trim();
  await p.click('.sheet-head .icon-btn');
  return c;
}
/** Se une y devuelve la conexión del servidor de ese móvil, para poder cortarla. */
async function join(p, code) {
  const before = new Set(Object.keys(S.broker.clients));
  await p.click('.mode >> nth=4');
  await p.fill('.input.code', code);
  await p.click('.pad .btn.block');
  await p.waitForSelector('.composer, .stage', { timeout: 15000 });
  await p.waitForTimeout(400);
  return Object.keys(S.broker.clients).filter((k) => !before.has(k));
}
const cut = (ids) => ids.forEach((id) => S.broker.clients[id] && S.broker.clients[id].conn.destroy());
const say = async (p, x) => { await p.waitForSelector('.composer textarea', { timeout: 9000 }); await p.fill('.composer textarea', x); await p.waitForTimeout(350); await p.press('.composer textarea', 'Enter'); await p.waitForTimeout(250); };
const heard = (p) => p.$$eval('.msg.other:not(.live) .bubble > div:first-child', (e) => e.map((x) => x.innerText));

try {
  console.log('1) Cortes de red en una conversación');
  const ana = await phone('Ana', 'espa');
  const code = await host(ana, '.mode.m-conv');
  const anaIds = Object.keys(S.broker.clients);
  const mario = await phone('Mario', 'ital');
  const marioIds = await join(mario, code);
  await say(ana, 'uno');
  await mario.waitForTimeout(900);
  cut(marioIds);
  await say(ana, 'dos');
  await say(ana, 'tres');
  await mario.waitForTimeout(6500);
  let h = await heard(mario);
  ok(h.join('|') === '[it] uno|[it] dos|[it] tres', `Mario recupera lo perdido y en orden: ${h.join(' | ')}`);
  ok(!(await ana.$$eval('.toast', (e) => e.map((x) => x.innerText))).some((x) => /ha salido/.test(x)), 'Un corte breve no se anuncia como «ha salido»');
  // Ahora se le corta al anfitrión mientras habla el otro
  cut(Object.keys(S.broker.clients).filter((k) => anaIds.includes(k)));
  await say(mario, 'quattro');
  await ana.waitForTimeout(7500);
  h = await heard(ana);
  ok(h.includes('[es] quattro'), `El anfitrión también recupera: ${h.join(' | ')}`);
  await say(ana, 'cinco');
  await mario.waitForTimeout(1200);
  h = await heard(mario);
  ok(h.filter((x) => x === '[it] cinco').length === 1 && h.length === 4, `Después todo sigue, sin repetidos (${h.length})`);
  const berta = await phone('Berta', 'fran');
  await join(berta, code);
  await berta.waitForTimeout(1200);
  ok((await heard(berta)).length === 0, 'Quien entra tarde no ve lo que se dijo antes');

  console.log('2) Frases rápidas');
  await ana.click('.quick');
  await shot(ana, '1-frases');
  await ana.fill('.sheet .input', 'Soy alérgica a los frutos secos.');
  await ana.click('.sheet .btn');
  await ana.click('.phrase button >> nth=0');
  await mario.waitForFunction(() => document.body.innerText.includes('[it] Soy alérgica'), null, { timeout: 6000 });
  ok(true, 'Una frase propia se guarda y se envía con un toque');
  await ana.waitForTimeout(800);
  await shot(ana, '2-conversacion');
  for (const p of [ana, mario, berta]) await p.context().close();

  console.log('3) Discurso con 7 idiomas');
  const guia = await phone('Lucía', 'espa', { app: true });
  const c2 = await host(guia, '.mode.m-talk');
  const people = [];
  for (const l of ['ital', 'fran', 'deut', 'engl', 'neder', 'pols', 'svens']) { const p = await phone(l, l); p.ids = await join(p, c2); people.push(p); }
  await guia.waitForTimeout(1200);
  guia.reqs = 0;
  for (const p of people) p.reqs = 0;
  await guia.click('.mic.big');
  await guia.waitForTimeout(12000);
  const perMin = Math.round(guia.reqs * 5);
  ok(perMin < 260, `El guía hace ${perMin} peticiones por minuto con 7 idiomas (antes unas 700); oyentes: ${people.map((p) => p.reqs * 5).join(', ')}`);
  const live = await Promise.all(people.map((p) => p.evaluate(() => { const e = document.querySelector('.subtitle-card.speaker'); return e ? e.innerText.replace(/\s+/g, ' ') : ''; })));
  ok(live.every((x) => /\[\w+\] palabra0/.test(x)), 'Los 7 oyentes ven la traducción en directo');
  await guia.context().close();
  for (const p of people) await p.context().close();

  console.log('4) Cara a cara');
  const eva = await phone('Eva', 'espa', { app: true });
  await shot(eva, '3-inicio');
  await eva.click('.mode.m-conv');
  await shot(eva, '4-nueva');
  await eva.click('.sheet .seg button >> nth=2');
  await shot(eva, '5-un-movil');
  await eva.click('.sheet .btn.block');
  await eva.waitForSelector('.face');
  await shot(eva, '6-cara-vacio');
  await eva.evaluate(() => { window.__say = '¿A qué hora sale el último barco a Formentera?'; });
  await eva.click('.face-half:not(.other) .mic');
  await eva.waitForFunction(() => document.querySelector('.face-half.other').innerText.includes('[en] ¿A qué hora sale el último barco a Formentera?'), null, { timeout: 6000 });
  ok(true, 'La otra persona lo lee en su idioma');
  await shot(eva, '7-cara');
  await eva.click('.face-bar .icon-btn >> nth=1');
  await eva.evaluate(() => { window.__say = 'The last one leaves at half past eight.'; });
  await eva.click('.face-half.other .mic');
  await eva.waitForFunction(() => window.__spoken.length > 0, null, { timeout: 6000 });
  ok((await eva.evaluate(() => window.__spoken[0].bcp)) === 'es-ES', 'Y con la voz activada, la respuesta se oye en español');
  await eva.click('.face-bar .icon-btn >> nth=0');

  console.log('5) Historial en PDF e idiomas sin conexión');
  await eva.click('.home-head .icon-btn');
  await eva.click('.drawer .menu-list .row >> nth=0');
  await eva.click('.hist-item');
  await shot(eva, '8-historial');
  await eva.click('.footer .btn >> nth=1');
  const pdf = await eva.evaluate(() => window.__pdf);
  ok(pdf && pdf.html.includes('Formentera') && pdf.html.includes('half past eight'), `PDF preparado: ${pdf && pdf.title}`);
  fs.writeFileSync(path.join(shots, 'historial.html'), pdf.html);
  const pg = await browser.newPage();
  await pg.setContent(pdf.html);
  await pg.pdf({ path: path.join(shots, 'historial.pdf'), preferCSSPageSize: true });
  await pg.setViewportSize({ width: 600, height: 500 });
  await pg.screenshot({ path: path.join(shots, '9-pdf.png') });
  await eva.click('.topbar .icon-btn >> nth=0');
  await eva.click('.topbar .icon-btn >> nth=0');
  await eva.click('.home-head .icon-btn');
  await eva.click('.drawer .menu-list .row >> nth=1');
  await eva.waitForTimeout(300);
  await eva.evaluate(() => { document.querySelector('.body').scrollTop = 99999; });
  await shot(eva, '10-sin-conexion');
  await eva.click('.group:last-of-type .row:has-text("Gemini") .icon-btn');
  await eva.click('.row:has-text("Dictado") .icon-btn');
  ok(/Lista: traduce/.test(await eva.innerText('.body')) && /Listo en tu idioma/.test(await eva.innerText('.body')), 'Se pueden preparar Gemini Nano y el dictado sin internet');

  console.log('6) Web en ordenador');
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 }, locale: 'es-ES' });
  const w = await ctx.newPage();
  await w.goto(S.urls.web);
  await w.waitForSelector('.desk h1');
  await shot(w, '11-ordenador');
  ok(await w.isVisible('.desk .qr svg'), 'En ordenador explica qué es y muestra el QR');
} catch (e) {
  ok(false, e.message);
}
console.log(bad ? `\n${bad} FALLOS` : '\nTODO OK');
await browser.close();
process.exit(bad ? 1 : 0);
