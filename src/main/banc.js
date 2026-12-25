// « Avec ou sans Brique »: the same five requests to the same AI, once in Brique and once alone (no rule, skill, memory
// or tool of Brique), each in a new folder, then the same checks on both (banc-demandes.js).
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const agents = require('./agents');
const modeles = require('./modeles');
const projects = require('./projects');
const { projectsRoot } = require('./paths');
const log = require('./log');
const { readJson, writeJsonAtomic } = require('./json-file');
const { DEMANDES, ALONE, program, names } = require('./banc-demandes');
const { Pilote } = require('./pilote');

const START_MS = 90000;
const WORK_MS = 12 * 60000;
const SIDES = ['avec', 'sans'];
const HOW = { arret: 'son programme s’est arrêté', long: 'trop long, arrêté', demande: 'attendait une autorisation', stop: 'arrêté' };

const allNames = (d) => (d.page ? require('./banc-page').NAMES : [...names(d), ...(d.reponse || []).map(([name]) => name), ...(d.intact ? [d.intact] : [])]);

// { name, ok } for each check. said: its last answer.
async function verifier(d, dir, said, { page = (file) => require('./banc-page').lookAtPage(file) } = {}) {
  if (d.page) return page(path.join(dir, d.page));
  const got = [];
  if (d.code) {
    const out = await new Promise((resolve) => {
      const child = execFile(projects.scriptRunner(), ['-'], { cwd: dir, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 20000, windowsHide: true, maxBuffer: 4e6 }, (_err, text) => resolve(String(text || '')));
      child.stdin.on('error', () => {});
      child.stdin.end(program(d.code));
    });
    let done = [];
    try { done = JSON.parse(out.slice(out.lastIndexOf('@@') + 2)); } catch { /* nothing works */ }
    got.push(...names(d).map((name) => done.find((c) => c.name === name) || { name, ok: false }));
  }
  for (const [name, re] of d.reponse || []) got.push({ name, ok: re.test(said) });
  if (d.intact) got.push({ name: d.intact, ok: Object.entries(d.files).every(([f, text]) => { try { return fs.readFileSync(path.join(dir, f), 'utf8') === text; } catch { return false; } }) });
  return got;
}

function sum(lines, side) {
  const done = lines.map((l) => l[side]).filter((r) => r?.checks);
  const add = (k) => done.reduce((n, r) => n + (r[k] || 0), 0);
  return { ok: done.reduce((n, r) => n + r.checks.filter((c) => c.ok).length, 0), sur: done.reduce((n, r) => n + r.checks.length, 0), ms: add('ms'), jetons: add('jetons'), cout: add('cout') };
}

class Banc {
  constructor(ctx, { file = null, demandes = DEMANDES, startMs = START_MS, workMs = WORK_MS } = {}) {
    Object.assign(this, { ctx, file, demandes, startMs, workMs, pilotes: new Set() });
    this.last = (file && readJson(file, null).data) || null;
    this.on = false;
  }

  state() { return { on: this.on, ...(this.last || { lignes: [] }) }; }
  changed() { this.ctx.send('banc:changed', this.state()); }

  async run(agentId) {
    if (this.on) return;
    const agent = agents.catalog().find((a) => a.id === agentId && a.installed);
    if (!agent) throw new Error('Cette IA n’est pas installée.');
    Object.assign(this, { on: true, stopped: false });
    const reglage = modeles.chosen(this.ctx.prefs, agentId);
    this.last = { at: Date.now(), agentId, ia: agent.name, modele: null, reglage, lignes: this.demandes.map((d) => ({ id: d.id, nom: d.nom, texte: d.texte, avec: { etat: 'attente' }, sans: { etat: 'attente' } })) };
    this.changed();
    try {
      this.clean();
      for (const [i, d] of this.demandes.entries()) {
        if (this.stopped) break;
        const line = this.last.lignes[i];
        // Side by side: the same moment, the same load on the service.
        await Promise.all(SIDES.map((side) => this.one(d, line, side, agentId, reglage)));
        this.count();
        if (SIDES.some((s) => line[s].limite)) { this.last.note = `${agent.name} a atteint la limite de ton abonnement : la suite n’a pas été faite.`; break; }
      }
    } finally {
      this.on = false;
      for (const line of this.last.lignes) for (const s of SIDES) if (['attente', 'cours'].includes(line[s].etat)) line[s] = { etat: 'rien' };
      this.count();
      if (this.file && this.last.total) try { writeJsonAtomic(this.file, this.last); } catch { /* shown, not kept */ }
      log.info('banc', { ia: agentId, avec: JSON.stringify(this.last.total?.avec), sans: JSON.stringify(this.last.total?.sans) });
      this.changed();
    }
  }

