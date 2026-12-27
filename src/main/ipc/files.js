// Files given to the AI (pieces-jointes/), the agents' questions (../asks.js) and the daily copies (../daily-copies.js).
const path = require('path');
const fs = require('fs');
const url = require('url');
const { app, clipboard, nativeImage } = require('electron');
const projects = require('../projects');
const attachments = require('../attachments');
const { answerText } = require('../asks');
const { Maquettes } = require('../maquettes');
const { DailyCopies } = require('../daily-copies');

const projectDir = (projectId) => {
  const project = projects.get(projectId);
  if (!project) throw new Error('Ouvre d’abord un projet.');
  return project.dir;
};

// The bytes as they came: an ArrayBuffer from the window, a Buffer from the tablet.
function bytes(data) {
  if (Buffer.isBuffer(data)) return data;
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  // Never Buffer.from of an object with a length (a device sending { length: 2e9 }).
  throw new Error('Fichier invalide.');
}

function preview(file, width = 640) {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return null;
  const small = img.getSize().width > width ? img.resize({ width, quality: 'best' }) : img;
  return `data:image/jpeg;base64,${small.toJPEG(85).toString('base64')}`;
}

function register(ctx) {
  const { handle } = ctx;

  handle('attach:save', (projectId, name, data) => attachments.save(projectDir(projectId), name, bytes(data)));
  // A joined image, to draw on it.
  handle('attach:image', (projectId, file) => {
    const full = path.join(projectDir(projectId), attachments.FOLDER, path.basename(String(file)));
    const image = preview(full, 1920);
    if (!image) throw new Error('Image illisible.');
    return image;
  });
  // Ctrl+V: an image, or files copied in the Explorer. A file is weighed before it is read.
  handle('attach:fromClipboard', async (projectId) => {
    const dir = projectDir(projectId);
    const saved = [];
    for (const item of await clipboard.read()) {
      if (item.types.includes('text/uri-list')) {
        const uris = (await (await item.getType('text/uri-list')).text()).split(/\r?\n/).filter((u) => u.startsWith('file:'));
        for (const uri of uris.slice(0, 10)) {
          const file = url.fileURLToPath(uri.trim());
          let st;
          try { st = await fs.promises.stat(file); } catch { continue; }
          if (!st.isFile()) continue;
          const name = path.basename(file);
          if (st.size > attachments.maxBytes(name)) { saved.push({ name, error: attachments.tooBigMessage(name) }); continue; }
          saved.push(attachments.save(dir, name, await fs.promises.readFile(file)));
        }
      } else if (item.types.includes('image/png')) {
        saved.push(attachments.save(dir, 'image-collee.png', Buffer.from(await (await item.getType('image/png')).arrayBuffer())));
      }
    }
    return saved;
  });

  const maquettes = new Maquettes();
  // { sansImages: true }: no picture made; { id }: one request.
  handle('asks:list', async (projectId, opts) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    const found = ctx.asks.list(projectId, o.sansImages ? () => null : (file) => preview(file, 1600), { only: o.id ? String(o.id) : null });
    // The address of its mock-ups, for the one being opened, on this PC only.
    if (o.id) for (const it of found[0]?.items || []) if (it.page) it.url = await maquettes.url(path.join(projectDir(projectId), ...it.page.split('/')));
    return found;
  });
  handle('asks:answer', (projectId, id, answer) => {
    const done = ctx.asks.answer(projectId, String(id || ''), answer || {});
    // The agent's call was over already: the answer is typed to it.
    let told = done.delivered;
    if (!done.delivered) {
      try {
        ctx.tellAgent(projectId, done.agentTag || null, `Réponse de la personne à ta demande ${done.id} (« ${done.question} ») : ${answerText(done)}`);
        told = true;
      } catch { /* the agent reads it with presenter "suite" */ }
    }
    return { id: done.id, state: done.state, delivered: done.delivered, told };
  });

  const copies = new DailyCopies({ root: path.join(app.getPath('userData'), 'copies'), projects });
  copies.start();
  ctx.dailyCopies = copies;
  handle('copies:list', (projectId) => copies.list(projectId));
  handle('copies:make', (projectId) => copies.make(projectId, { force: true }));
  handle('copies:restore', (projectId, id) => copies.restore(projectId, id));
}

module.exports = { register, preview };
