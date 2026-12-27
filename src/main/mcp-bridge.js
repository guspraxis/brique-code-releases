// MCP Brique: the tools every agent gets from the app (mcp/brique-mcp.js forwards each call here, on 127.0.0.1 with a
// secret token). etat: the project and its agents; equipe: who does what (equipe.js); memoire: what the AIs know (souvenirs.js); presenter: ask the person
// (asks.js); apercu: see and use the site or the app (yeux.js); web: read and use a site of the Internet (web.js);
// github: send the project (github.js); aide: how the app works (aide.js).
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { answerText } = require('./asks');
const aide = require('./aide');
const depot = require('./depot');
const compte = require('./github-ia');
const { PLAN } = require('./droits');
const { lineOf } = require('./equipe');
const { answer } = require('./mcp/brique-mcp');
const memoire = require('./memoire');
const souvenirs = require('./souvenirs');

const ASK_MAX_S = 160; // Claude Code gives a tool 3 minutes
const MAX_BODY = 4 * 1024 * 1024;

const text = (t, isError = false) => ({ isError, content: [{ type: 'text', text: t }] });

class McpBridge {
  // file: where the port and token are written. notify(ask, project): the desktop notification.
  // agentName(projectId, tag): « Claude Code #2 » for the tag the agent's MCP copy sends (BRIQUE_TAG), else null.
  // agentIn(project, folder): the tag of the AI that works alone in that folder.
  constructor({ projects, asks = null, equipe = null, github = null, notify = null, notifyGithub = null, confier = null, agentName = null, avis = null, agentIn = null, agentDir = null, terminalOf = null, refuses = null, services = null, cles = null, yeux = null, web = null, droits = null, direct = null, said = null, onMemory = null, file, log = null }) {
    Object.assign(this, { projects, asks, equipe, github, notify, notifyGithub, confier, agentName, avis, agentIn, agentDir, terminalOf, refuses, services, cles, yeux, web, droits, direct, said, onMemory, file, log });
    this.githubDone = new Map(); // project id -> what came of the last github request
    this.afterWork = new Map(); // `${project id}/${tag}` -> what to send once that agent's copy is in the project
    this.githubWait = 150 * 1000;
    this.server = null;
    this.port = 0;
    this.token = crypto.randomBytes(24).toString('hex');
  }

