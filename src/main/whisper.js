// High-quality voice dictation with Whisper (whisper.cpp), running on the person's PC: free, private,
// far better French than Windows' offline recognizer. Downloaded once on first use (program + model),
// each file checked against its official SHA-256. Speed: Whisper always encodes a 30 s window; Brique
// shrinks it to the length of the sentence (audio_ctx), which makes a short sentence 2 to 3 times faster.
// Continuous dictation sends one short phrase at a time: whisper-server (in the downloaded bundle) keeps the
// model loaded while the person dictates, so a phrase costs the decoding only; whisper-cli is the fallback.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const log = require('./log');

// The server stays up while phrases keep coming, and goes away after a minute without any (it holds ~1 GB).
const SERVER_IDLE_MS = 60000;
// Loading the model from a cold disk can take a while; past this, the CLI does the work.
const SERVER_START_MS = 45000;
// After a server failure, phrases go through the CLI for a while before trying the server again.
const SERVER_RETRY_MS = 5 * 60000;
// Past text tokens Whisper may read: the vocabulary and the end of what was already dictated. 0 would make
// whisper.cpp ignore the prompt altogether (measured: "obby" became "hobby").
const MAX_CONTEXT = 128;

const BINARY = {
  url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-blas-bin-x64.zip',
  size: 21715607,
  sha256: 'b1158bd10edf92c9799149a6fc5d3e58da3f495241d6fb3423088130e88ffbf3',
};

const MODELS = {
  turbo: {
    file: 'ggml-large-v3-turbo-q5_0.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin',
    size: 574041195,
    sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
    label: 'Whisper large-v3-turbo',
  },
  small: {
    file: 'ggml-small-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
    size: 190085487,
    sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
    label: 'Whisper small',
  },
};

// Words Whisper should expect when someone talks about code.
const VOCABULARY = 'Brique, Claude Code, Codex, Antigravity, Gemini, OpenCode, GitHub, commit, branche, script, JavaScript, '
  + 'TypeScript, Python, API, serveur, front, back, bug, terminal, token.';

// Strong PCs get the best model, small ones the light model.
function defaultModel() {
  return os.cpus().length >= 8 && os.totalmem() >= 12 * 1024 ** 3 ? 'turbo' : 'small';
}

function download(url, dest, { size, sha256, onProgress }, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Brique' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 6) {
        res.resume();
        resolve(download(new URL(res.headers.location, url).toString(), dest, { size, sha256, onProgress }, redirects + 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`téléchargement refusé (${res.statusCode})`)); return; }
      const tmp = `${dest}.part`;
      const out = fs.createWriteStream(tmp);
      const hash = crypto.createHash('sha256');
      let done = 0;
      res.on('data', (chunk) => {
        hash.update(chunk);
        done += chunk.length;
        onProgress?.(done, size);
      });
      res.pipe(out);
      out.on('finish', () => {
        const digest = hash.digest('hex');
        if (digest !== sha256) {
          fs.rmSync(tmp, { force: true });
          reject(new Error('fichier abîmé pendant le téléchargement (empreinte différente), réessaie'));
          return;
        }
        fs.renameSync(tmp, dest);
        resolve(dest);
      });
      out.on('error', reject);
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(60000, () => req.destroy(new Error('connexion trop lente')));
  });
}

function findFile(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { const hit = findFile(full, name); if (hit) return hit; }
    else if (entry.name.toLowerCase() === name) return full;
  }
  return null;
}

// Encoder window for this much audio: 1500 = 30 s. Below 640, short sentences start repeating in a loop.
function audioContext(wav) {
  const seconds = Math.max(0, (wav.length - 44) / (16000 * 2));
  return Math.min(1500, Math.max(640, Math.ceil(((seconds + 2) / 30) * 1500)));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
    srv.on('error', reject);
  });
}

function threads() {
  return Math.max(2, Math.min(12, Math.round(os.cpus().length * 0.75)));
}

