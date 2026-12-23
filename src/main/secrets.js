// API keys the person types in Brique (Gemini, Anthropic), encrypted
// with the OS account (Electron safeStorage). Some are shown only once (the Creator Hub's Open Cloud key): the file is
// written whole and atomically with a copy (json-file.js), a broken one comes back from its copy, and a file another
// program holds is never written over (the change is refused and said, every key kept).
const fs = require('fs');
const path = require('path');
const { readWithBackup, writeJsonAtomic } = require('./json-file');
const log = require('./log');

const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

class Secrets {
  constructor(dir, safeStorage) {
    this.file = path.join(dir, 'secrets.json');
    this.safe = safeStorage;
    this.last = {}; // the keys read last, used while the file cannot be read
  }

  // { data, ok }: ok is false when the file is there but cannot be read now (held by another program).
  read() {
    const got = readWithBackup(this.file, {});
    if (got.recovered || got.lost) log.warn('cles', { message: got.recovered ? 'fichier abîmé : remis depuis sa copie' : 'fichier abîmé sans copie : mis de côté', file: this.file });
    // Broken and not set aside (held): still there, so never written over either.
    const stuck = got.lost && fs.existsSync(this.file);
    if (!got.ok || stuck) {
      log.warn('cles', { message: 'fichier illisible : rien n’est écrit dessus', error: got.error || 'mis de côté impossible', file: this.file });
      return { data: { ...this.last }, ok: false };
    }
    this.last = plain(got.data);
    return { data: { ...this.last }, ok: true };
  }

  set(name, value) {
    const { data, ok } = this.read();
    if (!ok) throw new Error('Brique ne peut pas lire le fichier de tes clés en ce moment (un autre programme le bloque, peut-être l’antivirus) : rien n’a été changé, pour ne perdre aucune clé. Réessaie dans un instant.');
    const clean = String(value || '').trim();
    if (!clean) delete data[name];
    else if (this.safe.isEncryptionAvailable()) data[name] = { enc: this.safe.encryptString(clean).toString('base64') };
    else throw new Error('Windows ne permet pas de chiffrer la clé sur ce compte.');
    writeJsonAtomic(this.file, data, { backup: true });
    this.last = data;
  }

  get(name) {
    const entry = this.read().data[name];
    if (!entry?.enc) return null;
    try { return this.safe.decryptString(Buffer.from(entry.enc, 'base64')); } catch { return null; }
  }

  has(name) {
    return Boolean(this.read().data[name]?.enc);
  }
}

module.exports = { Secrets };