  start() {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => this.handle(req, res));
      server.once('error', (err) => { this.log?.warn('mcp-brique', { message: err.message }); resolve(0); });
      server.listen(0, '127.0.0.1', () => {
        this.server = server;
        this.port = server.address().port;
        process.env.BRIQUE_PONT_PORT = String(this.port); // projects.js liveHooks
        this.write();
        resolve(this.port);
      });
    });
  }

  // services: the names of the connected ones, so that an AI without any does not get the tool « outils » (brique-mcp.js).
  write() {
    if (!this.port) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ port: this.port, token: this.token, pid: process.pid, services: this.services?.names() || [] }));
    } catch (err) { this.log?.warn('mcp-brique', { message: `pont-mcp.json : ${err.message}` }); }
  }

  stop() {
    if (this.server) { this.server.close(); this.server = null; }
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (saved.token === this.token) fs.rmSync(this.file, { force: true });
    } catch { /* already gone */ }
  }

  handle(req, res) {
    const reply = (code, data) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    const m = /^\/(?:outil\/([a-z_]+)|direct|mcp\/([\w-]+))$/.exec(req.url || '');
    const given = Buffer.from(String(req.headers['x-brique-pont'] || ''));
    const expected = Buffer.from(String(this.token || ''));
    const tokenOk = given.length === expected.length && expected.length > 0 && crypto.timingSafeEqual(given, expected);
    // Claude Code asks for a stream of news: none here.
    if (tokenOk && m?.[2] && req.method !== 'POST') { reply(405, {}); return; }
    if (req.method !== 'POST' || req.headers.origin || !tokenOk || !m) {
      reply(403, { error: 'refusé' });
      return;
    }
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) req.destroy(); else chunks.push(c); });
    req.on('end', async () => {
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { reply(400, { error: 'JSON' }); return; }
      if (m[2]) { this.mcp(m[2], String(req.headers['x-brique-agent'] || ''), body || {}, res); return; }
      if (!m[1]) { this.live(String(req.headers['x-brique-terminal'] || ''), body, res); return; }
      if (!body.agent && body.dossier) try { body.agent = this.agentIn?.(this.projects.get(String(body.jeu || '')), String(body.dossier)); } catch { /* unknown */ }
      try { reply(200, this.withNews(await this.call(m[1], body), body)); } catch (err) { reply(200, text(err.message, true)); }
    });
  }

  // MCP over HTTP, for Claude Code. A call may wait for the person: the answer is a stream, opened at once and kept awake.
  async mcp(jeu, tag, body, res) {
    if (body.id === undefined || body.id === null) { res.writeHead(202); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(': ok\n\n');
    const awake = setInterval(() => res.write(': ok\n\n'), 20000);
    const agent = /^[a-z]+-\d+$/.test(tag) ? tag : null;
    const said = await answer(body, {
      services: this.services?.names() || [],
      call: async (tool, args) => { try { return this.withNews(await this.call(tool, { jeu, agent, args }), { jeu, agent }); } catch (err) { return text(err.message, true); } },
    });
    clearInterval(awake);
    if (!res.destroyed) res.end(`event: message\ndata: ${JSON.stringify(said)}\n\n`);
  }

  // A hook of an AI's CLI (direct.js): it waits here as long as the person has not answered.
  live(id, body, res) {
    const done = (output) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(200, output ? { 'Content-Type': 'application/json; charset=utf-8' } : {});
      res.end(output ? JSON.stringify(output) : '');
    };
    if (!this.direct || !id) { done(null); return; }
    let left = () => {};
    res.on('close', () => { if (!res.writableEnded) left(); });
    left = this.direct.hook(id, body || {}, done);
  }

  // « Claude Code #2 » for the tag an agent's MCP copy sends (BRIQUE_TAG); the tag itself when Brique does not know it.
  nameOf(projectId, tag) {
    if (!tag) return null;
    try { return this.agentName?.(projectId, String(tag)) || String(tag).slice(0, 40); } catch { return String(tag).slice(0, 40); }
  }

  // The messages that wait for this AI go with any answer.
  withNews(answer, { jeu, agent } = {}) {
    if (this.cles) answer = { ...answer, content: answer.content.map((c) => (c.type === 'text' ? { ...c, text: this.cles.hide(c.text) } : c)) };
    let news = [];
    try { news = this.equipe?.news(String(jeu || ''), agent) || []; } catch { /* the answer alone */ }
    memoire.measure(jeu, answer, news);
    return news.length ? { ...answer, content: [...answer.content, { type: 'text', text: news.join('\n') }] } : answer;
  }

  // One tool call: { jeu: project id, agent: the agent's tag, args }. Answers MCP content.
  async call(tool, { jeu, agent: tag = null, args = {} } = {}) {
    const project = this.projects.get(String(jeu || ''));
    if (!project) throw new Error('Brique ne trouve pas ce projet : lance l’agent depuis Brique, dans le dossier du projet.');
    tag = tag ? String(tag).slice(0, 40) : null;
    const agent = this.nameOf(project.id, tag);
    const no = this.refuses?.(project.id, tag, tool, args);
    if (no) return text(no);
    if (tool === 'etat') return text(`Projet « ${project.name} » (${project.dir}).\n\n${this.equipe ? this.equipe.boardText(project.id) : ''}`.trim());
    if (tool === 'equipe') {
      const res = await this.equipeTool(project, args, tag, agent);
      return text(res.text, !res.ok);
    }
    if (tool === 'memoire' && ['retenir', 'modifier', 'archiver'].includes(args.action) && this.droits?.(project.id, tag) === 'plan') return text(PLAN, true);
    if (tool === 'memoire') return text(this.memoireTool(project, args));
    if (tool === 'presenter') {
      const res = await this.presenter(project, args, agent, tag);
      return text(res.text, !res.ok);
    }
    if (tool === 'github') {
      const res = await this.githubTool(project, args, tag, agent);
      return text(res.text, !res.ok);
    }
    if (tool === 'apercu') return this.apercuTool(project, args, tag);
    if (tool === 'web') {
      if (!this.web) throw new Error('Internet n’est pas prêt dans Brique.');
      if (this.projects.untrustedImport?.(project)) throw new Error('Ce projet vient d’une autre personne : pas d’Internet avant qu’elle ait cliqué « J’ai regardé ce projet ».');
      return this.seen(await this.web.use({ id: `${project.id}/${tag}`, projectId: project.id }, args, this.terminalOf?.(project.id, tag) || null));
    }
    if (tool === 'cles') {
      const res = await this.clesTool(project, args, tag, agent);
      return text(res.text, !res.ok);
    }
    if (tool === 'outils') {
      if (this.projects.untrustedImport?.(project)) throw new Error('Ce projet vient d’une autre personne : pas de service avant qu’elle ait cliqué « J’ai regardé ce projet ».');
      return this.services.tool(project, args, { tag, agent, alone: Boolean(this.refuses?.(project.id, tag, 'equipe')) });
    }
    if (tool === 'aide') return text(aide.aideText(args.question));
    throw new Error(`Outil inconnu : ${tool}`);
  }

  // An AI in its own copy tests that copy; the others share the site the person sees in « Aperçu ».
  async apercuTool(project, args, tag) {
    if (!this.yeux) throw new Error('L’aperçu n’est pas prêt dans Brique.');
    if (this.projects.untrustedImport?.(project)) throw new Error('Ce projet vient d’une autre personne : Brique ne le lance pas avant qu’elle ait cliqué « J’ai regardé ce projet ».');
    const own = this.agentDir?.(project, tag);
    const place = own ? { id: `${project.id}/${tag}`, dir: own, projectId: project.id } : { id: project.id, dir: project.dir, projectId: project.id };
    return this.seen(await this.yeux.use(place, args, this.terminalOf?.(project.id, tag) || null));
  }

  seen(res) {
    const answer = text(res.text, res.failed);
    if (res.jpeg) answer.content.push({ type: 'image', data: res.jpeg.toString('base64'), mimeType: 'image/jpeg' });
    return answer;
  }

  // The person's API keys: their names, never their value (cles.js).
  async clesTool(project, args = {}, tag = null, agent = null) {
    if (!this.cles) return { ok: false, text: 'Les clés ne sont pas prêtes dans Brique.' };
    if (this.projects.untrustedImport?.(project)) return { ok: false, text: 'Ce projet vient d’une autre personne : pas de clé avant qu’elle ait cliqué « J’ai regardé ce projet ».' };
    try {
      if (args.action === 'demander') {
        const said = await this.cles.ask({ projectId: project.id, project: project.name, agent, nom: args.service, variable: args.nom, pourquoi: args.pourquoi, page: args.page, hotes: args.hote ? [args.hote] : [], entete: args.entete });
        if (said === false) return { ok: true, text: 'La personne ne veut pas donner cette clé. Ne redemande pas : continue sans, et dis-lui ce qui ne marchera pas.' };
        if (said === null) return { ok: true, text: 'La fenêtre est ouverte, elle n’a pas encore répondu. Continue ce qui n’en dépend pas, puis regarde avec "voir".' };
        return { ok: true, text: 'La clé est là. Le programme la reçoit au prochain lancement : outil apercu, première étape « relancer ».' };
      }
      if (args.action === 'appeler') {
        const looks = /^(GET|HEAD)$/i.test(args.methode || 'GET');
        const droits = this.droits?.(project.id, tag);
        if (!looks && droits === 'plan') return { ok: false, text: PLAN };
        if (!looks && droits === 'demander' && !(await this.githubAsk({ projectId: project.id, project: project.name, agent, titre: 'Essayer ce service ?', texte: `Envoyer une requête à ${String(args.url).slice(0, 200)} avec ta clé ${args.nom}.`, detail: JSON.stringify(args.corps ?? '', null, 2).slice(0, 2000) }))) return { ok: true, text: 'La personne a refusé. Ne redemande pas.' };
        return await this.cles.call(project.id, this.agentDir?.(project, tag) || project.dir, args);
      }
      const mine = this.cles.all().filter((k) => k.projets.includes(project.id));
      const rest = this.cles.all().filter((k) => !mine.some((m) => m.variable === k.variable));
      return { ok: true, text: [mine.length ? `Dans ce projet : ${mine.map((k) => `${k.variable} (${k.name}${k.hosts.length ? `, ${k.hosts.join(', ')}` : ''})`).join(' ; ')}.` : 'Pas encore de clé dans ce projet.',
        rest.length ? `La personne en a d’autres, à demander : ${[...new Set(rest.map((k) => k.variable))].join(', ')}.` : ''].filter(Boolean).join('\n') };
    } catch (err) { return { ok: false, text: this.cles.hide(`ERREUR : ${err.message}`) }; }
  }

  memoireTool(project, args = {}) {
    if (args.action === 'retenir') {
      const { fiche, deja, id } = memoire.retenir(project, args);
      this.onMemory?.(project);
      return (deja ? `Déjà noté dans ${fiche}.md.` : `Noté dans memoire-ia/${fiche}.md.`) + ` #${id}`;
    }
    const { dir } = project;
    if (args.action === 'modifier' || args.action === 'archiver') {
      memoire.changeCard(project, args);
      this.onMemory?.(project);
      return `Fiche #${args.id} ${args.action === 'modifier' ? 'modifiée' : 'archivée'}.`;
    }
    if (args.action === 'reprise') return project.importedAt ? 'Projet importé : consulte le plan avec la personne.' : memoire.resume(project);
    const warn = (it) => require('./catalogue').stale(dir, it).length ? '⚠ Fichier modifié, à vérifier. ' : '';
    const { clean } = souvenirs;
    if (args.action === 'lire') {
      const it = souvenirs.indexOf(dir).items.find((x) => x.id === args.id && !x.archived);
      if (!it) return 'Fiche introuvable.';
      return warn(it) + clean(`#${it.id} · révision ${it.revision} · ${it.label || it.module} · ${it.kind} · ${it.tags.join(', ')} · ${it.files.join(', ')}`, 350)
        + '\n' + souvenirs.told(it, 900);
    }
    const filter = { module: args.module, tag: args.etiquette, file: args.fichier, kind: args.genre, archived: false };
    const catalog = args.action === 'catalogue';
    const browse = catalog && !args.quoi && !Object.values(filter).some(Boolean);
    const start = catalog ? Math.max(0, Math.trunc(Number(args.debut) || 0)) : 0;
    const hits = browse ? souvenirs.indexOf(dir).items.filter((it) => !it.archived && it.from !== 'fait')
      : souvenirs.search(dir, args.quoi, { max: catalog ? start + 9 : 4, filter });
    const page = hits.slice(start, start + (catalog ? 8 : 4));
    if (!page.length) return 'Rien là-dessus dans la mémoire.';
    const lines = page.map((it) => `${warn(it)}#${it.id} ${catalog ? clean(it.module, 32) + ' · ' + clean(it.label || it.text, 56) : souvenirs.told(it, 240)}`);
    if (catalog && hits.length > start + 8) lines.push(`Suite : debut=${start + 8}`);
    return 'Notes à vérifier dans le code :\n' + lines.join('\n');
  }

  // --- equipe: who does what among the project's agents (equipe.js), in the shared plan ---
  async equipeTool(project, args = {}, tag = null, agent = null) {
    if (!this.equipe) return { ok: false, text: 'L’équipe n’est pas prête dans Brique.' };
    const { equipe } = this;
    const board = () => equipe.boardText(project.id);
    try {
      if (args.action === 'prendre') {
        if (!args.quoi) return { ok: false, text: `Mets dans "quoi" l’étape ou ce que tu fais, et tes fichiers dans "cibles".\n${board()}` };
        const r = equipe.prendre(project.id, tag, agent || tag, { quoi: args.quoi, cibles: args.cibles });
        if (!r.ok) return { ok: true, text: `PAS PRIS. ${r.pourquoi}${r.libres.length ? ` Étapes libres : ${r.libres.join(' ; ')}.` : ''}` };
        const lines = [`Pris : ${r.part.quoi}${r.part.cibles.length ? ` [${r.part.cibles.join(', ')}]` : ''}. C’est noté dans le plan. À la fin : action "finir".`];
        if (r.fini) lines.push(`Fini quand : ${r.fini}. Vérifie-le vraiment avant "finir".`);
        if (r.liens) lines.push(`À savoir : ${r.liens}. Garde les noms et les formats que l’autre utilise.`);
        const others = equipe.board(project.id).agents.filter((a) => a.tag !== tag && a.part);
        if (others.length) lines.push('Les autres :', ...others.map(lineOf));
        return { ok: true, text: lines.join('\n') };
      }
      if (args.action === 'confier') return { ok: true, text: await this.confier(project, tag, args) };
      if (args.action === 'finir') {
        const done = equipe.finir(project.id, tag, { note: args.quoi });
        this.said?.(project, tag, args.quoi);
        if (!done) return { ok: true, text: 'Tu n’avais rien pris : rien à finir.' };
        if (done.preuve) return { ok: false, text: `Pas encore coché. Cette étape est finie quand : ${done.preuve}. Vérifie-le, puis redis "finir" avec dans "quoi" ce que tu as essayé et ce que ça a donné.` };
        return { ok: true, text: done.attend ? `« ${done.part.quoi} » : noté prêt. Brique le cochera quand ton travail sera dans le projet.` : `« ${done.part.quoi} » : coché dans le plan.` };
      }
      if (args.action === 'rendre') return { ok: true, text: equipe.rendre(project.id, tag) ? 'Rendu : une autre IA peut le prendre.' : 'Tu n’avais rien pris.' };
      if (args.action === 'dire') {
        const { to, deja } = equipe.dire(project.id, tag, { texte: args.quoi, a: args.a });
        return { ok: true, text: deja ? 'Déjà dit.' : `${to.join(', ')} le lira à sa prochaine action. N’attends pas de réponse, continue.` };
      }
      if (args.action === 'avis') {
        if (!this.avis) return { ok: false, text: 'Pas d’avis possible ici : décide toi-même.' };
        const { by, text: said } = await this.avis(project, tag, args.quoi);
        return { ok: true, text: `Avis de ${by} (tu restes libre de ton choix) : ${said}` };
      }
      return { ok: true, text: board() };
    } catch (err) {
      return { ok: false, text: `ERREUR : ${err.message}` };
    }
  }

  // --- github: the person's account. Reading is free. Writing asks once, for every AI and every private repository, and once
  // for each public one; what cannot be undone or makes something public asks each time (github-ia.js). ---
  async githubTool(project, args = {}, tag = null, agent = null) {
    if (!this.github) return { ok: false, text: 'GitHub n’est pas prêt dans Brique.' };
    if (['creer', 'envoyer', 'ecrire'].includes(args.action) && this.droits?.(project.id, tag) === 'plan') return { ok: false, text: PLAN };
    const { queue, github, accords } = this.github;
    try {
      if (args.action === 'lire' || args.action === 'ecrire') return await this.githubCompte(project, args, agent);
      const { g, online, login } = await queue(project.id, async (p) => {
        const info = await depot.info(p.dir);
        return { g: info, login: (await github.account())?.login, online: info.remote ? await github.online(p.dir) : null };
      });
      const where = online ? `${online.name} (${online.private ? 'privé' : 'PUBLIC'})` : g.page || (g.remote ? 'son dépôt' : null);
      if (!['creer', 'envoyer'].includes(args.action)) {
        const last = this.githubDone.get(project.id);
        const waiting = accords.list().some((a) => a.projectId === project.id);
        return { ok: true, text: [login ? `Compte : ${login}.` : 'La personne n’est pas connectée à GitHub.', where ? `Dépôt : ${where}${g.page ? ` ${g.page}` : ''}.` : 'Pas encore de dépôt en ligne.',
          g.git ? `${g.total} fichier(s) changé(s), ${g.remote ? g.ahead : g.commits} commit(s) à envoyer.` : '', waiting ? 'Une demande attend la réponse de la personne.' : last ? `Dernière demande : ${last}` : ''].filter(Boolean).join('\n') };
      }
      if (!login && !g.remote) return { ok: false, text: 'La personne n’est pas connectée à GitHub : dis-lui de cliquer « GitHub » en haut du projet, puis « Se connecter », et réessaie.' };
      const copy = Boolean(this.agentDir?.(project, tag));
      if (g.git && !g.total && g.remote && !g.ahead && !copy) return { ok: true, text: `Tout est déjà en ligne : ${g.page || where}.` };
      const isPublic = Boolean(where && online?.private !== true);
      const slug = isPublic ? String(online?.name || g.page || 'inconnu').replace('https://github.com/', '') : null;
      const texte = `${where ? `Envoyer ce projet dans ${where}` : 'Créer un dépôt privé sur GitHub et y envoyer ce projet'}.`;
      const yes = this.mayWrite({ projectId: project.id, project: project.name, agent, texte }, slug);
      this.githubDone.delete(project.id);
      const job = yes.then(async (ok) => {
        if (!ok) return { ok: true, text: 'La personne a refusé. Ne redemande pas.' };
        const message = String(args.message || '').trim().slice(0, 200);
        // An agent in its own copy: sent once its work is in the project (workDone).
        if (copy) {
          this.afterWork.set(`${project.id}/${tag}`, { message });
          return { ok: true, text: 'C’est accepté. Finis ta demande : dès que ton travail est ajouté au projet, Brique l’envoie et montre le lien à la personne.' };
        }
        return this.githubSend(project, message);
      }).catch((err) => ({ ok: false, text: `ERREUR : ${err.message}` }))
        .then((res) => { this.githubDone.set(project.id, res.text); return res; });
      return await this.githubLate(job);
    } catch (err) { return { ok: false, text: `ERREUR : ${err.message}` }; }
  }

  // One yes, kept for good. slug: the public repository it is about, null for the private ones.
  async mayWrite(asked, slug) {
    const { accepte, accepter } = this.github;
    if (accepte?.(slug)) return true;
    const ok = await this.githubAsk({ ...asked, unefois: slug ? `Un seul oui : ensuite, tes IA écrivent dans ${slug} sans te redemander.` : 'Un seul oui : ensuite, tes IA écrivent dans tes dépôts privés sans te redemander.' });
    if (ok) accepter?.(slug);
    return ok;
  }

  // Sends the project; the person sees the link, or why it did not go.
  async githubSend(project, message) {
    const { queue, suggest, send, done } = this.github;
    try {
      const { created, secrets, page } = await queue(project.id, async (p) => {
        const r = await send(p, message || await suggest(p));
        return { ...r, page: (await depot.info(p.dir)).page };
      });
      const text = `${created ? 'Dépôt privé créé et projet envoyé' : 'Projet envoyé'}${secrets.length ? `. Gardé sur le PC, car ça ressemble à une clé : ${secrets.join(', ')}` : ''}.`;
      done?.({ projectId: project.id, ok: true, text, page });
      return { ok: true, text: `${text} Lien : ${page || 'inconnu'}` };
    } catch (err) {
      done?.({ projectId: project.id, ok: false, text: err.message });
      return { ok: false, text: `ERREUR, rien n’est parti : ${err.message}` };
    }
  }

  // The work of an agent's copy went into the project, or not: what it wanted to send leaves now.
  async workDone(project, tag, added) {
    const key = `${project.id}/${tag}`;
    const want = this.afterWork.get(key);
    if (!want) return;
    this.afterWork.delete(key);
    if (added) this.githubDone.set(project.id, (await this.githubSend(project, want.message)).text);
    else this.github.done?.({ projectId: project.id, ok: false, text: 'Pas envoyé : ce travail attend encore dans « À valider ».' });
  }

  githubAsk(asked) {
    const yes = this.github.accords.ask(asked);
    try { this.notifyGithub?.(`${asked.agent || 'Une IA'} attend ton accord pour GitHub.`); } catch { /* the window shows it */ }
    return yes;
  }

  // Anything else on the account: any repository, tickets, merge requests… (github-ia.js).
  async githubCompte(project, args, agent) {
    const { github, trusted, done } = this.github;
    trusted(project.id);
    if (!(await github.account())) return { ok: false, text: 'La personne n’est pas connectée à GitHub : dis-lui d’aller dans Connexions › GitHub › Se connecter, puis réessaie.' };
    if (args.action === 'lire') return { ok: true, text: await compte.lire(github, args.chemin) };
    const plan = compte.plan(args);
    const asked = { projectId: project.id, project: project.name, agent, texte: plan.texte, detail: compte.detail(plan) };
    const yes = plan.always ? this.githubAsk(asked) : this.mayWrite(asked, await compte.place(github, plan) === 'public' ? plan.repo : null);
    this.githubDone.delete(project.id);
    const job = yes.then(async (ok) => {
      if (!ok) return { ok: true, text: 'La personne a refusé. Ne redemande pas.' };
      const said = await compte.ecrire(github, plan);
      done?.({ projectId: project.id, ok: true, text: `Fait sur GitHub : ${plan.texte}`, page: plan.repo ? `https://github.com/${plan.repo}` : null });
      return { ok: true, text: `Fait. ${plan.texte}\n${said}` };
    }).catch((err) => { done?.({ projectId: project.id, ok: false, text: err.message }); return { ok: false, text: `ERREUR : ${err.message}` }; })
      .then((res) => { this.githubDone.set(project.id, res.text.slice(0, 1000)); return res; });
    return this.githubLate(job);
  }

  async githubLate(job) {
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, this.githubWait, { ok: true, text: 'Pas encore fini : la personne n’a pas répondu, ou l’envoi est en cours. Continue le reste, et regarde plus tard avec "etat".' }); });
    return Promise.race([job, late]).finally(() => clearTimeout(timer));
  }

  // --- presenter: show the person what was made, wait for Accepter / Refaire / Choisir (asks.js) ---
  async presenter(project, args = {}, agent = null, agentTag = null) {
    if (!this.asks) return { ok: false, text: 'Brique ne peut pas montrer de demande ici.' };
    if (project.essai) return { ok: true, text: 'Personne n’est là pour répondre : choisis toi-même, et fais-le directement.' };
    const seconds = Math.max(10, Math.min(ASK_MAX_S, Number(args.attendre) || 150));
    let ask;
    if (args.suite) {
      ask = this.asks.read(project, String(args.suite));
      if (!ask) return { ok: false, text: `La demande ${args.suite} n’existe plus.` };
    } else {
      try {
        ask = this.asks.create(project, { question: args.question, elements: args.elements, choisir: Boolean(args.choisir), agent, agentTag, from: this.agentDir?.(project, agentTag) });
      } catch (err) { return { ok: false, text: `ERREUR : ${err.message}` }; }
      try { this.notify?.(ask, project); } catch { /* the page shows it anyway */ }
    }
    const done = await this.asks.wait(project, ask.id, seconds * 1000);
    if (!done) return { ok: true, text: `Pas encore de réponse (demande ${ask.id}). Continue ce qui n’en dépend pas, puis rappelle presenter avec "suite": "${ask.id}".` };
    return { ok: true, text: answerText(done) };
  }
}

module.exports = { McpBridge };
