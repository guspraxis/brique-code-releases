// Share a game: one .zip with what the person made (game card, plan, memory, images, animations, attachments, a
// saved .rbxl place). Brique's own files (guides, skills, kits, agent settings) are left out: Brique rewrites them on
// the other PC. No API key or account is ever in a game folder (keys live encrypted in Brique's user data).
// A game reaches hundreds of Mo: the .zip is written and read file by file, in chunks, never whole in memory, and
// without stopping the window (compression runs on Node's thread pool).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { once } = require('events');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { openZip } = require('./unzip');

// Rewritten by Brique on every open, or local to this PC. Agent settings and agent instructions never travel: from
// someone else, they could start programs (OpenCode runs the plugins of .opencode/, .mcp.json names commands to
// launch) or steer the agents as if they were the game's own rules (Claude Code reads the CLAUDE.md of a subfolder,
// Gemini CLI the GEMINI.md files below it). Names are tested after fold() (letter case does not count on Windows).
const SKIP = [
  // Every dot folder and dot file, at any depth (.claude, .codex, .gemini, .opencode, .agent, .vscode, .mcp.json, .env,
  // .git, and any agent folder to come), except Brique's memory files (KEEP).
  /(^|\/)\./,
  // Agent instructions and settings without a dot, at any depth.
  /(^|\/)(claude|agents?|gemini)(\.local|\.override)?\.md$/, /(^|\/)opencode\.jsonc?$/,
  // Tool folders, wherever they are (a game's tools/images/node_modules held thousands of files).
  /(^|\/)(node_modules|graphify-out)\//,
  /(^|\/)(secrets?|credentials)\.json$/, /\.(pem|key|p12|pfx)$/, /(^|\/)id_(rsa|ed25519)[^/]*$/, /\.log$/,
  // Requests waiting for Brique (images, animations, team helpers, VFX…): from someone else, they would start an
  // agent, a drawing or an upload as soon as the game opens. They never travel.
  /(^|\/)[^/]+\/demandes\//, /(^|\/)equipe\/rapports\//,
  // Written again by Brique (memoire.js).
  /^memoire-ia\/(index|carte)\.md$/,
  // json-file.js leftovers: the project file's backup, a write in progress, a broken copy.
  /^brique\.json\.(bak|tmp)$/, /\.corrompu-\d{14}$/];

// A name as Windows compares it: « .Claude/ », « .CLAUDE/ » and « .claude/ » are the folder Claude Code reads (NTFS
// ignores letter case, comparing names in upper case: so upper case first, then lower case, and « ı » or « ſ » read as
// « i » or « s »), and « \ » is a folder sign like « / ».
const fold = (name) => String(name).replace(/\\/g, '/').normalize('NFC').toUpperCase().toLowerCase();

const MAX_FILE = 100 * 1024 * 1024;
const MAX_TOTAL = 500 * 1024 * 1024;
const MAX_ENTRIES = 20000;
// Already compressed: stored as they are (deflate would only burn time on them).
const STORED = /\.(webm|mp4|mov|m4v|png|jpe?g|webp|gif|ogg|mp3|zip|gz)$/i;

// The game's memory inside Brique's folder: what the agents did (task history) and the
// old or long memory lines moved out of decisions.md (agent-hook.js rotateMemory), so it stays short.
const KEEP = ['.brique/historique.json', '.brique/memoire-archive.md'];
// What the other person gets as "memory": the agents read these first.
const MEMORY = [
  ['memoire-ia/decisions.md', 'Mémoire des décisions'], ['MEMOIRE.md', 'Mémoire des décisions'], ['.brique/memoire-archive.md', 'Mémoire ancienne (détails)'], ['memoire-ia/plan.md', 'Plan du projet'], ['PLAN.md', 'Plan du projet'],
  ['.brique/historique.json', 'Historique des tâches'],
];

function skipped(name) {
  const n = fold(name);
  if (KEEP.includes(n) || (n.endsWith('/') && KEEP.some((k) => k.startsWith(n)))) return false;
  return SKIP.some((re) => re.test(n));
}

