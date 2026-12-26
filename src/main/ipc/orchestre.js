// « Orchestrateur » (../orchestre.js): the helpers of an AI that leads, from its request to their reports.
const agents = require('../agents');
const projects = require('../projects');
const records = require('../agent-records');
const modeles = require('../modeles');
const log = require('../log');
const orchestre = require('../orchestre');
const { usage } = require('../limites');
const { tagOf } = require('../app-helpers');
const { normalize, MAX_HELPERS } = require('../team');

const SHAKY_MS = 30 * 60 * 1000;
const REST_MS = 1500;

const leads = (meta) => Boolean(meta?.reglage?.orchestre && !meta.teamName && !meta.seul);
// The model and the effort it is really started with.
const real = (ctx, agentId, reglage) => orchestre.real(agentId, reglage, modeles.clean(reglage).orchestre ? ctx.modeles?.list(agentId) : null);
const nameOf = (c) => c.nom || agents.byId(c.agentId)?.name || c.agentId;

function choices(ctx, project, taille, now = usage()) {
  const { relays } = require('./terminals');
  return orchestre.choices(taille, {
    ready: relays(ctx, project, null), lists: (id) => ctx.modeles.list(id), pins: ctx.prefs.get('orchestre') || {},
    live: project ? ctx.agentSessions(project.id).filter((s) => s.meta.taille && ctx.awaitingReport.has(s.id)).map((s) => s.meta.agentId) : [],
    used: (id) => Math.max(now[id]?.five?.used || 0, now[id]?.week?.used || 0),
    shaky: (id) => Date.now() - (ctx.failed?.get(id) || 0) < SHAKY_MS,
  });
}

// What the chief is told with each request of the person.
function chiefSaid(ctx, meta) {
  const project = leads(meta) && projects.get(meta.projectId);
  if (!project || project.nu) return '';
  try {
    const now = usage();
    return orchestre.said(Object.fromEntries(orchestre.TAILLES.map((t) => { const [first] = choices(ctx, project, t, now); return [t, first && nameOf(first)]; })));
  } catch (err) { log.warn('orchestre', { message: err.message }); return ''; }
}

