// Dibujos de cada modo (a la derecha de los botones del menú) y la frase de muestra en varios idiomas.
import { html } from './h.js';

const W = 'rgba(255,255,255,.92)';
const F = 'rgba(255,255,255,.26)';
const ART = {
  // Dos bocadillos: dos personas
  conv: `<path fill="${F}" d="M66 14h40a16 16 0 0 1 16 16v44l-17-13H66a16 16 0 0 1-16-16V30a16 16 0 0 1 16-16z"/>
    <path fill="${W}" d="M40 40h34a15 15 0 0 1 15 15v9a15 15 0 0 1-15 15H43L26 92V54a14 14 0 0 1 14-14z"/>`,
  // Una voz que llega lejos
  talk: `<circle cx="42" cy="50" r="13" fill="${W}"/><g fill="none" stroke-linecap="round" stroke-width="9">
    <path stroke="${W}" d="M64 30a28 28 0 0 1 0 40" opacity=".75"/><path stroke="${F}" d="M81 15a50 50 0 0 1 0 70"/><path stroke="${F}" d="M99 1a71 71 0 0 1 0 98" opacity=".7"/></g>`,
  // El sonido de alrededor
  listen: `<g fill="${W}"><rect x="26" y="38" width="10" height="24" rx="5"/><rect x="43" y="24" width="10" height="52" rx="5"/><rect x="60" y="33" width="10" height="34" rx="5"/></g>
    <g fill="${F}"><rect x="77" y="12" width="10" height="76" rx="5"/><rect x="94" y="30" width="10" height="40" rx="5"/><rect x="111" y="20" width="10" height="60" rx="5"/></g>`,
  // El visor de la cámara sobre un texto
  read: `<g fill="none" stroke="${W}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"><path d="M34 34V24a8 8 0 0 1 8-8h10M96 16h10a8 8 0 0 1 8 8v10M114 66v10a8 8 0 0 1-8 8H96M52 84H42a8 8 0 0 1-8-8V66"/></g>
    <g fill="${F}"><rect x="52" y="34" width="44" height="8" rx="4"/><rect x="52" y="47" width="44" height="8" rx="4"/><rect x="52" y="60" width="27" height="8" rx="4"/></g>`,
  // El código QR
  join: `<g fill="none" stroke="${W}" stroke-width="8"><rect x="36" y="16" width="26" height="26" rx="7"/><rect x="36" y="58" width="26" height="26" rx="7"/><rect x="78" y="16" width="26" height="26" rx="7"/></g>
    <g fill="${F}"><rect x="74" y="54" width="14" height="14" rx="4"/><rect x="94" y="54" width="14" height="14" rx="4"/><rect x="84" y="74" width="14" height="14" rx="4"/><rect x="104" y="74" width="10" height="14" rx="4"/></g>`,
};

export function ModeArt({ mode }) {
  return html`<svg class="art" viewBox="0 0 130 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ART[mode] || '' }}></svg>`;
}

/** La misma frase dicha por tres personas, cada una en su idioma: lo que hace Parla. */
export function SameWords() {
  return html`<div class="say" aria-hidden="true">
    <span lang="es" style="--c:var(--m-conv)">¿Cenamos juntos?</span>
    <span lang="it" style="--c:var(--m-talk)">Ceniamo insieme?</span>
    <span lang="de" style="--c:var(--m-join)">Essen wir zusammen?</span>
  </div>`;
}
