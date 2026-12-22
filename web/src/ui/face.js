// Cara a cara: un solo móvil entre dos personas. Cada una ve su mitad de la pantalla del derecho.
import { useEffect, useRef, useState } from 'preact/hooks';
import { html } from './h.js';
import { Icon } from './icons.js';
import { store, goHome, openSheet, setSettings, toast, choiceDialog } from '../core/store.js';
import { t } from '../core/i18n.js';
import { langLabel, useBackGuard, LocalTrBanner } from './common.js';
import { useKeepAwake, micErrorText } from './session-ui.js';
import { Dictation, speechSupported } from '../core/speech.js';
import { translate, translateFast } from '../core/translate.js';
import { warmLocal } from '../core/localtr.js';
import { lang as langInfo, trCode, isRtl } from '../core/langs.js';
import { upsertHistory, flushHistory } from '../core/history.js';
import { randomId } from '../core/store.js';
import { speak, stopSpeaking } from '../core/tts.js';
import { vibrate, isApp, openAppSettings } from '../core/native.js';

const other = (side) => (side === 'me' ? 'you' : 'me');

export function FaceScreen({ params }) {
  const [langs, setLangs] = useState({ me: store.profile.lang, you: params.lang });
  // Lo último que se ha dicho: quién, texto original y traducción
  const [turn, setTurn] = useState({ side: null, text: '', tr: '', done: true });
  const [active, setActive] = useState(null);
  const [level, setLevel] = useState(0);
  const [voice, setVoice] = useState((store.settings.output || 'text') !== 'text');
  const langsRef = useRef(langs);
  langsRef.current = langs;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const dict = useRef(null);
  const live = useRef({ busy: false, want: '', id: 0 });
  const rec = useRef(null);
  // Las instrucciones de la otra mitad, en el idioma de esa persona
  const [hint, setHint] = useState('');
  useEffect(() => {
    let on = true;
    const en = 'Tap your mic and speak. I will read it in my language.';
    setHint('');
    if (trCode(langs.you) === 'en') setHint(en);
    else translateFast(en, 'en', trCode(langs.you)).then((x) => { if (on) setHint(x); }).catch(() => {});
    return () => { on = false; };
  }, [langs.you]);
  useKeepAwake();

  useEffect(() => {
    warmLocal(trCode(langs.me), trCode(langs.you));
    warmLocal(trCode(langs.you), trCode(langs.me));
  }, [langs.me, langs.you]);
  useEffect(() => () => { if (dict.current) dict.current.cancel(); stopSpeaking(); flushHistory(); }, []);

  const leave = () => { if (dict.current) dict.current.cancel(); stopSpeaking(); flushHistory(); goHome(); return true; };
  useBackGuard(leave);

  const save = (side, text, tr) => {
    const L = langsRef.current;
    const now = Date.now();
    if (!rec.current) {
      rec.current = { id: `face-${now}`, mode: 'conv', role: 'host', title: t('Cara a cara'), myUid: 'me', myLang: L.me, startedAt: now, endedAt: null, participants: {}, messages: [] };
    }
    const r = rec.current;
    r.participants = { me: { name: store.profile.name, lang: L.me }, ...r.participants, [`you-${L.you}`]: { name: t('Otra persona'), lang: L.you } };
    r.messages.push(side === 'me'
      ? { id: randomId(5), uid: 'me', name: store.profile.name, lang: L.me, text, mine: text, ts: now, own: true }
      : { id: randomId(5), uid: `you-${L.you}`, name: t('Otra persona'), lang: L.you, text, mine: tr, ts: now, own: false });
    r.endedAt = now;
    upsertHistory({ ...r, messages: r.messages.slice() });
  };

  // Mientras habla, la otra mitad va viendo la traducción (siempre de lo más reciente)
  const pump = (side) => {
    const S = live.current;
    if (S.busy || !S.want) return;
    const text = S.want;
    const id = S.id;
    S.want = '';
    S.busy = true;
    const L = langsRef.current;
    translateFast(text, trCode(L[side]), trCode(L[other(side)]), { live: true })
      .then((tr) => { if (id === live.current.id) setTurn((x) => (x.done ? x : { ...x, tr })); })
      .catch(() => {})
      .finally(() => { setTimeout(() => { S.busy = false; pump(side); }, 350); });
  };

  const finish = async (side, text) => {
    const L = langsRef.current;
    live.current.id++;
    live.current.want = '';
    const id = live.current.id;
    let tr;
    try { tr = await translate(text, trCode(L[side]), trCode(L[other(side)])); } catch { toast(t('No se ha podido traducir. Comprueba tu conexión.'), 'error', 3500); tr = ''; }
    if (id !== live.current.id) return;
    setTurn({ side, text, tr: tr || text, done: true });
    save(side, text, tr || text);
    if (tr && voiceRef.current) speak(tr, langInfo(L[other(side)]).bcp, { rate: store.settings.rate || 1 });
  };

  const tapMic = async (side) => {
    if (dict.current && dict.current.active) {
      if (active === side) dict.current.stop();
      return;
    }
    if (!speechSupported()) { toast(micErrorText('unavailable'), 'error'); return; }
    stopSpeaking();
    vibrate(12);
    live.current.id++;
    const d = new Dictation(langInfo(langs[side]).bcp, {
      onState: (s) => { if (s === 'idle') { setActive(null); setLevel(0); } },
      onText: (c, p) => {
        const text = `${c} ${p}`.trim();
        if (!text) return;
        setTurn((x) => ({ side, text, tr: x.side === side && !x.done ? x.tr : '', done: false }));
        live.current.want = text;
        pump(side);
      },
      onLevel: setLevel,
      onDone: (text) => { if (text) finish(side, text); else toast(t('No te he entendido. Prueba otra vez.')); },
      onError: (code) => {
        setActive(null);
        if (code === 'permission' && isApp) {
          choiceDialog({
            title: t('Permiso de micrófono'),
            text: t('Para dictar, Parla necesita usar el micrófono. Puedes activarlo en los ajustes de la app.'),
            actions: [{ label: t('Ahora no'), value: false }, { label: t('Abrir ajustes'), value: true, primary: true }],
          }).then((v) => { if (v) openAppSettings(); });
        } else toast(micErrorText(code), 'error', 3500);
      },
    });
    dict.current = d;
    setActive(side);
    await d.start('tap');
  };

  const pickLang = () => openSheet('lang', {
    value: langs.you, title: t('Idioma de la otra persona'),
    onPick: (id) => { setSettings({ faceLang: id }); setLangs((l) => ({ ...l, you: id })); setTurn({ side: null, text: '', tr: '', done: true }); },
  });

  const half = (side) => {
    const l = langs[side];
    const mine = turn.side === side;
    const shown = turn.side ? (mine ? turn.text : turn.tr) : '';
    const on = active === side;
    const blocked = active && !on;
    // A la otra persona se le habla en su idioma: el icono basta, sin instrucciones que no entendería
    return html`<section class=${`face-half ${side === 'you' ? 'other' : ''} ${on ? 'on' : ''}`} style=${`--fc:var(--m-${side === 'you' ? 'talk' : 'conv'})`} lang=${langInfo(l).bcp}>
      <div class="face-text" dir="auto"><div style=${isRtl(l) ? 'text-align:right' : ''}>
        ${shown || (turn.side || active ? html`<span class="dots big"><i></i><i></i><i></i></span>` : side === 'me' ? html`<span class="hint">${t('Toca tu micro y habla. La otra persona lo leerá en su idioma, en su lado de la pantalla.')}</span>` : html`<span class="hint">${hint}</span>`)}
        ${shown && !mine ? html`<div class="orig" dir="auto">${turn.text}</div>` : null}
      </div></div>
      <div class="face-act">
        ${side === 'you'
          ? html`<button class="lg" onClick=${pickLang}>${langInfo(l).name}<${Icon} name="down" size=${17} /></button>`
          : html`<span class="lg">${langInfo(l).name}</span>`}
        <button class=${`mic ${on ? 'listening' : ''}`} style=${`--lvl:${on ? level : 0}`} disabled=${blocked} onClick=${() => tapMic(side)} aria-label=${`${on ? t('Parar') : t('Hablar')} (${langLabel(l)})`}>
          <${Icon} name=${on ? 'stop' : 'mic'} size=${30} />
        </button>
      </div>
    </section>`;
  };

  return html`<div class="screen face">
    <div style="height:var(--safe-top);flex:none"></div>
    ${half('you')}
    <div class="face-bar">
      <button class="icon-btn" onClick=${leave} aria-label=${t('Salir')}><${Icon} name="x" /></button>
      <span style="flex:1"></span>
      <button class="icon-btn" aria-pressed=${voice} onClick=${() => { if (voice) stopSpeaking(); setVoice(!voice); }} aria-label=${t('Leer en voz alta')}><${Icon} name=${voice ? 'volume' : 'volumeOff'} /></button>
    </div>
    <${LocalTrBanner} langs=${[langs.me, langs.you]} />
    ${half('me')}
    <div style="height:var(--safe-bottom);flex:none;background:var(--surface)"></div>
  </div>`;
}
