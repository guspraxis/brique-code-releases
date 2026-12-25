// « presenter » (MCP Brique): an agent shows the person what it made or found and waits for the answer, like a
// designer would: « Est-ce que cette page te va ? » with a mock-up to click in (maquettes.js) or pictures, then Valider,
// or Refaire with what to change;
// or « Lequel tu préfères ? » with candidates, then Choisir (or « Aucun ne va » with what the person wants).
// One request per file, <game>/.brique/demandes/<id>.json; its pictures and pages next to it (<id>-<n>.png|jpg|html).
// A window shows it (renderer asks-ui.js); the agent's call waits for the answer (or comes back later with
// "suite": <id>). Nothing is published here: the agent acts on the answer.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { mkdirInGame } = require('./paths');

// PNG and JPEG only: the window's previews (nativeImage) cannot show WebP or GIF (blank boxes).
const IMAGE = /\.(png|jpe?g)$/i;
const PAGE = /\.html?$/i;
const MAX_PAGE = 3 * 1024 * 1024;
const MAX_ITEMS = 8;
const MAX_ASKS = 60; // kept per game (the oldest answered ones go)

class Asks extends EventEmitter {
  constructor({ projects, now = Date.now }) {
    super();
    this.projects = projects;
    this.now = now;
    this.waiters = new Map(); // id -> [resolve]
  }

  folder(project) { return path.join(project.dir, '.brique', 'demandes'); }

  // A request as saved, or null (missing, or a file that is not one: it is skipped, never breaks the list). An image
  // path that would lead out of the game folder (a shared game's file) is dropped.
  read(project, id) {
    if (!/^[a-z0-9-]{2,40}$/.test(String(id || ''))) return null;
    let ask;
    try { ask = JSON.parse(fs.readFileSync(path.join(this.folder(project), `${id}.json`), 'utf8')); } catch { return null; }
    if (!ask || typeof ask !== 'object' || !Array.isArray(ask.items) || typeof ask.question !== 'string') return null;
    const root = path.resolve(project.dir);
    ask.items = ask.items.filter((it) => it && typeof it === 'object').map((it) => {
      const inside = (rel, kind) => (typeof rel === 'string' && path.resolve(root, rel).startsWith(root + path.sep) && kind.test(rel) ? rel : null);
      return { ...it, image: inside(it.image, IMAGE), page: inside(it.page, PAGE) };
    });
    return ask;
  }

  write(project, ask) {
    mkdirInGame(project.dir, this.folder(project));
    fs.writeFileSync(path.join(this.folder(project), `${ask.id}.json`), JSON.stringify(ask, null, 2));
  }