// The end of what was already dictated, as one clean line (it goes into a form field and a command line).
function previousText(prompt) {
  const flat = String(prompt || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (flat.length <= 180) return flat;
  const tail = flat.slice(-180);
  const space = tail.indexOf(' ');
  return (space >= 0 && space < 40 ? tail.slice(space + 1) : tail).trim();
}

function fullPrompt(previous) {
  return previous ? `${VOCABULARY} ${previous}` : VOCABULARY;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function health(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 1000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

// One phrase to whisper-server (multipart form, like its own web page does). Resolves with the raw text.
function postInference(port, wav, fields, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const boundary = `----brique${crypto.randomBytes(12).toString('hex')}`;
    const parts = Object.entries(fields).map(([name, value]) =>
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, 'utf8'));
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="phrase.wav"\r\nContent-Type: audio/wav\r\n\r\n`),
      wav, Buffer.from(`\r\n--${boundary}--\r\n`));
    const body = Buffer.concat(parts);
    const req = http.request({
      host: '127.0.0.1', port, path: '/inference', method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': body.length },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode !== 200) { reject(new Error(`whisper-server ${res.statusCode}`)); return; }
        try {
          const answer = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (answer.error) reject(new Error(String(answer.error)));
          else resolve(String(answer.text || ''));
        } catch { reject(new Error('whisper-server: réponse illisible')); }
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('whisper-server: trop lent')));
    req.end(body);
  });
}

class Whisper extends EventEmitter {
  constructor(root) {
    super();
    this.root = root;
    this.installing = null;
    this.server = null; // { child, port, ready: Promise<port>, exited }
    this.serverFailedAt = 0;
    this.idleTimer = null;
    this.queue = Promise.resolve(); // one transcription at a time: they would only fight for the CPU
    this.lastEngine = null; // 'server' | 'cli': what wrote the last phrase (log, tests)
  }

  binDir() { return path.join(this.root, 'bin'); }

  modelKey() {
    try { return JSON.parse(fs.readFileSync(path.join(this.root, 'choice.json'), 'utf8')).model; } catch { return null; }
  }

  executable(name) {
    try { return findFile(this.binDir(), name); } catch { return null; }
  }

  status() {
    const key = this.modelKey();
    const model = key && MODELS[key];
    const installed = Boolean(model && fs.existsSync(path.join(this.root, model.file))
      && (this.executable('whisper-server.exe') || this.executable('whisper-cli.exe')));
    return {
      installed,
      installing: Boolean(this.installing),
      model: installed ? model.label : null,
      suggested: MODELS[defaultModel()].label,
      downloadMb: Math.round((BINARY.size + MODELS[key && MODELS[key] ? key : defaultModel()].size) / 1e6),
    };
  }

  // Downloads what is missing. Progress events: { step, done, total }.
  install(key = defaultModel()) {
    if (this.installing) return this.installing;
    const model = MODELS[key];
    if (!model) return Promise.reject(new Error('Modèle inconnu.'));
    this.installing = (async () => {
      fs.mkdirSync(this.root, { recursive: true });
      if (!this.executable('whisper-server.exe') && !this.executable('whisper-cli.exe')) {
        const zip = path.join(this.root, 'whisper-bin.zip');
        await download(BINARY.url, zip, {
          size: BINARY.size,
          sha256: BINARY.sha256,
          onProgress: (done, total) => this.emit('progress', { step: 'programme', done, total }),
        });
        fs.rmSync(this.binDir(), { recursive: true, force: true });
        await new Promise((resolve, reject) => {
          execFile('powershell.exe', ['-NoProfile', '-Command',
            `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${this.binDir().replace(/'/g, "''")}' -Force`],
          { windowsHide: true }, (err) => (err ? reject(new Error('décompression impossible')) : resolve()));
        });
        fs.rmSync(zip, { force: true });
      }
      const modelPath = path.join(this.root, model.file);
      if (!fs.existsSync(modelPath)) {
        await download(model.url, modelPath, {
          size: model.size,
          sha256: model.sha256,
          onProgress: (done, total) => this.emit('progress', { step: 'modèle', done, total }),
        });
      }
      fs.writeFileSync(path.join(this.root, 'choice.json'), JSON.stringify({ model: key }));
      return this.status();
    })().finally(() => { this.installing = null; });
    return this.installing;
  }

  // wav: Buffer (16 kHz mono 16-bit PCM). opts.prompt: what was already dictated just before (context: names,
  // spelling, punctuation style). Returns the text heard.
  async transcribe(wav, { prompt = '' } = {}) {
    if (!this.status().installed) throw new Error('La dictée Whisper n’est pas installée.');
    const previous = previousText(prompt);
    const job = this.queue.then(() => this.runOnce(wav, fullPrompt(previous)));
    this.queue = job.catch(() => {});
    return cleanText(await job, previous);
  }

  // The person pressed the microphone: load the model now, while they start talking. Also called during a long
  // dictation so the server does not go away between two phrases.
  warm() {
    if (!this.status().installed) return false;
    this.ensureServer().catch(() => {});
    return true;
  }

  async runOnce(wav, prompt) {
    const port = await this.ensureServer().catch(() => null);
    if (port) {
      try {
        const text = await postInference(port, wav, {
          response_format: 'json', language: 'fr', temperature: '0.0', audio_ctx: String(audioContext(wav)), prompt,
        });
        this.lastEngine = 'server';
        this.touch();
        return text;
      } catch (err) {
        // A crash or a stuck server: this phrase and the next ones go through the CLI for a while.
        log.warn('whisper-serveur', { error: err });
        this.serverFailedAt = Date.now();
        this.stopServer();
      }
    }
    const text = await this.runCli(wav, prompt);
    this.lastEngine = 'cli';
    return text;
  }

  // Resolves with the port of a ready whisper-server, or null when there is none to use (CLI then).
  ensureServer() {
    const exe = this.executable('whisper-server.exe');
    const model = MODELS[this.modelKey()];
    if (!exe || !model || process.env.BRIQUE_WHISPER_NO_SERVER) return Promise.resolve(null);
    if (this.server) { this.touch(); return this.server.ready; }
    if (Date.now() - this.serverFailedAt < SERVER_RETRY_MS) return Promise.resolve(null);
    const server = { child: null, port: 0, exited: false, cancelled: false, ready: null };
    this.server = server;
    server.ready = (async () => {
      server.port = await freePort();
      // Brique quit (or the server was let go) while a port was being found: start nothing.
      if (server.cancelled) throw new Error('whisper-server annulé');
      const child = spawn(exe, ['-m', path.join(this.root, model.file), '-l', 'fr', '-nt', '-bs', '1', '-bo', '1',
        '-mc', String(MAX_CONTEXT), '-ac', '640', '-t', String(threads()), '--host', '127.0.0.1', '--port', String(server.port)],
      { cwd: path.dirname(exe), windowsHide: true, stdio: 'ignore' });
      server.child = child;
      child.on('exit', () => { server.exited = true; if (this.server === server) this.server = null; });
      child.on('error', () => { server.exited = true; if (this.server === server) this.server = null; });
      // Its "listening" line comes late (buffered output): ask its health page instead.
      const deadline = Date.now() + SERVER_START_MS;
      while (Date.now() < deadline) {
        if (server.exited || server.cancelled) throw new Error('whisper-server s’est arrêté');
        if (await health(server.port)) return server.port;
        await sleep(100);
      }
      throw new Error('whisper-server trop lent à démarrer');
    })();
    server.ready.catch((err) => {
      if (!server.cancelled) { this.serverFailedAt = Date.now(); log.warn('whisper-serveur-demarrage', { error: err }); }
      if (this.server === server) this.stopServer();
      else if (server.child && !server.exited) server.child.kill();
    });
    this.touch();
    return server.ready;
  }

  touch() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.stopServer(), SERVER_IDLE_MS);
    this.idleTimer.unref?.();
  }

  // After a minute without a phrase, and when Brique quits.
  stopServer() {
    clearTimeout(this.idleTimer);
    this.idleTimer = null;
    const server = this.server;
    this.server = null;
    if (server) server.cancelled = true;
    if (server?.child && !server.exited) { try { server.child.kill(); } catch { /* already gone */ } }
  }

  runCli(wav, prompt = VOCABULARY) {
    const exe = this.executable('whisper-cli.exe');
    const model = MODELS[this.modelKey()];
    if (!exe || !model) return Promise.reject(new Error('Programme Whisper introuvable.'));
    const file = path.join(os.tmpdir(), `brique-voice-${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.wav`);
    fs.writeFileSync(file, wav);
    return new Promise((resolve, reject) => {
      execFile(exe, ['-m', path.join(this.root, model.file), '-f', file, '-l', 'fr', '-nt', '-np',
        '-bs', '1', '-bo', '1', '-mc', String(MAX_CONTEXT), '-ac', String(audioContext(wav)), '--prompt', prompt,
        '-t', String(threads())],
      { cwd: path.dirname(exe), windowsHide: true, timeout: 120000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
        fs.rmSync(file, { force: true });
        if (err) reject(new Error('Whisper n’a pas pu transcrire.'));
        else resolve(stdout);
      });
    });
  }
}

const comparable = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Whisper sometimes writes sounds or the prompt itself on silence: drop those. previous: the text given as
// context; a phrase that only repeats its end is Whisper reading the prompt back, not the person talking.
function cleanText(text, previous = '') {
  const t = String(text || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t === VOCABULARY || /^(sous-titr|merci d'avoir regardé|\.+$)/i.test(t) || /amara\.org/i.test(t)) return '';
  const c = comparable(t);
  if (c === comparable(VOCABULARY) || (previous && c.length >= 12 && comparable(previous).endsWith(c))) return '';
  // Safety net: the same sentence repeated back to back is a decoding loop, keep it once.
  const sentences = t.match(/[^.!?]+[.!?]*/g) || [t];
  const kept = [];
  for (const sentence of sentences) {
    const s = sentence.trim();
    if (s && s.toLowerCase() !== (kept[kept.length - 1] || '').toLowerCase()) kept.push(s);
  }
  return kept.join(' ');
}

module.exports = { Whisper, download, MODELS, BINARY, VOCABULARY, MAX_CONTEXT, cleanText, defaultModel, audioContext, previousText, postInference };
