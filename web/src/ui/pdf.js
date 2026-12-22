// Guarda una conversación en PDF: se prepara una hoja y se abre "Imprimir / Guardar como PDF" del sistema.
// Así salen bien todos los alfabetos (árabe, chino…) sin añadir nada pesado a la app.
import { native } from '../core/native.js';
import { t, uiLangId, formatDateTime, formatTime } from '../core/i18n.js';
import { lang as langInfo, trCode, isRtl } from '../core/langs.js';
import { SPEAKER_COLORS } from '../core/colors.js';
import { langLabel } from './common.js';

const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function historyHtml(h, title) {
  const ids = [...new Set((h.messages || []).filter((m) => !m.own).map((m) => m.uid))];
  const color = (m) => (m.own ? '#1d4fd7' : SPEAKER_COLORS[ids.indexOf(m.uid) % SPEAKER_COLORS.length]);
  const people = Object.values(h.participants || {}).map((p) => `${esc(p.name)} (${esc(langLabel(p.lang))})`).join(', ');
  const rows = (h.messages || []).map((m) => {
    const who = m.own ? t('Yo') : m.name;
    const body = m.own ? m.text : (m.mine || m.text);
    const orig = !m.own && m.mine && trCode(m.lang) !== trCode(h.myLang) ? `<div class="o" dir="auto">${esc(m.text)}</div>` : '';
    return `<div class="m"><div class="w" style="color:${color(m)}">${esc(who)} <span>${esc(formatTime(m.ts))}</span></div><div dir="auto">${esc(body)}</div>${orig}</div>`;
  }).join('');
  const ui = uiLangId();
  return `<!doctype html><html lang="${langInfo(ui).bcp}" dir="${isRtl(ui) ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{margin:18mm 16mm}body{font:12pt/1.45 system-ui,Roboto,"Segoe UI","Noto Sans",sans-serif;color:#101b30;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1{font-size:19pt;line-height:1.2;margin:0 0 4pt}.i{color:#4a5872;font-size:10.5pt;margin:0 0 3pt}hr{border:0;border-top:1px solid #d3dbe8;margin:12pt 0}
.m{margin:0 0 11pt;break-inside:avoid;overflow-wrap:anywhere}.w{font-weight:600;font-size:10.5pt}.w span{font-weight:400;color:#6a7790}.o{color:#4a5872;font-size:10.5pt;margin-top:1pt}
</style></head><body><h1>${esc(title)}</h1><p class="i">${esc(formatDateTime(h.startedAt))}</p>${people ? `<p class="i">${people}</p>` : ''}<hr>${rows}</body></html>`;
}

export function savePdf(h, title) {
  const page = historyHtml(h, title);
  if (native && native.printHtml) { native.printHtml(page, title); return; }
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  f.onload = () => {
    const w = f.contentWindow;
    w.onafterprint = () => setTimeout(() => f.remove(), 500);
    w.focus();
    w.print();
  };
  f.srcdoc = page;
  document.body.appendChild(f);
}
