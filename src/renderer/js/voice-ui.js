// Voice mode: a microphone button next to a text box (and F8 anywhere). Press once and talk as long as you want:
// each phrase is written in the box while you go on talking, pauses included. Stop with the microphone, F8, or by
// saying « stop dictée » (never written). Holding F8 down works too: the dictation stops when F8 is let go.
// The older way (stops by itself when you stop talking) stays in the microphone's right-click menu.
// Engine: Whisper on the PC (best quality, downloaded once), or Windows dictation if the person prefers.
import { h, icon, toast, modal } from './ui.js';
import { PhraseCutter, SAMPLE_RATE, wavFrom, stopCommand, joinText, promptFor } from './dictation.js';

const PHRASE_SILENCE_MS = 650; // a pause this long ends a phrase: it is written while the person goes on talking
const ONE_SHOT_SILENCE_MS = 1600; // the older way stops after this much silence, once speech was heard
const MAX_ONE_SHOT_SECONDS = 90;
const IDLE_STOP_MS = 5 * 60000; // a microphone left on with nobody talking stops after 5 minutes
const WARM_EVERY_MS = 20000; // keeps Whisper's model loaded during a long dictation

let active = null; // { entry, kind: 'whisper' | 'windows', stop() }
let lastTarget = null;
let engine = null; // 'whisper' | 'windows' (null = ask on first use)
let windowsNoticeShown = false;
// For the tests and the log: when each phrase stopped being spoken and when its text appeared.
const voiceLog = { phrases: [] };
window.__briqueVoice = voiceLog;

const HELP = {
  'mic-denied': 'Brique n’a pas accès au micro. Ouvre Paramètres Windows › Confidentialité › Microphone, et active « Autoriser les applications de bureau à accéder au micro ».',
  'no-microphone': 'Aucun micro trouvé. Branche un micro ou un casque, puis réessaie.',
  'no-recognizer': 'La reconnaissance vocale de Windows en français n’est pas installée. Utilise plutôt la dictée Whisper.',
};

export function initVoice() {
  window.brique.whisper.engine().then((e) => { engine = e; }).catch(() => {});
  // Windows dictation events (fallback engine).
  window.brique.voice.onEvent((event) => {
    if (!active || active.kind !== 'windows') return;
    if (event.type === 'text') insert(active.entry.input, event.text);
    else if (event.type === 'notice' && event.code === 'online-off' && !windowsNoticeShown) {
      windowsNoticeShown = true;
      toast('Dictée Windows hors ligne : peu précise. Passe à la dictée Whisper (bouton micro › clic droit) pour bien mieux.', 'info', 9000);
    } else if (event.type === 'error') {
      toast(HELP[event.code] || `La dictée ne marche pas : ${event.message}`, 'error', 10000);
    } else if (event.type === 'stopped') finish(active.entry);
  });
  // F8: press once to start and once to stop, or hold it down while talking.
  let pressedAt = 0;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'F8' || e.repeat) return;
    e.preventDefault();
    if (active) { active.stop(); return; }
    const pick = lastTarget && lastTarget.input.isConnected ? lastTarget : null;
    if (pick) { pressedAt = Date.now(); start(pick); }
  });
  document.addEventListener('keyup', (e) => {
    if (e.key !== 'F8') return;
    if (active && pressedAt && Date.now() - pressedAt > 600) active.stop();
    pressedAt = 0;
  });
}

