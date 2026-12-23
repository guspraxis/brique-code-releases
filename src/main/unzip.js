// Minimal ZIP reader (stored + deflate), no dependency: the text of a Word (.docx) file, and shared games (share.js).
// A ZIP's own numbers are never trusted: an entry is unpacked up to the size it declares (and a cap the caller sets),
// and refused when what really comes out differs, so a tiny file can never unpack into gigabytes.
const fs = require('fs');
const zlib = require('zlib');
const { Transform, Readable } = require('stream');
const { pipeline } = require('stream/promises');

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_CENTRAL = 64 * 1024 * 1024; // a central directory bigger than this is not a game

const broken = () => new Error('fichier ZIP abîmé');

// Index of the end-of-central-directory record in `tail` (the last bytes of the file), or -1.
function findEocd(tail) {
  for (let i = tail.length - 22; i >= Math.max(0, tail.length - 65558); i--) {
    if (tail.readUInt32LE(i) === EOCD) return i;
  }
  return -1;
}

// The entries listed in a central directory (folders left out).
function parseCentral(dir, count) {
  const out = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > dir.length || dir.readUInt32LE(p) !== CENTRAL) throw broken();
    const nameLen = dir.readUInt16LE(p + 28);
    const entry = {
      method: dir.readUInt16LE(p + 10),
      crc: dir.readUInt32LE(p + 16),
      compressed: dir.readUInt32LE(p + 20),
      size: dir.readUInt32LE(p + 24),
      local: dir.readUInt32LE(p + 42),
      name: dir.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/'),
    };
    p += 46 + nameLen + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
    if (p > dir.length) throw broken();
    if (entry.method !== 0 && entry.method !== 8) entry.unsupported = true;
    if (entry.method === 0 && entry.compressed !== entry.size) throw broken();
    if (!entry.name.endsWith('/')) out.push(entry);
  }
  return out;
}

function tooBig(entry, max) {
  if (entry.size > max) throw new Error(`fichier trop gros dans le ZIP (${entry.name})`);
}

// Unpacks one entry held in memory: never more than it declares, and exactly that.
function unpack(entry, data, max) {
  tooBig(entry, max);
  if (entry.unsupported) throw new Error(`compression ZIP non gérée (${entry.method})`);
  if (data.length !== entry.compressed) throw broken();
  let out;
  if (entry.method === 0 || !data.length) out = Buffer.from(data);
  else {
    try { out = zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, entry.size) }); } catch { throw broken(); }
  }
  if (out.length !== entry.size || zlib.crc32(out) !== entry.crc) throw broken();
  return out;
}

// Returns [{ name, size, read(max) -> Buffer }] from a ZIP held in memory (small files: a .docx).
// read(max): refused when the entry says it is bigger than max bytes.
function entries(buffer) {
  const eocd = findEocd(buffer);
  if (eocd < 0) throw new Error('fichier ZIP illisible');
  const count = buffer.readUInt16LE(eocd + 10);
  const size = buffer.readUInt32LE(eocd + 12);
  const start = buffer.readUInt32LE(eocd + 16);
  if (start + size > buffer.length) throw broken();
  return parseCentral(buffer.subarray(start, start + size), count).map((e) => ({
    name: e.name,
    size: e.size,
    read(max = Infinity) {
      if (e.local + 30 > buffer.length || buffer.readUInt32LE(e.local) !== LOCAL) throw broken();
      const from = e.local + 30 + buffer.readUInt16LE(e.local + 26) + buffer.readUInt16LE(e.local + 28);
      return unpack(e, buffer.subarray(from, from + e.compressed), max);
    },
  }));
}

// Counts and checks what an entry really unpacks to while it streams: stops past the declared size or the cap.
function guard(entry, max) {
  let size = 0;
  let crc = 0;
  return new Transform({
    transform(chunk, _enc, done) {
      size += chunk.length;
      if (size > entry.size || size > max) { done(size > max ? new Error(`fichier trop gros dans le ZIP (${entry.name})`) : broken()); return; }
      crc = zlib.crc32(chunk, crc);
      done(null, chunk);
    },
    flush(done) { done(size === entry.size && crc === entry.crc ? null : broken()); },
  });
}

// A ZIP read from a file without loading it (shared games reach hundreds of Mo), or from a Buffer (tests).
// { entries: [{ name, size, method, compressed, crc, local }], extract(entry, target, max) -> bytes, readEntry(entry, max) -> Buffer, close() }
async function openZip(source) {
  const memory = Buffer.isBuffer(source);
  const handle = memory ? null : await fs.promises.open(source, 'r');
  try {
    const total = memory ? source.length : (await handle.stat()).size;
    const read = async (pos, len) => {
      if (memory) return source.subarray(pos, pos + len);
      const buf = Buffer.alloc(len);
      const { bytesRead } = await handle.read(buf, 0, len, pos);
      return buf.subarray(0, bytesRead);
    };
    const tailStart = Math.max(0, total - 65558);
    const tail = await read(tailStart, total - tailStart);
    const eocd = findEocd(tail);
    if (eocd < 0) throw new Error('fichier ZIP illisible');
    const count = tail.readUInt16LE(eocd + 10);
    const size = tail.readUInt32LE(eocd + 12);
    const start = tail.readUInt32LE(eocd + 16);
    if (size > MAX_CENTRAL || start + size > total) throw broken();
    const list = parseCentral(await read(start, size), count);
    // Where an entry's data starts: after its own local header (its name and extra field may differ from the directory's).
    const dataStart = async (e) => {
      const head = await read(e.local, 30);
      if (head.length < 30 || head.readUInt32LE(0) !== LOCAL) throw broken();
      const from = e.local + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
      if (from + e.compressed > total) throw broken();
      return from;
    };
    return {
      entries: list,
      async readEntry(e, max = Infinity) {
        tooBig(e, max);
        // Deflate never grows data by more than a few bytes per block: a bigger "packed" size is a lie (and a big read).
        if (e.compressed > e.size * 1.01 + 1024) throw broken();
        return unpack(e, await read(await dataStart(e), e.compressed), max);
      },
      // Streams one entry into the file `target`; returns the bytes written.
      async extract(e, target, max = Infinity) {
        tooBig(e, max);
        if (e.unsupported) throw new Error(`compression ZIP non gérée (${e.method})`);
        const from = await dataStart(e);
        let input;
        if (!e.compressed) input = Readable.from([], { objectMode: false });
        else if (memory) input = Readable.from([source.subarray(from, from + e.compressed)], { objectMode: false });
        // A stream of its own per entry (one per file of a game: streams on the shared handle would pile up listeners).
        else input = fs.createReadStream(source, { start: from, end: from + e.compressed - 1 });
        const stages = [input];
        if (e.method === 8 && e.compressed) stages.push(zlib.createInflateRaw());
        stages.push(guard(e, max), fs.createWriteStream(target));
        await pipeline(...stages);
        return e.size;
      },
      close: () => (handle ? handle.close() : Promise.resolve()),
    };
  } catch (err) {
    if (handle) await handle.close().catch(() => {});
    throw err;
  }
}

module.exports = { entries, openZip };
