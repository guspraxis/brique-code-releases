// JSON files Brique rewrites often (preferences, brique.json, the task history). Written next to themselves, then
// renamed over the old file: a crash or a full disk mid-write never leaves half a file. A file that cannot be read is
// never written over with almost nothing: a broken one is set aside (<file>.corrompu-<date>), a locked one left alone.
const fs = require('fs');
const path = require('path');

// { ok: true, data } read; { ok: true, data: fallback, missing: true } no file; { ok: false, corrupt?, error } otherwise
// (corrupt: it exists but is not JSON; else it could not be read, e.g. held by another program).
function readJson(file, fallback = null) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return { ok: true, data: fallback, missing: true };
    return { ok: false, error: err };
  }
  try { return { ok: true, data: JSON.parse(text.replace(/^﻿/, '')) }; } catch (err) { return { ok: false, corrupt: true, error: err }; }
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Writes `data` as JSON: <file>.tmp, then renamed over <file>. backup: the previous version is kept as <file>.bak.
function writeJsonAtomic(file, data, { backup = false, space = 2 } = {}) {
  const text = JSON.stringify(data, null, space);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text);
  if (backup) {
    try { fs.copyFileSync(file, `${file}.bak`); } catch { /* first version */ }
  }
  // Windows refuses the rename for a moment while another program (antivirus, indexer) reads the old file.
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (err) {
      if (i < 3 && ['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) { pause(25); continue; }
      // Still held: written in place, whole (better than not at all), then the temporary file goes.
      try { fs.copyFileSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
      return;
    }
  }
}

// A file that is not JSON any more goes aside under a dated name: never lost, never read again as if empty.
function setAside(file) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  try { fs.renameSync(file, `${file}.corrompu-${stamp}`); return true; } catch { return false; }
}

// Reads a file kept with a backup (writeJsonAtomic backup: true). Broken: set aside, and its .bak put back in its place.
// Returns the readJson answer (with recovered: true when the backup was used).
function readWithBackup(file, fallback = null) {
  const got = readJson(file, fallback);
  if (got.ok || !got.corrupt) return got;
  setAside(file);
  const bak = readJson(`${file}.bak`, null);
  if (!bak.ok || bak.missing) return { ok: true, data: fallback, recovered: false, lost: true };
  try { writeJsonAtomic(file, bak.data); } catch { /* used for now, written at the next change */ }
  return { ok: true, data: bak.data, recovered: true };
}

module.exports = { readJson, writeJsonAtomic, setAside, readWithBackup };