// Windows dictation: its text goes where the person is.
function insert(input, text) {
  const clean = String(text).trim();
  if (!clean || !input.isConnected) return;
  const before = input.value;
  const glue = before && !/\s$/.test(before) ? ' ' : '';
  input.value = `${before}${glue}${clean}`;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

// Whisper phrases: added at the end of the box. A box closed meanwhile (another tab, another game) still gets
// them: its page keeps what it holds as a draft. The cursor follows, unless the person is busy in another field.
function append(input, piece) {
  input.value += piece;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  if (!input.isConnected) return;
  const focused = document.activeElement;
  if (focused === input || !focused || focused === document.body || focused.classList?.contains('mic-btn')) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
}

const STATE_TEXT = {
  listening: 'J’écoute…',
  writing: 'J’écoute… et j’écris',
  busy: 'J’écris la fin…',
  stopped: 'Dictée arrêtée',
};

// The floating badge at the bottom of the window: what the dictation is doing, the voice level, how to stop.
let pill = null;
let pillTimer = null;
function showPill(state, { level = 0, oneShot = false } = {}) {
  clearTimeout(pillTimer);
  if (!pill) {
    pill = h('div', { class: 'voice-pill', role: 'status' },
      h('span', { class: 'voice-pill-dot' }),
      h('span', { class: 'voice-pill-text' }),
      h('span', { class: 'voice-pill-meter' }, h('i')),
      h('span', { class: 'voice-pill-hint' }),
      h('button', { class: 'btn subtle small', type: 'button', onclick: () => active?.stop() }, 'Arrêter'));
    document.body.append(pill);
  }
  pill.dataset.state = state;
  pill.querySelector('.voice-pill-text').textContent = STATE_TEXT[state] || '';
  pill.querySelector('.voice-pill-hint').textContent = state === 'listening' || state === 'writing'
    ? (oneShot ? 'je m’arrête quand tu te tais' : 'F8 ou « stop dictée » pour finir') : '';
  pill.querySelector('button').style.display = state === 'listening' || state === 'writing' ? '' : 'none';
  pill.style.setProperty('--level', String(level));
  if (state === 'stopped') pillTimer = setTimeout(() => { pill?.remove(); pill = null; }, 1500);
}

function meter(entry, level) {
  const value = Math.min(1, level * 8).toFixed(2);
  entry.button.style.setProperty('--level', value);
  pill?.style.setProperty('--level', value);
}

// The button, the text box and the badge all say what is happening: listening (with the voice level), listening
// while writing the last phrase, writing the end, idle.
function setButton(entry, state, { oneShot = true } = {}) {
  const hearing = state === 'listening' || state === 'writing';
  entry.button.classList.toggle('on', hearing);
  entry.button.classList.toggle('writing', state === 'writing');
  entry.button.classList.toggle('busy', state === 'busy');
  entry.button.title = hearing ? (oneShot ? 'J’écoute… (clique ou F8 pour arrêter)' : 'J’écoute… Pour finir : clique, F8, ou dis « stop dictée »')
    : state === 'busy' ? 'Transcription…' : 'Parler (F8) : dis ta demande, elle s’écrit ici';
  if (!entry.placeholder) entry.placeholder = entry.input.placeholder;
  entry.input.placeholder = hearing
    ? (oneShot ? '🎙 J’écoute… parle, je m’arrête tout seul quand tu te tais.' : '🎙 J’écoute… parle autant que tu veux. Pour finir : F8, le micro, ou dis « stop dictée ».')
    : state === 'busy' ? '✍ J’écris ce que tu as dit…' : entry.placeholder;
  entry.input.classList.toggle('voice-listening', hearing);
  if (!hearing) entry.button.style.setProperty('--level', '0');
}

function finish(entry) {
  if (entry) setButton(entry, 'idle');
  if (!active || active.entry === entry) active = null;
  document.body.classList.remove('voice-on');
  if (pill) showPill('stopped');
  // A send waiting for the end of the text (settleDictation) goes now.
  const waiters = entry?.waiters || [];
  if (entry) entry.waiters = [];
  for (const done of waiters) done();
}

// Sending while the dictation still writes in this box: the phrase being said and the ones still being written land
// first, then the box goes whole. Before, Entrée took the box while its end was still being written: the AI got a cut
// request and the end landed afterwards in the emptied box. Stops the dictation (sending ends it, as in Wispr Flow).
// Resolves once nothing more will be written in the box; at once when no dictation writes in it.
export function settleDictation(input, timeoutMs = 60000) {
  if (!active || !input || active.entry.input !== input) return Promise.resolve();
  const entry = active.entry;
  // Windows dictation says « stopped » within a moment; Whisper may still be writing a long phrase.
  const wait = active.kind === 'windows' ? Math.min(timeoutMs, 3000) : timeoutMs;
  return new Promise((resolve) => {
    let timer = null;
    const done = () => { clearTimeout(timer); resolve(); };
    timer = setTimeout(done, wait);
    (entry.waiters ||= []).push(done);
    active.stop('send');
  });
}

// A double-click on the mic (or two F8 taps) during the start: one dictation, never two (the text would come twice,
// and with « Envoyer tout de suite » the AI would get the request twice).
let starting = false;
async function start(entry) {
  if (starting || active) return;
  starting = true;
  try {
    lastTarget = entry;
    engine = await window.brique.whisper.engine().catch(() => engine);
    if (!engine) engine = await chooseEngine();
    if (!engine) return;
    if (engine === 'whisper') {
      const status = await window.brique.whisper.status().catch(() => ({ installed: false }));
      if (!status.installed && !(await installWhisper(status))) return;
      await startWhisper(entry);
      return;
    }
    await startWindows(entry);
  } finally {
    starting = false;
  }
}

// First use: explain the two choices in plain words.
function chooseEngine() {
  return new Promise((resolve) => {
    let picked = null;
    window.brique.whisper.status().then((s) => {
      const m = modal({
        title: 'Parler à l’IA',
        body: [
          h('p', { style: { margin: 0 } }, 'Pour comprendre ta voix, Brique peut installer ', h('b', {}, 'Whisper'),
            ' : la meilleure reconnaissance vocale gratuite, qui tourne sur ton PC (rien n’est envoyé sur Internet).'),
          h('p', { class: 'muted', style: { margin: 0 } }, `Téléchargement une seule fois : environ ${s.downloadMb} Mo.`),
        ],
        footer: [
          h('button', { class: 'btn subtle', onclick: () => { picked = 'windows'; m.close(); } }, 'Utiliser la dictée de Windows'),
          h('div', { class: 'spacer' }),
          h('button', { class: 'btn primary', onclick: () => { picked = 'whisper'; m.close(); } }, icon('download'), 'Installer Whisper'),
        ],
        onClose: async () => {
          if (picked) await window.brique.whisper.engine(picked).catch(() => {});
          resolve(picked);
        },
      });
    }).catch(() => resolve('windows'));
  });
}

export function installWhisper(status) {
  return new Promise((resolve) => {
    const bar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill' }));
    const line = h('span', { class: 'muted' }, 'Préparation…');
    let ok = false;
    const off = window.brique.whisper.onProgress(({ step, done, total }) => {
      const pct = total ? Math.round((done / total) * 100) : 0;
      bar.firstChild.style.width = `${pct}%`;
      line.textContent = `Téléchargement du ${step} : ${pct} % (${Math.round(done / 1e6)} / ${Math.round(total / 1e6)} Mo)`;
    });
    const m = modal({
      title: 'Installation de la dictée Whisper',
      body: [h('p', { style: { margin: 0 } }, `${status.suggested}, environ ${status.downloadMb} Mo. Tu peux continuer à utiliser Brique pendant ce temps.`), bar, line],
      footer: [h('div', { class: 'spacer' }), h('button', { class: 'btn subtle', onclick: () => m.close() }, 'Fermer')],
      onClose: () => { off(); resolve(ok); },
    });
    window.brique.whisper.install().then(() => {
      ok = true;
      toast('Dictée Whisper prête. Appuie sur le micro ou F8 et parle.', 'ok');
      m.close();
    }).catch((err) => {
      line.textContent = `Échec : ${err.message}`;
      toast(`Installation de Whisper impossible : ${err.message}`, 'error', 9000);
    });
  });
}

// Whisper dictation. The sound is cut into phrases (dictation.js); each phrase is transcribed on the PC while the
// person keeps talking, one after the other, so the text always comes in the order it was said, each phrase once.
async function startWhisper(entry) {
  // Loads the model while the microphone opens and the person starts talking.
  window.brique.whisper.warm?.().catch(() => {});
  const oneShotPref = window.brique.whisper.oneShot ? window.brique.whisper.oneShot().catch(() => false) : Promise.resolve(false);
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) {
    // A tablet browser on http (Brique à distance) gets no microphone: its keyboard has its own dictation.
    if (window.brique.web) { toast('Sur la tablette, utilise le micro du clavier pour dicter ta demande.', 'error', 8000); return; }
    toast(/NotFound|NotReadable|Overconstrained/.test(err?.name) ? HELP['no-microphone'] : HELP['mic-denied'], 'error', 10000);
    return;
  }
  const oneShot = Boolean(await oneShotPref);
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  // Chromium may create the audio context paused (no "real" click, e.g. F8): wake it up.
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
  const source = ctx.createMediaStreamSource(stream);
  const node = ctx.createScriptProcessor(2048, 1, 1);
  const cutter = new PhraseCutter({ silenceMs: oneShot ? ONE_SHOT_SILENCE_MS : PHRASE_SILENCE_MS });
  const opts = { oneShot };
  let stopped = false;
  let voiceStop = false; // « stop dictée » was heard: what comes after it is not written
  let failed = false;
  let heardSpeech = false;
  let wrote = false;
  let pending = 0;
  let samples = 0;
  let lastVoice = performance.now();
  let lastWarm = performance.now();
  let queue = Promise.resolve();

  const show = () => {
    const state = stopped ? (pending ? 'busy' : 'idle') : (pending ? 'writing' : 'listening');
    setButton(entry, state, opts);
    if (state !== 'idle') showPill(state, opts); // finish() shows « Dictée arrêtée »
  };

  const transcribe = async (phrase) => {
    if (voiceStop || failed) return;
    let heard;
    try {
      heard = await window.brique.whisper.transcribe(wavFrom([phrase.audio], SAMPLE_RATE, 1.2), { prompt: promptFor(entry.input.value) });
    } catch (err) {
      failed = true;
      toast(`Transcription impossible : ${err.message}`, 'error', 8000);
      stop('error');
      return;
    }
    if (voiceStop) return;
    const { text, stop: asked } = stopCommand(heard);
    const piece = joinText(entry.input.value, text);
    if (piece) {
      append(entry.input, piece);
      wrote = true;
      voiceLog.phrases.push({ speechEnd: phrase.cutAt - phrase.quietMs, cutAt: phrase.cutAt, shown: performance.now(), chars: piece.length, forced: phrase.forced });
      if (voiceLog.phrases.length > 50) voiceLog.phrases.shift();
    }
    if (asked) { voiceStop = true; stop('voice'); }
  };

  const enqueue = (phrase) => {
    phrase.cutAt = performance.now();
    pending++;
    show();
    queue = queue.then(() => transcribe(phrase)).catch(() => {}).finally(() => { pending--; show(); });
  };

  const wake = () => { if (!stopped && ctx.state === 'suspended') ctx.resume().catch(() => {}); };

  // reason: 'user' (button, F8), 'voice' (« stop dictée »), 'pause' (older way), 'long', 'idle', 'gone' (the box
  // was closed), 'unplugged', 'error', 'send' (the box is being sent: settleDictation).
  const stop = (reason = 'user') => {
    if (stopped) return;
    stopped = true;
    node.onaudioprocess = null;
    try { node.disconnect(); source.disconnect(); } catch { /* already off */ }
    stream.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
    document.removeEventListener('visibilitychange', wake);
    // What was being said when the person stopped is the last phrase (not after « stop dictée » or an error).
    if (reason !== 'voice' && reason !== 'error') for (const phrase of cutter.flush()) enqueue(phrase);
    show();
    queue.then(async () => {
      // The person is sending the box: no advice toast, and no second send (« Envoyer tout de suite »).
      if (reason === 'send' || entry.waiters?.length) return;
      if (reason === 'gone') toast('Dictée arrêtée : la zone de texte a été fermée.', 'info', 5000);
      else if (reason === 'unplugged') toast('Dictée arrêtée : le micro a été débranché.', 'error', 8000);
      else if (reason === 'idle') toast('Dictée arrêtée : je n’entendais plus rien depuis 5 minutes.', 'info', 8000);
      else if (!failed && !heardSpeech && reason !== 'voice') toast('Je n’ai rien entendu. Parle plus près du micro.', 'info', 4000);
      else if (!failed && !wrote && reason !== 'voice') toast('Je n’ai pas compris. Réessaie en parlant un peu plus fort.', 'info', 4000);
      // « Envoyer tout de suite »: everything that was said goes to the AI once, at the very end.
      if (wrote && !failed && entry.onSend && entry.input.isConnected && (await window.brique.whisper.autoSend().catch(() => false))) entry.onSend();
    }).catch(() => {}).finally(() => finish(entry));
  };

  node.onaudioprocess = (e) => {
    if (stopped) return;
    // Another tab or another game took the box away: stop listening (the phrases already heard still land in it).
    if (!entry.input.isConnected) { stop('gone'); return; }
    const data = new Float32Array(e.inputBuffer.getChannelData(0));
    samples += data.length;
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    meter(entry, Math.sqrt(sum / data.length));
    const phrases = cutter.push(data);
    const now = performance.now();
    if (cutter.speaking || phrases.length) { heardSpeech = true; lastVoice = now; }
    for (const phrase of phrases) {
      enqueue(phrase);
      // The older way: the first real pause ends the dictation.
      if (oneShot && !phrase.forced) { stop('pause'); return; }
    }
    if (oneShot && samples > SAMPLE_RATE * MAX_ONE_SHOT_SECONDS) { stop('long'); return; }
    if (!oneShot && now - lastVoice > IDLE_STOP_MS) { stop('idle'); return; }
    if (!oneShot && now - lastWarm > WARM_EVERY_MS) { lastWarm = now; window.brique.whisper.warm?.().catch(() => {}); }
  };
  // The window hidden or the PC waking up may pause the sound: start it again.
  document.addEventListener('visibilitychange', wake);
  ctx.onstatechange = wake;
  stream.getAudioTracks().forEach((t) => t.addEventListener('ended', () => stop('unplugged')));
  source.connect(node);
  node.connect(ctx.destination);
  active = { entry, kind: 'whisper', stop: (reason = 'user') => stop(reason) };
  document.body.classList.add('voice-on');
  show();
}