// The files to share: [{ name (relative, with "/"), size, mtime }]. Files over the size limits go in `left`.
// What matters most goes in first, so a big game whose images and films pass the size limit never loses its scripts:
// the game's card and notes, then its scripts and tests, then Brique's files, then the rest (images, animations…).
function priority(name) {
  if (!name.includes('/')) return 0;
  if (/^scripts(-[^/]+)?\//.test(name) || name.startsWith('tests/')) return 1;
  if (name.startsWith('.brique/')) return 2;
  return 3;
}

async function scan(dir) {
  const found = [];
  async function walk(rel) {
    let list = [];
    try { list = await fs.promises.readdir(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (skipped(e.isDirectory() ? `${name}/` : name)) continue;
      if (e.isDirectory()) { await walk(name); continue; }
      if (!e.isFile()) continue;
      let st;
      try { st = await fs.promises.stat(path.join(dir, name)); } catch { continue; }
      found.push({ name, size: st.size, mtime: st.mtimeMs });
    }
  }
  await walk('');
  const files = [];
  const left = [];
  let total = 0;
  const ordered = found.map((f, i) => ({ f, i, p: priority(f.name) })).sort((a, b) => a.p - b.p || a.i - b.i).map((x) => x.f);
  for (const f of ordered) {
    if (f.size > MAX_FILE || total + f.size > MAX_TOTAL || files.length >= MAX_ENTRIES) { left.push({ name: f.name, size: f.size }); continue; }
    total += f.size;
    files.push(f);
  }
  return { files, left };
}

// Relative paths (with "/") of the files to share.
async function shareList(dir) {
  return (await scan(dir)).files.map((f) => f.name);
}

function dosTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

// ZIP headers. flags 0x0808 = UTF-8 names + sizes in a data descriptor after the data (written while it streams).
function localHeader({ name, method, time, day, crc = 0, packed = 0, size = 0, flags = 0x0808 }) {
  const b = Buffer.alloc(30);
  b.writeUInt32LE(0x04034b50, 0); b.writeUInt16LE(20, 4); b.writeUInt16LE(flags, 6); b.writeUInt16LE(method, 8);
  b.writeUInt16LE(time, 10); b.writeUInt16LE(day, 12); b.writeUInt32LE(crc, 14);
  b.writeUInt32LE(packed, 18); b.writeUInt32LE(size, 22); b.writeUInt16LE(name.length, 26);
  return b;
}
function centralHeader({ name, method, time, day, crc, packed, size, offset, flags = 0x0808 }) {
  const b = Buffer.alloc(46);
  b.writeUInt32LE(0x02014b50, 0); b.writeUInt16LE(20, 4); b.writeUInt16LE(20, 6); b.writeUInt16LE(flags, 8);
  b.writeUInt16LE(method, 10); b.writeUInt16LE(time, 12); b.writeUInt16LE(day, 14); b.writeUInt32LE(crc, 16);
  b.writeUInt32LE(packed, 20); b.writeUInt32LE(size, 24); b.writeUInt16LE(name.length, 28);
  b.writeUInt32LE(offset, 42);
  return b;
}
function endRecord(count, dirSize, dirOffset) {
  const b = Buffer.alloc(22);
  b.writeUInt32LE(0x06054b50, 0); b.writeUInt16LE(count, 8); b.writeUInt16LE(count, 10);
  b.writeUInt32LE(dirSize, 12); b.writeUInt32LE(dirOffset, 16);
  return b;
}

// files: [{ name, data: Buffer }] -> ZIP buffer (deflate, UTF-8 names). Small archives only (tests build theirs with it).
function zip(files, now = new Date()) {
  const { time, day } = dosTime(now);
  const parts = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const packed = zlib.deflateRawSync(f.data);
    const info = { name, method: 8, time, day, crc: zlib.crc32(f.data), packed: packed.length, size: f.data.length, offset, flags: 0x0800 };
    parts.push(localHeader(info), name, packed);
    centrals.push(centralHeader(info), name);
    offset += 30 + name.length + packed.length;
  }
  const dirSize = centrals.reduce((s, b) => s + b.length, 0);
  return Buffer.concat([...parts, ...centrals, endRecord(files.length, dirSize, offset)]);
}

// The game's brique.json loses what only means something on this PC.
async function sharedMeta(dir) {
  const meta = JSON.parse(await fs.promises.readFile(path.join(dir, 'brique.json'), 'utf8'));
  meta.agents = [];
  meta.sharedAt = Date.now();
  return Buffer.from(JSON.stringify(meta, null, 2));
}

// Writes the game folder as a .zip at `file`: first to <file>.part, renamed once complete (a failed share never
// leaves a broken .zip under the right name). Returns { files, size } (size of the .zip).
async function exportGame(dir, file) {
  const { files } = await scan(dir);
  if (!files.some((f) => f.name === 'brique.json')) throw new Error('Ce dossier n’est pas un projet Brique.');
  const part = `${file}.part`;
  const out = fs.createWriteStream(part);
  const failed = new Promise((_resolve, reject) => out.on('error', reject));
  failed.catch(() => {});
  let offset = 0;
  const write = async (buf) => {
    offset += buf.length;
    if (!out.write(buf)) await Promise.race([once(out, 'drain'), failed]);
  };
  const centrals = [];
  try {
    for (const f of files) {
      // Opened before its header is written: a file gone meanwhile (an agent's temporary file) is just left out.
      let handle = null;
      if (f.name !== 'brique.json') {
        try { handle = await fs.promises.open(path.join(dir, ...f.name.split('/')), 'r'); } catch (err) {
          if (err.code === 'ENOENT') continue;
          if (['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw new Error(`« ${f.name} » est ouvert dans un autre programme : ferme-le, puis réessaie.`);
          throw err;
        }
      }
      const name = Buffer.from(f.name, 'utf8');
      const method = STORED.test(f.name) ? 0 : 8;
      const { time, day } = dosTime(new Date(f.mtime || Date.now()));
      const info = { name, method, time, day, offset };
      let source;
      try {
        source = handle ? handle.createReadStream() : Readable.from([await sharedMeta(dir)], { objectMode: false });
      } catch (err) {
        await handle?.close().catch(() => {});
        throw err;
      }
      let crc = 0;
      let size = 0;
      let packed = 0;
      try {
        await write(localHeader(info));
        await write(name);
      } catch (err) {
        source.destroy(); // closes the file
        throw err;
      }
      const stages = [source, async function* count(input) {
        for await (const chunk of input) { crc = zlib.crc32(chunk, crc); size += chunk.length; yield chunk; }
      }];
      if (method === 8) stages.push(zlib.createDeflateRaw());
      stages.push(async (input) => { for await (const chunk of input) { packed += chunk.length; await write(chunk); } });
      await pipeline(...stages);
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0); descriptor.writeUInt32LE(crc, 4);
      descriptor.writeUInt32LE(packed, 8); descriptor.writeUInt32LE(size, 12);
      await write(descriptor);
      centrals.push(Buffer.concat([centralHeader({ ...info, crc, packed, size }), name]));
    }
    const dirOffset = offset;
    for (const c of centrals) await write(c);
    await write(endRecord(centrals.length, offset - dirOffset, dirOffset));
    out.end();
    await Promise.race([once(out, 'close'), failed]);
    await fs.promises.rename(part, file);
    return { files: centrals.length, size: offset };
  } catch (err) {
    out.destroy();
    await fs.promises.rm(part, { force: true }).catch(() => {});
    throw err;
  }
}

// A name from the .zip as a safe path inside the game folder, or null (leaves the folder, Windows device names,
// odd characters, Brique files, agent settings and instructions). Brique's memory files keep their own spelling.
function cleanName(raw) {
  const name = String(raw).replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = name.split('/');
  const bad = (p) => p === '' || p === '.' || p === '..' || /[\x00-\x1f:*?"<>|]/.test(p) || /[. ]$/.test(p)
    || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(p);
  if (!name || parts.some(bad) || skipped(name)) return null;
  return KEEP.find((k) => k === fold(name)) || name;
}

// The game card of a shared .zip (file path, or Buffer in tests), read with a small cap.
async function readSharedMeta(source) {
  const archive = await openZip(source);
  try {
    const entry = archive.entries.find((e) => e.name === 'brique.json');
    if (!entry) throw new Error('Ce fichier n’est pas un projet Brique partagé (pas de brique.json).');
    let data;
    try { data = await archive.readEntry(entry, 1024 * 1024); } catch { throw new Error('La fiche du projet partagé est abîmée.'); }
    let meta;
    try { meta = JSON.parse(data.toString('utf8')); } catch { throw new Error('La fiche du projet partagé est abîmée.'); }
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new Error('La fiche du projet partagé est abîmée.');
    return meta;
  } finally {
    await archive.close();
  }
}

// Unpacks a shared game into a new folder `dir` (must not exist). It is unpacked next to it under a hidden name and
// only renamed into place once every file is there: a refused or broken .zip leaves nothing behind. brique.json is
// not copied: projects.importShared writes a clean one. Sizes are counted from what really unpacks, never from what
// the .zip says. Returns the number of files written.
async function importGame(source, dir) {
  const archive = await openZip(source);
  const root = path.resolve(dir);
  const temp = path.join(path.dirname(root), `.brique-import-${process.pid}-${Date.now().toString(36)}`);
  // What an import stopped by a crash left (an hour old at least: never one still running).
  try {
    for (const f of fs.readdirSync(path.dirname(root))) {
      const old = path.join(path.dirname(root), f);
      if (f.startsWith('.brique-import-') && fs.statSync(old).mtimeMs < Date.now() - 3600000) fs.rmSync(old, { recursive: true, force: true });
    }
  } catch { /* tidied next time */ }
  try {
    if (!archive.entries.some((e) => e.name === 'brique.json')) throw new Error('Ce fichier n’est pas un projet Brique partagé (pas de brique.json).');
    if (archive.entries.length > MAX_ENTRIES) throw new Error('Ce projet partagé a trop de fichiers.');
    if (fs.existsSync(root)) throw new Error('Ce dossier de projet existe déjà.');
    fs.mkdirSync(temp);
    let n = 0;
    let total = 0;
    for (const e of archive.entries) {
      const name = cleanName(e.name);
      // « Brique.JSON » is brique.json on Windows: the card is always the clean one projects.importShared writes.
      if (!name || fold(name) === 'brique.json') continue;
      if (e.size > MAX_FILE || total + e.size > MAX_TOTAL) throw new Error('Ce projet partagé est trop gros.');
      const target = path.join(temp, ...name.split('/'));
      if (!target.startsWith(temp + path.sep)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      try {
        total += await archive.extract(e, target, Math.min(MAX_FILE, MAX_TOTAL - total));
      } catch (err) {
        throw new Error(/trop gros/.test(err.message) ? 'Ce projet partagé est trop gros.' : `Ce projet partagé est abîmé (${name}).`);
      }
      n++;
    }
    await archive.close();
    fs.renameSync(temp, root);
    return n;
  } catch (err) {
    await archive.close().catch(() => {});
    fs.rmSync(temp, { recursive: true, force: true });
    throw err;
  }
}

// What « Partager » will put in the file: memory, size, files left out.
async function shareInfo(dir) {
  const { files, left } = await scan(dir);
  const names = new Set(files.map((f) => f.name));
  const memory = MEMORY.filter(([f]) => names.has(f)).map(([, label]) => label);
  return {
    files: files.length, size: files.reduce((n, f) => n + f.size, 0), memory,
    left: left.length, leftSize: left.reduce((n, f) => n + f.size, 0), dir,
  };
}

module.exports = { scan, shareList, zip, exportGame, importGame, readSharedMeta, cleanName, skipped, shareInfo, MAX_FILE, MAX_TOTAL };
