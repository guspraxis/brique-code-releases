// A folder where agents drop small files for Brique (JSON requests, Markdown reports).
// Each file is handed over once, then deleted; a JSON file still being written is retried, then set aside.
// onError(text, data): data is the request when it was read (its "agent" says who to tell), else null.
const fs = require('fs');
const path = require('path');

// A request bigger than this is no request (it would freeze the app at every look): set aside.
const MAX_BYTES = 1024 * 1024;
// A look now and then even without a folder event (the folder deleted and made again kills its watcher).
const SAFETY_MS = 30000;

class Inbox {
  // onItem(name, data, file): data is the parsed JSON (or the text for other extensions).
  // archive: folder where handled files are moved (kept for later reading) instead of deleted.
  constructor(dir, { ext = '.json', onItem, onError = () => {}, archive = null, safetyMs = SAFETY_MS }) {
    this.safetyMs = safetyMs;
    this.archive = archive;
    this.dir = dir;
    this.ext = ext;
    this.onItem = onItem;
    this.onError = onError;
    this.watcher = null;
    this.timer = null;
    this.retries = new Map();
  }

  start() {
    this.stopped = false;
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch { /* the game folder is going: the safety look tries again */ }
    this.watch();
    if (!this.safety && this.safetyMs > 0) {
      this.safety = setInterval(() => this.safetyLook(), this.safetyMs);
      this.safety.unref?.();
    }
    this.scan();
    return this;
  }

  watch() {
    if (this.watcher || this.stopped) return;
    try {
      this.watcher = fs.watch(this.dir, () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.scan(), 400); });
      // The folder deleted (an agent « cleaning up »): the watcher dies; a new one once the folder is back.
      this.watcher.on('error', () => this.rewatch());
    } catch { /* the safety look tries again */ }
  }

  rewatch() {
    try { this.watcher?.close(); } catch { /* closed */ }
    this.watcher = null;
  }

  // The folder made again if it went, a new watcher, and a look (a file the dead watcher missed).
  safetyLook() {
    if (this.stopped) return;
    if (!fs.existsSync(this.dir)) {
      this.rewatch();
      try { fs.mkdirSync(this.dir, { recursive: true }); } catch { return; }
    }
    if (this.scan() > 0) this.rewatch(); // files waited without an event: the watcher may be dead
    this.watch();
  }

  stop() {
    clearTimeout(this.timer);
    clearTimeout(this.retryTimer);
    clearInterval(this.safety);
    this.safety = null;
    this.retryTimer = null;
    this.stopped = true;
    try { this.watcher?.close(); } catch { /* closed */ }
    this.watcher = null;
  }

  // Returns how many files were found (handled or not).
  scan() {
    if (this.stopped) return 0;
    let files = [];
    let retry = false;
    try { files = fs.readdirSync(this.dir).filter((f) => f.toLowerCase().endsWith(this.ext)); } catch { return 0; }
    for (const file of files) {
      const full = path.join(this.dir, file);
      let size = 0;
      try {
        const st = fs.statSync(full);
        if (!st.isFile()) continue;
        size = st.size;
      } catch { continue; }
      if (size > MAX_BYTES) {
        try { fs.renameSync(full, `${full}.erreur`); } catch { retry = true; continue; }
        this.onError(`${file} est trop gros (${Math.round(size / 1024)} Ko, 1 Mo au plus) : mis de côté en ${file}.erreur. Une demande tient en quelques lignes.`, null);
        continue;
      }
      let text;
      try { text = fs.readFileSync(full, 'utf8').replace(/^﻿/, ''); } catch { retry = true; continue; }
      let data = text;
      if (this.ext === '.json') {
        try { data = JSON.parse(text); } catch (err) {
          // Probably still being written: look again soon, give up after a few tries.
          const n = (this.retries.get(full) || 0) + 1;
          this.retries.set(full, n);
          if (n > 4) {
            this.retries.delete(full);
            try { fs.renameSync(full, `${full}.erreur`); } catch { /* gone */ }
            this.onError(`${file} n’est pas un JSON valide (${String(err.message).slice(0, 120)}) : mis de côté en ${file}.erreur. Corrige-le et réécris-le.`, null);
          } else retry = true;
          continue;
        }
      } else if (!text.trim()) continue;
      this.retries.delete(full);
      try {
        if (this.archive) { fs.mkdirSync(this.archive, { recursive: true }); fs.rmSync(path.join(this.archive, file), { force: true }); fs.renameSync(full, path.join(this.archive, file)); } else fs.unlinkSync(full);
      } catch { retry = true; continue; } // locked a moment (Windows): taken at the next look, never left waiting
      try { this.onItem(path.basename(file, this.ext), data, file); } catch (err) { this.onError(`${file} : ${err.message}`, data && typeof data === 'object' ? data : null); }
    }
    // One look again for every file still being written (never one timer per file and per look: a slow file would
    // reach its last try in a second or two), and none after stop().
    if (retry && !this.retryTimer) this.retryTimer = setTimeout(() => { this.retryTimer = null; this.scan(); }, 1200);
    return files.length;
  }
}

// The agent who wrote a request (its "agent"), for a failure note; else null (Brique then tells the likely writer).
const writerOf = (data) => (data && typeof data.agent === 'string' && data.agent.trim() ? data.agent.trim().slice(0, 40) : null);

module.exports = { Inbox, writerOf, MAX_BYTES };
