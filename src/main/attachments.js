// Files the person gives the AI (pasted images, imported documents): saved in the game folder, in pieces-jointes/,
// so every agent can read them without asking for permission. Word files also get a .txt with their text.
const fs = require('fs');
const path = require('path');
const { entries } = require('./unzip');

const FOLDER = 'pieces-jointes';
const MAX_BYTES = 30 * 1024 * 1024;
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;
// The text of a Word file: far below this. A bigger word/document.xml is a booby-trapped file, not a document.
const MAX_DOCX_XML = 50 * 1024 * 1024;
const VIDEO = /\.(mp4|webm|mov|m4v|ogv)$/i;
const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i;

// The most a file of that name may weigh (the same rule as save()).
function maxBytes(name) {
  return VIDEO.test(String(name || '')) ? MAX_VIDEO_BYTES : MAX_BYTES;
}
function tooBigMessage(name) {
  return VIDEO.test(String(name || '')) ? 'Vidéo trop grosse (150 Mo maximum) : coupe le passage qui t’intéresse.' : 'Fichier trop gros (30 Mo maximum).';
}

function safeName(name, fallback = 'fichier') {
  const ext = path.extname(String(name || '')).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 8);
  const base = path.basename(String(name || ''), path.extname(String(name || '')))
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
  return `${base || fallback}${ext}`;
}

// Text of a .docx: paragraphs from word/document.xml.
function docxText(buffer) {
  const doc = entries(buffer).find((e) => e.name === 'word/document.xml');
  if (!doc) throw new Error('pas un document Word');
  const xml = doc.read(MAX_DOCX_XML).toString('utf8');
  const entity = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>|<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => entity[e])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Files of keys and passwords: never given to an agent (what it reads may go to its AI maker), whatever the person drops.
const SECRET = /^(\.env(\..*)?|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.+\.(pem|key|pfx|p12|kdbx|ppk|keystore|jks)|credentials(\.json)?|secrets?\.json|\.npmrc|\.git-credentials|\.netrc)$/i;
const baseName = (name) => String(name || '').split(/[\\/]/).pop().trim();
function isSecret(name) {
  return SECRET.test(baseName(name));
}

// Saves one file; returns { file: relative path the AI should read, kind, name, size, original? }.
function save(projectDir, name, data, now = Date.now()) {
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (!bytes.length) throw new Error('Fichier vide.');
  if (isSecret(name)) throw new Error(`« ${baseName(name)} » ressemble à un fichier de clés ou de mots de passe : Brique ne le donne pas aux agents (ce qu’ils lisent peut partir chez le fournisseur d’IA).`);
  const video = VIDEO.test(String(name || ''));
  if (bytes.length > maxBytes(name)) throw new Error(tooBigMessage(name));
  const dir = path.join(projectDir, FOLDER);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date(now).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  let file = `${stamp}-${safeName(name)}`;
  for (let n = 2; fs.existsSync(path.join(dir, file)); n++) file = `${stamp}-${n}-${safeName(name)}`;
  fs.writeFileSync(path.join(dir, file), bytes);
  const rel = `${FOLDER}/${file}`;
  const out = { file: rel, name: String(name || file), size: bytes.length, kind: IMAGE.test(file) ? 'image' : video ? 'video' : 'document' };
  if (/\.docx$/i.test(file)) {
    // Agents read text and images, not Word: give them the text next to it.
    try {
      const txt = file.replace(/\.docx$/i, '.txt');
      fs.writeFileSync(path.join(dir, txt), docxText(bytes), 'utf8');
      out.original = rel;
      out.file = `${FOLDER}/${txt}`;
    } catch { /* keep the .docx only */ }
  }
  return out;
}

module.exports = { isSecret, save, docxText, safeName, maxBytes, tooBigMessage, FOLDER, MAX_BYTES, MAX_VIDEO_BYTES };
