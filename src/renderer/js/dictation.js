// Continuous dictation, the parts without any page or microphone (unit-tested in test/dictation.test.js):
// cutting the microphone sound into phrases, the WAV sent to Whisper, the spoken stop command, and how each new
// phrase joins the text already in the box.

export const SAMPLE_RATE = 16000;

const FRAME_MS = 30;

// Cuts the microphone sound into phrases while the person keeps talking. A phrase ends after a short silence
// (silenceMs), or, for someone who never pauses, at the quietest moment once it gets long (maxPhraseMs). Only the
// phrase being heard is kept in memory: a finished phrase is handed over and forgotten.
export class PhraseCutter {
  constructor({
    sampleRate = SAMPLE_RATE, threshold = 0.02, silenceMs = 600, maxPhraseMs = 9000, searchMs = 2500,
    minSpeechMs = 200, preRollMs = 300, tailMs = 300,
  } = {}) {
    const frames = (ms) => Math.max(1, Math.round(ms / FRAME_MS));
    this.frameSize = Math.round((sampleRate * FRAME_MS) / 1000);
    this.threshold = threshold;
    this.silenceFrames = frames(silenceMs);
    this.maxFrames = frames(maxPhraseMs);
    this.searchFrames = Math.min(frames(searchMs), this.maxFrames - 1);
    this.minVoiced = frames(minSpeechMs);
    this.preFrames = frames(preRollMs);
    this.tailFrames = frames(tailMs);
    this.rest = new Float32Array(0); // the start of a frame not complete yet
    this.pre = []; // the last quiet frames before speech (the start of a word is often quiet)
    this.cur = null; // the phrase being heard: { frames: [{ data, rms }], voiced, quiet }
    this.level = 0; // last frame's loudness (0..1)
    this.voiced = false; // the last frame was speech
  }

  // Someone is talking (or paused for less than silenceMs).
  get speaking() { return Boolean(this.cur); }

  // Float32 samples in; finished phrases out: [{ audio: Float32Array, forced, quietMs, speechMs }].
  push(samples) {
    const out = [];
    let data = samples;
    if (this.rest.length) {
      data = new Float32Array(this.rest.length + samples.length);
      data.set(this.rest);
      data.set(samples, this.rest.length);
    }
    let i = 0;
    for (; i + this.frameSize <= data.length; i += this.frameSize) {
      const phrase = this.frame(data.slice(i, i + this.frameSize));
      if (phrase) out.push(phrase);
    }
    this.rest = data.slice(i);
    return out;
  }

  // The person stopped: what was being said becomes the last phrase.
  flush() {
    const cur = this.cur;
    this.cur = null;
    this.pre = [];
    this.rest = new Float32Array(0);
    if (!cur) return [];
    const keep = cur.frames.length - cur.quiet + Math.min(this.tailFrames, cur.quiet);
    const phrase = this.phrase(cur.frames.slice(0, keep), false, cur.quiet);
    return phrase ? [phrase] : [];
  }

  frame(data) {
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    const voiced = rms > this.threshold;
    this.level = rms;
    this.voiced = voiced;
    if (!this.cur) {
      if (!voiced) {
        this.pre.push({ data, rms });
        if (this.pre.length > this.preFrames) this.pre.shift();
        return null;
      }
      this.cur = { frames: this.pre, voiced: 0, quiet: 0 };
      this.pre = [];
    }
    const cur = this.cur;
    cur.frames.push({ data, rms });
    if (voiced) { cur.voiced++; cur.quiet = 0; } else cur.quiet++;
    // A pause: the phrase ends with a little of the silence, the rest of it starts the next one.
    if (cur.quiet >= this.silenceFrames) {
      const keep = cur.frames.length - cur.quiet + Math.min(this.tailFrames, cur.quiet);
      this.pre = cur.frames.slice(keep).slice(-this.preFrames);
      this.cur = null;
      return this.phrase(cur.frames.slice(0, keep), false, cur.quiet);
    }
    // No pause for too long: cut at the quietest frame of the last seconds (between two words, most likely).
    if (cur.frames.length >= this.maxFrames) {
      let best = cur.frames.length - 1;
      for (let i = cur.frames.length - this.searchFrames; i < cur.frames.length; i++) {
        if (cur.frames[i].rms < cur.frames[best].rms) best = i;
      }
      const head = cur.frames.slice(0, best + 1);
      const tail = cur.frames.slice(best + 1);
      let quiet = 0;
      for (let i = tail.length - 1; i >= 0 && tail[i].rms <= this.threshold; i--) quiet++;
      this.cur = { frames: tail, voiced: tail.filter((f) => f.rms > this.threshold).length, quiet };
      if (!tail.length) this.cur = null;
      return this.phrase(head, true, 0);
    }
    return null;
  }