  // A new request. elements: [{ titre, fichier (in the game folder), html (a whole page), image ({ data, mimeType }), detail }]. Throws a message for the agent on a mistake.
  // agentTag: the agent's terminal tag (« claude-2 »): an answer given after its call stopped waiting is sent to it.
  create(project, { question, elements = [], choisir = false, agent = null, agentTag = null, from = null }) {
    const q = String(question || '').trim();
    if (!q || q.length > 300) throw new Error('"question" : ce que tu demandes à la personne (300 caractères au plus).');
    const list = Array.isArray(elements) ? elements.slice(0, MAX_ITEMS) : [];
    if (choisir && list.length < 2) throw new Error('Pour faire choisir, donne au moins 2 éléments.');
    const id = `${this.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const root = path.resolve(project.dir);
    const written = []; // pictures saved for this request: removed if it fails halfway (no picture without its request)
    const keep = (ext, i, data) => {
      const name = `${id}-${i + 1}.${ext}`;
      mkdirInGame(project.dir, this.folder(project));
      fs.writeFileSync(path.join(this.folder(project), name), data);
      written.push(path.join(this.folder(project), name));
      return `.brique/demandes/${name}`;
    };
    let items;
    try {
    items = list.map((e, i) => {
      const item = { titre: String(e.titre || `Proposition ${i + 1}`).slice(0, 80), detail: e.detail ? String(e.detail).slice(0, 300) : null, image: null, page: null };
      const page = (text) => {
        if (Buffer.byteLength(text) > MAX_PAGE) throw new Error('Maquette trop lourde (3 Mo au plus) : réduis ses images.');
        // Else opened as text, or in the wrong letters.
        item.page = keep('html', i, /<!doctype|<html/i.test(text) ? text : `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${text}`);
      };
      if (e.html) page(String(e.html));
      if (e.fichier) {
        const rel = String(e.fichier).replace(/\\/g, '/').replace(/^\.\//, '');
        // from: the agent's own copy of the project (espaces.js); its picture is kept with the request.
        const own = from && path.resolve(from, rel);
        if (own && own.startsWith(path.resolve(from) + path.sep) && IMAGE.test(rel) && fs.existsSync(own)) {
          item.image = keep(path.extname(own).slice(1).toLowerCase(), i, fs.readFileSync(own));
          return item;
        }
        if (PAGE.test(rel)) {
          const at = [from, root].filter(Boolean).map((d) => [path.resolve(d), path.resolve(d, rel)]).find(([d, f]) => f.startsWith(d + path.sep) && fs.existsSync(f))?.[1];
          if (!at) throw new Error(`Page introuvable dans le dossier du projet : ${rel}.`);
          page(fs.readFileSync(at, 'utf8'));
          return item;
        }
        const full = path.resolve(root, rel);
        if (!full.startsWith(root + path.sep) || !IMAGE.test(rel) || !fs.existsSync(full)) throw new Error(`Image introuvable dans le dossier du projet : ${rel} (png, jpg ou html).`);
        item.image = path.relative(root, full).replace(/\\/g, '/');
      } else if (e.image?.data) {
        const ext = /jpe?g/.test(e.image.mimeType || '') ? 'jpg' : 'png';
        item.image = keep(ext, i, Buffer.from(e.image.data, 'base64'));
      }
      return item;
    });
    } catch (err) {
      for (const f of written) { try { fs.rmSync(f, { force: true }); } catch { /* gone */ } }
      throw err;
    }
    const ask = { id, kind: choisir ? 'choisir' : 'valider', question: q, agent, agentTag: agentTag ? String(agentTag).slice(0, 40) : null, createdAt: this.now(), state: 'attente', items, reponse: null };
    this.write(project, ask);
    this.prune(project);
    this.emit('update', { projectId: project.id, ask });
    return ask;
  }

  // Newest first. picture(file) -> data URL for the window (Créations).
  // only: one request (its pictures only are made, the window shows it); else every request.
  list(projectId, picture = () => null, { only = null } = {}) {
    const project = this.projects.get(projectId);
    if (!project) return [];
    let files = [];
    try { files = fs.readdirSync(this.folder(project)).filter((f) => f.endsWith('.json') && (!only || f === `${only}.json`)); } catch { return []; }
    return files.map((f) => this.read(project, f.slice(0, -5))).filter(Boolean)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((ask) => ({ ...ask, items: ask.items.map((it) => ({ ...it, picture: it.image ? safePicture(picture, path.join(project.dir, ...it.image.split('/'))) : null })) }));
  }

  // The person's answer: { accepte: true } / { accepte: false, remarque } / { choix: n (0-based) | null, remarque }.
  answer(projectId, id, { accepte = null, remarque = '', choix = null } = {}) {
    const project = this.projects.get(projectId);
    if (!project) throw new Error('Projet introuvable.');
    const ask = this.read(project, id);
    if (!ask) throw new Error('Cette demande n’existe plus.');
    if (ask.state === 'repondu') throw new Error('Tu as déjà répondu à cette demande.');
    const note = String(remarque || '').trim().slice(0, 4000);
    let reponse;
    if (ask.kind === 'choisir') {
      const n = choix === null || choix === undefined ? null : Number(choix);
      if (n !== null && !(Number.isInteger(n) && n >= 0 && n < ask.items.length)) throw new Error('Choix inconnu.');
      if (n === null && !note) throw new Error('Dis ce que tu veux à la place, pour que l’agent cherche autre chose.');
      reponse = { choix: n, remarque: note || null };
    } else {
      if (typeof accepte !== 'boolean') throw new Error('Valider ou Refaire ?');
      reponse = { accepte, remarque: note || null };
    }
    const done = { ...ask, state: 'repondu', reponse, answeredAt: this.now() };
    this.write(project, done);
    this.emit('update', { projectId, ask: done });
    // delivered: an agent's call was waiting for it; else it must be sent to the agent (ipc asks:answer).
    const waiting = this.waiters.get(id) || [];
    for (const resolve of waiting) resolve(done);
    this.waiters.delete(id);
    return { ...done, delivered: waiting.length > 0 };
  }

  // The answer, or null after ms (the request stays open: the agent may come back with "suite").
  wait(project, id, ms) {
    const ask = this.read(project, id);
    if (!ask) return Promise.resolve(undefined);
    if (ask.state === 'repondu') return Promise.resolve(ask);
    return new Promise((resolve) => {
      const list = this.waiters.get(id) || [];
      let timer = null;
      const done = (value) => { clearTimeout(timer); resolve(value); };
      list.push(done);
      this.waiters.set(id, list);
      timer = setTimeout(() => {
        const left = (this.waiters.get(id) || []).filter((f) => f !== done);
        if (left.length) this.waiters.set(id, left); else this.waiters.delete(id);
        resolve(null);
      }, ms);
    });
  }

  waiting(projectId) {
    return this.list(projectId).filter((a) => a.state === 'attente').length;
  }

  // The oldest answered requests (and their pictures) go past MAX_ASKS.
  prune(project) {
    let all = [];
    try { all = fs.readdirSync(this.folder(project)).filter((f) => f.endsWith('.json')).map((f) => this.read(project, f.slice(0, -5))).filter(Boolean); } catch { return; }
    const old = all.filter((a) => a.state === 'repondu').sort((a, b) => a.createdAt - b.createdAt);
    while (all.length > MAX_ASKS && old.length) {
      const a = old.shift();
      all = all.filter((x) => x.id !== a.id);
      for (const f of fs.readdirSync(this.folder(project))) if (f.startsWith(`${a.id}.`) || f.startsWith(`${a.id}-`)) fs.rmSync(path.join(this.folder(project), f), { force: true });
    }
  }
}

function safePicture(picture, file) {
  try { return fs.existsSync(file) ? picture(file) : null; } catch { return null; }
}

const pages = (ask) => { const all = ask.items.map((it) => it.page).filter(Boolean); return all.length ? ` (${all.join(', ')})` : ''; };

// The answer as the agent reads it.
function answerText(ask) {
  const r = ask.reponse || {};
  const note = r.remarque ? ` Elle dit : « ${r.remarque} »` : '';
  if (ask.kind === 'choisir') {
    if (r.choix === null || r.choix === undefined) return `Aucune proposition ne va pour « ${ask.question} ».${note || ' (sans précision : propose autre chose)'}`;
    const it = ask.items[r.choix];
    return `La personne a CHOISI le n° ${r.choix + 1} : ${it.titre}${it.page || it.image ? ` [${it.page || it.image}]` : ''}.${note} Continue avec celui-là.`;
  }
  if (r.accepte) return `La personne a VALIDÉ : « ${ask.question} ».${note} Applique-le maintenant dans le projet${pages(ask)}, tel qu’elle l’a vu.`;
  return r.remarque ? `La personne veut que tu REFASSES. Elle dit : « ${r.remarque} ». Corrige la proposition${pages(ask)}, puis présente-la à nouveau, sans rien changer dans le projet.` : 'La personne a refusé, sans remarque : demande-lui ce qui ne va pas, ou propose autre chose.';
}

module.exports = { Asks, answerText, MAX_ITEMS };
