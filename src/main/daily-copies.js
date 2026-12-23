// « Copies du jour »: every game gets one copy a day of its folder (the same content as « Partager »: memory, plan,
// scripts written by the agents, a saved .rbxl place; never keys nor agent settings), kept in Brique's own folder, the
// 7 newest, and one for each of the 2 weeks before them. « Restaurer » puts a copy's files back over the game: a copy of the game as it is now is made first,
// and nothing is deleted (files made since stay). Nothing to click: a beginner afraid of breaking everything gets back.
const fs = require('fs');
const path = require('path');
const share = require('./share');
const { openZip } = require('./unzip');

const KEEP = 7;
const WEEKS = 2; // weekly copies kept beyond the 7 newest
const KEEP_BEFORE = 3; // copies made just before a restore, kept apart from the 7 (trying several copies loses none)
const MAX_KEEP_BYTES = 2 * 1024 ** 3; // over 2 Go of copies for one game, older ones go (2 stay at least)
const LOW_DISK = 5 * 1024 ** 3;
const CHECK_MS = 60 * 60 * 1000;
const FIRST_MS = 2 * 60 * 1000;

const day = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

class DailyCopies {
  // root: where the copies go (userData/copies); projects: list(), get(id); statfs for the free space; now for tests.
  constructor({ root, projects, statfs = fs.promises.statfs, now = Date.now }) {
    Object.assign(this, { root, projects, statfs, now });
    this.busy = new Set();
    this.timer = null;
  }

  dir(projectId) { return path.join(this.root, String(projectId).replace(/[^\w.-]/g, '_')); }

  // Newest first: [{ id, day, at, size, before }] (before: made just before a restore; « -faite- »: made by hand).
  list(projectId) {
    let names = [];
    try { names = fs.readdirSync(this.dir(projectId)).filter((f) => /^\d{4}-\d{2}-\d{2}(-(?:avant|faite)-\d+)?\.zip$/.test(f)); } catch { return []; }
    return names.map((f) => {
      const st = fs.statSync(path.join(this.dir(projectId), f));
      return { id: f.slice(0, -4), day: f.slice(0, 10), at: st.mtimeMs, size: st.size, before: f.includes('-avant-') };
    }).sort((a, b) => (a.day === b.day ? b.at - a.at : a.day < b.day ? 1 : -1));
  }

  // The newest file time of what a copy holds (to skip a game that did not change).
  async changedAt(dir) {
    const { files } = await share.scan(dir);
    return files.reduce((m, f) => Math.max(m, f.mtime || 0), 0);
  }

  // One copy now. force: even if one was made today (« Faire une copie maintenant »). Returns the copy or null.
  async make(projectId, { force = false, suffix = '', protect = null } = {}) {
    const project = this.projects.get(projectId);
    if (!project || this.busy.has(projectId)) return null;
    // Taken before the first wait: the hourly copy and « Faire une copie maintenant » never write the same file.
    this.busy.add(projectId);
    try {
      const copies = this.list(projectId);
      const today = day(this.now());
      if (!force && !suffix) {
        if (copies.some((c) => c.day === today && !c.before)) return null;
        const last = copies.find((c) => !c.before);
        if (last && (await this.changedAt(project.dir)) <= last.at) return null;
      }
      try {
        const s = await this.statfs(path.parse(path.resolve(this.root)).root);
        if (s.bavail * s.bsize < LOW_DISK) throw new Error('Moins de 5 Go libres : Brique ne fait pas de copie (libère de la place).');
      } catch (err) { if (/libres/.test(err.message)) throw err; }
      fs.mkdirSync(this.dir(projectId), { recursive: true });
      // A copy made by hand never replaces the day's copy (the morning's good state stays).
      const name = suffix ? `${today}-avant-${this.now()}` : force && copies.some((c) => c.id === today) ? `${today}-faite-${this.now()}` : today;
      const file = path.join(this.dir(projectId), `${name}.zip`);
      await share.exportGame(project.dir, file);
      this.prune(projectId, protect);
      return this.list(projectId).find((c) => c.id === name) || null;
    } finally {
      this.busy.delete(projectId);
    }
  }