  phrase(frames, forced, quietFrames) {
    const voiced = frames.filter((f) => f.rms > this.threshold).length;
    if (voiced < this.minVoiced) return null; // a click or a breath, not words
    const audio = new Float32Array(frames.length * this.frameSize);
    frames.forEach((f, i) => audio.set(f.data, i * this.frameSize));
    return { audio, forced, quietMs: quietFrames * FRAME_MS, speechMs: voiced * FRAME_MS };
  }
}

// 16-bit PCM mono WAV from Float32 chunks. whisper.cpp ignores anything under one second: short phrases
// (« oui ») get silence added up to minSeconds.
export function wavFrom(chunks, sampleRate = SAMPLE_RATE, minSeconds = 0) {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const samples = Math.max(total, Math.ceil(minSeconds * sampleRate));
  const buffer = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(buffer);
  const text = (offset, s) => { for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); text(8, 'WAVE');
  text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples * 2, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const s = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return buffer;
}

// The spoken way to stop: « stop dictée », « stop la dictée », « arrête la dictée », « fin de la dictée »,
// « termine la dictée ». Only at the end of a phrase; the « arrête / fin / termine » forms also need to start the
// phrase or follow a punctuation mark, so « ajoute un bouton qui arrête la dictée » stays a request.
const DICTEE = String.raw`dict[ée]e?s?`;
const END = String.raw`(?:[\s,]+(?:merci|s'il te pla[iî]t|s’il te pla[iî]t|stp))?[\s.!?…,;:"'«»)\-]*$`;
const LOOSE_STOP = new RegExp(String.raw`(^|[^\p{L}])stop(?:pe|per|pez)?[\s,.!\-]*(?:(?:la|ta|ma)\s+)?${DICTEE}${END}`, 'iu');
const STRICT_STOP = new RegExp(String.raw`(^|[.!?…,;:]\s*)(?:arr[êe]t(?:e|es|ez|er)[\s,]+(?:la|ta|ma)\s+|fin\s+(?:de\s+)?(?:la\s+)?|termine[rz]?\s+(?:la\s+)?)${DICTEE}${END}`, 'iu');

// { text: the phrase without the command, stop: the person asked to stop }.
export function stopCommand(phrase) {
  const text = String(phrase || '').trim();
  const m = LOOSE_STOP.exec(text) || STRICT_STOP.exec(text);
  if (!m) return { text, stop: false };
  let before = text.slice(0, m.index + m[1].length).replace(/[\s,;:\-]+$/, '').trim();
  if (before && !/[.!?…]["»)]*$/.test(before)) before += '.';
  return { text: before, stop: true };
}

// Words that start a sentence's middle far more often than a new sentence: when Whisper capitalises one after a
// pause in the middle of a sentence, it goes back to lower case.
const MIDDLE_WORDS = new Set(('et ou mais donc puis ensuite alors car parce que qu qui quoi dont où avec pour par sans sous sur '
  + 'dans en entre vers chez à au aux de du des le la les l un une mon ma mes ton ta tes son sa ses notre nos votre vos '
  + 'leur leurs ce cet cette ces ça cela il elle ils elles on y ne pas plus très aussi comme quand si lorsque tout '
  + 'tous toute toutes après avant pendant jusqu jusque').split(' '));

const upperFirst = (s) => s.replace(/^(["«(\s]*)(\p{Ll})/u, (_m, p, c) => p + c.toUpperCase());
const lowerFirst = (s) => s.replace(/^(\p{Lu})(?=\p{Ll})/u, (c) => c.toLowerCase());

// What to add at the end of the box for a new phrase (with its leading space), '' for nothing.
export function joinText(before, phrase) {
  let p = String(phrase || '').replace(/\s+/g, ' ').trim();
  if (!p) return '';
  const prev = String(before || '');
  const tail = prev.replace(/\s+$/, '');
  if (!tail || /[.!?…]["»)]*$/.test(tail)) p = upperFirst(p);
  else {
    const first = (p.match(/^\p{L}+/u) || [''])[0].toLowerCase();
    if (MIDDLE_WORDS.has(first)) p = lowerFirst(p);
  }
  const glue = !tail || /\s$/.test(prev) || /^[,.;:!?…)]/.test(p) ? '' : ' ';
  return glue + p;
}

// The context for Whisper: the end of what the box already says.
export function promptFor(text, max = 180) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const tail = flat.slice(-max);
  const space = tail.indexOf(' ');
  return (space >= 0 && space < 40 ? tail.slice(space + 1) : tail).trim();
}
