// Small app preferences (userData/preferences.json): image engine, Claude settings, daily limit, tablet pairing,
// agent paths… Read at each use (another Brique may have changed them), written
// whole and atomically with a backup (json-file.js). A broken file comes back from its backup; a file another program
// holds is never written over: the change is kept for this session and written once the file can be read again.
const { readWithBackup, writeJsonAtomic } = require('./json-file');
const log = require('./log');

const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// file(): path of the preferences file (asked each time: the user data folder is set at start).
function createPrefs(file) {
  let last = {}; // the last content read or written, used while the file cannot be read
  const unsaved = {}; // changes made while the file could not be read

  function read() {
    const got = readWithBackup(file(), {});
    if (got.recovered || got.lost) log.warn('preferences', { message: got.recovered ? 'fichier abîmé : remis depuis sa copie' : 'fichier abîmé sans copie', file: file() });
    if (!got.ok) {
      log.warn('preferences', { message: 'fichier illisible : rien n’est écrit dessus', error: got.error });
      return { data: { ...last, ...unsaved }, ok: false };
    }
    last = plain(got.data);
    return { data: { ...last, ...unsaved }, ok: true };
  }

  return {
    file,
    all() { return read().data; },
    get(key) { return read().data[key]; },
    set(key, value) {
      const { data, ok } = read();
      data[key] = value;
      if (!ok) { unsaved[key] = value; return; }
      writeJsonAtomic(file(), data, { backup: true });
      for (const k of Object.keys(unsaved)) delete unsaved[k];
      last = data;
    },
  };
}

module.exports = { createPrefs };