  // The 7 newest stay (copies made before a restore count too), plus one copy for each of the 2 weeks before them
  // (like VibeStarter's two weekly archives: about three weeks back), and no more than 2 Go of them (2 stay at least).
  // protect: the copy being restored (never removed by the copy made just before restoring it).
  prune(projectId, protect = null) {
    const copies = this.list(projectId);
    const regular = copies.filter((c) => !c.before);
    const weekOf = (d) => Math.floor((Date.parse(`${d}T12:00:00Z`) / 86400000 + 3) / 7); // weeks start on Monday
    const keep = new Set([...regular.slice(0, KEEP), ...copies.filter((c) => c.before).slice(0, KEEP_BEFORE)].map((c) => c.id));
    const weeksSeen = new Set();
    for (const c of regular.slice(KEEP)) {
      const w = weekOf(c.day);
      if (!weeksSeen.has(w) && weeksSeen.size < WEEKS) { weeksSeen.add(w); keep.add(c.id); }
    }
    let total = 0;
    copies.forEach((c, i) => {
      total += c.size;
      if (c.id === protect) return;
      if (!keep.has(c.id) || (i >= 2 && total > MAX_KEEP_BYTES)) fs.rmSync(path.join(this.dir(projectId), `${c.id}.zip`), { force: true });
    });
  }

  // Puts the copy's files back in the game folder. A copy of now is made first; brique.json (the game's card, with
  // its description) and files made since are kept. Returns { files, before }.
  async restore(projectId, id) {
    const project = this.projects.get(projectId);
    if (!project) throw new Error('Projet introuvable.');
    if (!/^[\w-]+$/.test(String(id))) throw new Error('Copie inconnue.');
    const file = path.join(this.dir(projectId), `${id}.zip`);
    if (!fs.existsSync(file)) throw new Error('Cette copie n’existe plus.');
    // The hourly copy may be reading the game right now: its end is waited for, then the copy of now is made. No
    // restore without that copy.
    for (let i = 0; i < 240 && this.busy.has(projectId); i++) await new Promise((r) => setTimeout(r, 250));
    const before = await this.make(projectId, { suffix: 'avant', protect: String(id) });
    if (!before) throw new Error('Brique n’a pas pu faire la copie de sécurité du projet tel qu’il est : rien n’a été remis. Réessaie dans une minute.');
    // Files too big for a copy (videos…) are not in the copy made just now: never overwritten by the old one, or their
    // current version would be gone for good.
    const tooBig = new Set(((await share.scan(project.dir)).left || []).map((f) => String(f.name).toLowerCase()));
    const archive = await openZip(file);
    const root = path.resolve(project.dir);
    let n = 0;
    let kept = 0;
    try {
      for (const e of archive.entries) {
        const name = share.cleanName(e.name);
        if (!name || name.toLowerCase() === 'brique.json') continue;
        if (tooBig.has(name.toLowerCase())) { kept++; continue; }
        const target = path.join(root, ...name.split('/'));
        if (!target.startsWith(root + path.sep)) continue;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const temp = `${target}.brique-restore`;
        await archive.extract(e, temp, share.MAX_FILE);
        try { fs.renameSync(temp, target); } catch (err) {
          fs.rmSync(temp, { force: true });
          if (['EBUSY', 'EPERM'].includes(err.code)) throw new Error(`« ${name} » est ouvert dans un autre programme : ferme-le, puis réessaie.`);
          throw err;
        }
        n++;
      }
    } finally {
      await archive.close();
    }
    return { files: n, before: before?.id || null, ...(kept ? { gardes: kept } : {}) };
  }

  // Every hour (first one 2 min after the start): a copy of each game that changed since its last copy.
  async round() {
    for (const p of this.projects.list()) {
      // A folder the person opened can be huge: « Versions du code » already keeps it, copies only when asked.
      if (p.linked) continue;
      try { await this.make(p.id); } catch { /* next hour */ }
    }
  }

  start() {
    const tick = () => { this.round().catch(() => {}).finally(() => { this.timer = setTimeout(tick, CHECK_MS); this.timer.unref?.(); }); };
    this.timer = setTimeout(tick, FIRST_MS);
    this.timer.unref?.();
  }

  stop() { clearTimeout(this.timer); }
}

module.exports = { DailyCopies, KEEP, day };