async function startWindows(entry) {
  active = { entry, kind: 'windows', stop: () => window.brique.voice.stop().catch(() => {}) };
  setButton(entry, 'listening');
  try { await window.brique.voice.start(); } catch (err) { toast(err.message, 'error'); finish(entry); }
}

// Right-click on a microphone: engine, the older way, « Envoyer tout de suite ».
async function engineMenu(e) {
  e.preventDefault();
  const auto = h('input', { type: 'checkbox', checked: await window.brique.whisper.autoSend().catch(() => false) });
  auto.addEventListener('change', () => window.brique.whisper.autoSend(auto.checked).catch(() => {}));
  const once = h('input', { type: 'checkbox', checked: await window.brique.whisper.oneShot?.().catch(() => false) });
  once.addEventListener('change', () => window.brique.whisper.oneShot?.(once.checked).catch(() => {}));
  const m = modal({
    title: 'Dictée vocale',
    body: [
      h('p', { style: { margin: 0 } }, `Moteur actuel : ${engine === 'windows' ? 'dictée de Windows' : 'Whisper (sur ton PC)'}.`),
      h('p', { class: 'muted', style: { margin: 0 } }, 'Avec Whisper : appuie une fois sur le micro (ou F8) et parle autant que tu veux, même avec des pauses. '
        + 'Le texte s’écrit au fur et à mesure. Pour finir : le micro, F8, ou dis « stop dictée ».'),
      h('label', { class: 'row', style: { gap: '8px', cursor: 'pointer' } }, auto,
        'Envoyer tout de suite à l’IA quand la dictée s’arrête (sans appuyer sur Entrée)'),
      h('label', { class: 'row', style: { gap: '8px', cursor: 'pointer' } }, once,
        'Une seule phrase : m’arrêter tout seul dès que je me tais'),
    ],
    footer: [
      h('button', { class: 'btn subtle', onclick: async () => { engine = await window.brique.whisper.engine('windows'); m.close(); } }, 'Dictée de Windows'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn primary', onclick: async () => { engine = await window.brique.whisper.engine('whisper'); m.close(); } }, 'Whisper (meilleur)'),
    ],
  });
}

// Microphone button bound to a text box. onSend: how to send the box (for "Envoyer tout de suite").
export function micButton(input, { onSend = null } = {}) {
  const button = h('button', { class: 'mic-btn', type: 'button', title: 'Parler (F8) : dis ta demande, elle s’écrit ici (clic droit : réglages)' }, icon('mic'));
  const entry = { input, button, onSend };
  if (!lastTarget || !lastTarget.input.isConnected) lastTarget = entry;
  input.addEventListener('focus', () => { lastTarget = entry; });
  button.addEventListener('contextmenu', engineMenu);
  button.addEventListener('click', () => {
    if (active && active.entry === entry) active.stop();
    else if (!active) start(entry);
  });
  return button;
}
