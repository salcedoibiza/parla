// Frases rápidas: se envían con un toque, sin dictar ni escribir.
import { useState } from 'preact/hooks';
import { html } from './h.js';
import { Icon } from './icons.js';
import { closeSheet, setSettings } from '../core/store.js';
import { t } from '../core/i18n.js';
import { Sheet, useStore } from './common.js';

export function defaultPhrases() {
  return [
    t('¿Puedes repetirlo?'), t('Más despacio, por favor.'), t('No lo he entendido.'), t('Un momento, por favor.'),
    t('Sí, de acuerdo.'), t('No, gracias.'), t('Muchas gracias.'), t('¿Cuánto cuesta?'), t('¿Dónde está el baño?'),
    t('Necesito ayuda.'),
  ];
}

export function PhrasesSheet({ onPick }) {
  const s = useStore();
  const own = s.settings.phrases || [];
  const [text, setText] = useState('');
  const pick = (p) => { closeSheet(); onPick(p); };
  const add = () => {
    const v = text.trim();
    if (!v) return;
    setSettings({ phrases: [v, ...own.filter((x) => x !== v)].slice(0, 30) });
    setText('');
  };
  return html`<${Sheet} title=${t('Frases rápidas')}>
    <div class="phrases">
      ${own.map((p) => html`<div class="phrase" key=${`o-${p}`}>
        <button dir="auto" onClick=${() => pick(p)}>${p}</button>
        <button class="icon-btn" aria-label=${t('Borrar')} onClick=${() => setSettings({ phrases: own.filter((x) => x !== p) })}><${Icon} name="x" size=${18} /></button>
      </div>`)}
      ${defaultPhrases().map((p) => html`<div class="phrase" key=${p}><button onClick=${() => pick(p)}>${p}</button></div>`)}
    </div>
    <div style="display:flex;gap:10px;margin-top:16px">
      <input class="input" value=${text} maxlength="160" placeholder=${t('Añade una frase tuya')} aria-label=${t('Añade una frase tuya')}
        onInput=${(e) => setText(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') add(); }} />
      <button class="btn" disabled=${!text.trim()} onClick=${add}>${t('Añadir')}</button>
    </div>
  </${Sheet}>`;
}