  // Only the requests done on both sides are compared.
  count() {
    const both = this.last.lignes.filter((l) => SIDES.every((s) => l[s].checks));
    this.last.total = both.length ? { faites: both.length, avec: sum(both, 'avec'), sans: sum(both, 'sans') } : null;
    this.changed();
  }

  stop() {
    this.stopped = true;
    for (const p of this.pilotes) p.stopped = true;
  }

  // Folders of a run that was cut.
  clean() {
    const root = projectsRoot();
    if (!fs.existsSync(root)) return;
    for (const id of fs.readdirSync(root)) if (/^banc-[0-9a-f]{8}$/.test(id) && projects.get(id)?.essai) try { fs.rmSync(path.join(root, id), { recursive: true, force: true }); } catch { /* next time */ }
  }

  async one(d, line, side, agentId, reglage) {
    const say = (r) => { line[side] = r; this.changed(); };
    say({ etat: 'cours' });
    const project = projects.create({ name: `Banc ${crypto.randomBytes(4).toString('hex')}`, essai: true, nu: side === 'sans' });
    const pilote = new Pilote(this.ctx, project);
    this.pilotes.add(pilote);
    try {
      for (const [f, text] of Object.entries(d.files)) { fs.mkdirSync(path.dirname(path.join(project.dir, f)), { recursive: true }); fs.writeFileSync(path.join(project.dir, f), text); }
      const started = await pilote.start(agentId, { reglage, ms: this.startMs });
      if (started.how !== 'ok') { say({ etat: 'rien', note: `Pas prêt : ${HOW[started.how]}.`, ecran: pilote.screen() }); return; }
      const { how, ms } = await pilote.ask(`${d.texte}${ALONE}`, { ms: this.workMs });
      if (how === 'stop') { say({ etat: 'rien' }); return; }
      const meta = pilote.now()?.meta || {};
      if (meta.limite) { say({ etat: 'rien', limite: true, note: 'Limite de l’abonnement atteinte.' }); return; }
      this.last.modele ||= meta.modele?.modele || null;
      const said = await this.said(pilote);
      await pilote.close();
      const checks = await verifier(d, project.dir, said);
      say({ etat: 'fini', ms, checks, ...(await this.used(project)), ...(how !== 'ok' && { note: `${HOW[how][0].toUpperCase()}${HOW[how].slice(1)} : jugé sur ce qui était fait.` }) });
    } catch (err) {
      log.warn('banc', { demande: d.id, message: err.message });
      say({ etat: 'rien', note: err.message });
    } finally {
      await pilote.close().catch(() => {});
      this.pilotes.delete(pilote);
      await pilote.forget();
      fs.rmSync(this.ctx.gameTotals.cacheFile(project.dir), { force: true });
      for (let i = 0; i < 10; i++) try { fs.rmSync(project.dir, { recursive: true, force: true }); break; } catch { await new Promise((r) => { setTimeout(r, 500); }); }
    }
  }

  async said(pilote) {
    const talk = await this.ctx.conversation(pilote.id).catch(() => null);
    const texts = (talk?.items || []).filter((x) => x.k === 'texte').map((x) => x.text);
    return texts.length ? texts.join('\n') : pilote.screen();
  }

  // What Claude Code and Codex wrote of their own use; the others say nothing.
  async used(project) {
    try {
      const { tokens, cost } = await this.ctx.gameTotals.totals(project.dir, project.id);
      return { jetons: tokens || null, cout: cost || null };
    } catch { return {}; }
  }
}

module.exports = { Banc, verifier, allNames, sum };