// assign, inTurn, paused, going: the team's own (terminals.js).
function register(ctx, { assign, inTurn, paused, going }) {
  const { handle, tellAgent } = ctx;
  const { startAgent, closeAgent, keysFor, shortOfMemory, roomForAgent } = require('./terminals');
  const snap = (id) => ctx.terminals.snapshot(id, { buffer: false });
  const idle = (s) => s.status === 'ready' && !ctx.awaitingReport.has(s.id) && !ctx.assemblage.holds(s.id);
  const changed = (id) => ctx.send('term:meta', { id, meta: snap(id).meta });
  // Their reports go together to a chief that leads.
  ctx.rapports = new orchestre.Rapports({
    open: (projectId, chief) => {
      const left = ctx.agentSessions(projectId).filter((s) => s.meta.chef === chief && !idle(s)).map((s) => `« ${s.meta.teamName} »`);
      return left.length || !going(projectId) ? left : ['une aide qui démarre'];
    },
    tell: tellAgent,
  });
  ctx.tellReport = (projectId, chief, text, opts) => {
    if (leads(ctx.agentSessions(projectId).find((s) => tagOf(s.meta) === chief)?.meta)) ctx.rapports.add(projectId, chief, text, opts); else tellAgent(projectId, chief, text);
  };
  const helpersOf = (meta) => ctx.agentSessions(meta.projectId).filter((s) => s.meta.taille && s.meta.chef === tagOf(meta));
  const waits = (meta) => going(meta.projectId) || ctx.rapports.waits(meta.projectId, tagOf(meta));

  // Never asked yet: without its list, an AI would work with the model of the account.
  async function learn(project) {
    const { relays } = require('./terminals');
    const asked = relays(ctx, project, null).filter((id) => !ctx.modeles.list(id).modeles.length).map((id) => ctx.modeles.refresh(id));
    if (asked.length) await Promise.race([Promise.all(asked), new Promise((done) => { setTimeout(done, 8000); })]);
  }

  async function start(chief, request, projectId) {
    await learn(projects.get(projectId));
    const all = choices(ctx, projects.get(projectId), request.taille);
    const wanted = request.agent === 'auto' ? all : all.filter((c) => c.agentId === request.agent);
    if (!wanted.length) throw new Error(request.agent === 'auto' ? 'Aucune IA n’est prête : fais-le toi-même.' : `${agents.byId(request.agent)?.name || request.agent} n’est pas prête ici. Enlève "ia" : Brique en prend une autre.`);
    if (shortOfMemory(ctx)) await roomForAgent(ctx, projectId);
    let failed = null;
    for (const c of wanted) {
      if (paused(projectId)) return null;
      const signed = process.env.BRIQUE_FAKE_AGENT || c.agentId === chief.meta.agentId || keysFor(ctx, c.agentId).ANTHROPIC_API_KEY;
      if (!signed && (await agents.loginInfo(c.agentId).catch(() => null))?.ok === false) continue;
      try {
        const { id } = await startAgent(ctx, { projectId, agentId: c.agentId, team: request.nom, reglage: c, droits: chief.meta.droits });
        const { meta } = snap(id);
        const aide = { taille: request.taille, modeleNom: nameOf(c), chef: tagOf(chief.meta) };
        Object.assign(meta, aide);
        records.patch(projects, projectId, meta.slot, aide);
        return id;
      } catch (err) {
        failed = err;
        ctx.failed.set(c.agentId, Date.now());
        log.warn('orchestre', { ia: c.agentId, message: err.message });
      }
    }
    throw failed || new Error('Aucune IA n’est connectée : fais-le toi-même.');
  }

  // The size picks the model, among the AIs that can work now. Gives what the chief is told.
  async function give({ projectId, request, chief }) {
    const helpers = () => ctx.agentSessions(projectId).filter((s) => s.meta.teamName);
    let known = helpers().find((s) => s.meta.teamName === request.nom) || null;
    // At its limit: another AI does it.
    const stuck = known && ctx.limites.limited(known.meta.agentId);
    if (known && !stuck && !idle(known)) throw new Error(`« ${request.nom} » travaille encore. Attends son rapport, ou prends un autre nom.`);
    if (known && (stuck || known.meta.taille !== request.taille)) { await closeAgent(ctx, known.id); known = null; }
    if (!known && helpers().length >= MAX_HELPERS) {
      const done = helpers().find(idle);
      if (!done) throw new Error(`Déjà ${MAX_HELPERS} aides au travail : attends un rapport avant d’en confier plus.`);
      await closeAgent(ctx, done.id);
    }
    const helperId = known?.id || await start(chief, request, projectId);
    if (!helperId) return 'La personne a mis la session en pause.';
    const { meta } = snap(helperId);
    assign({ projectId, helperId, request, chief, reused: Boolean(known) });
    return `Confié : « ${request.nom} » à ${meta.modeleNom} (${meta.name} #${meta.number}). Son rapport viendra tout seul : confie le reste, puis termine ton tour.`;
  }

  // The MCP tool « equipe », action « confier ».
  async function confier(project, tag, args) {
    const chief = ctx.sessionFor(project.id, tag);
    if (!chief || chief.meta.teamName) throw new Error('Seul le chef confie une tâche. Fais la tienne, puis écris ton rapport.');
    if (!leads(chief.meta)) throw new Error('La personne n’a pas choisi « Orchestrateur » : fais-le toi-même.');
    if (chief.meta.droits === 'plan') throw new Error('Mode Plan : propose d’abord le plan. Tu confieras quand la personne aura dit oui.');
    if (!args.taille) throw new Error('Il manque "taille" : petite, moyenne, grosse ou enorme.');
    const zone = (Array.isArray(args.cibles) ? args.cibles : []).join(', ');
    return inTurn({ projectId: project.id, request: normalize({ nom: args.nom, fiches: args.fiches, tache: args.quoi, taille: args.taille, agent: args.ia, zone }), chief: tagOf(chief.meta) });
  }

  // Its last turn left nothing to do: its helpers are closed, their work is in the project.
  function over(id) {
    if (snap(id)?.meta?.projectId && helpersOf(snap(id).meta).length) setTimeout(() => finish(id), REST_MS);
  }
  function finish(id) {
    const chief = snap(id);
    if (chief?.status !== 'ready') return;
    const mine = helpersOf(chief.meta);
    if (!waits(chief.meta) && !ctx.delivery.pending(id) && mine.every(idle)) for (const s of mine) closeAgent(ctx, s.id);
  }

  // An AI goes on as another program (another tag): a chief keeps its helpers, a helper its chief.
  function moved(from, to) {
    if (from.taille && !to.taille) Object.assign(to, { taille: from.taille, chef: from.chef, modeleNom: to.name });
    for (const s of helpersOf(from)) {
      s.meta.chef = tagOf(to);
      const owes = ctx.awaitingReport.get(s.id);
      if (owes) owes.chief = s.meta.chef;
      changed(s.id);
    }
  }

  // A turn that ends while its helpers work is not the end.
  const atWork = (meta) => Boolean(meta?.taille || (leads(meta) && (waits(meta) || !helpersOf(meta).every(idle))));

  // « Qui fait quoi »: the model of each size, automatic or fixed by the person.
  handle('orchestre:etat', () => {
    const { relays } = require('./terminals');
    const ready = relays(ctx, null, null);
    const pins = ctx.prefs.get('orchestre') || {};
    const lists = (id) => ctx.modeles.list(id);
    return {
      tailles: orchestre.TAILLES.map((id) => ({ id, choix: pins[id] || null, auto: orchestre.choices(id, { ready, lists })[0] || null })),
      ias: ready.map((id) => ({ id, nom: agents.byId(id).name, modeles: lists(id).modeles.map((m) => ({ id: m.id, nom: m.nom })), chef: orchestre.forSize(id, 'grosse', lists(id)) })),
    };
  });
  handle('orchestre:choisir', (taille, choix) => {
    if (!orchestre.TAILLES.includes(taille)) throw new Error('Taille inconnue.');
    const pins = { ...(ctx.prefs.get('orchestre') || {}) };
    const { modele } = modeles.clean(choix);
    if (modele && agents.byId(choix.agentId)) pins[taille] = { agentId: choix.agentId, modele }; else delete pins[taille];
    ctx.prefs.set('orchestre', pins);
    return pins;
  });

  ctx.chef = { give, confier, over, moved, atWork, said: (meta) => chiefSaid(ctx, meta) };
}

module.exports = { register, leads, real, chiefSaid };
