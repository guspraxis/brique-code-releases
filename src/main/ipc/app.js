// The app itself: version, first-launch checklist, links, preferences, clipboard, voice (dictation, Whisper) and
// Brique's log.
const path = require('path');
const { app, shell, clipboard } = require('electron');
const { projectsRoot, findOnPath } = require('../paths');
const projects = require('../projects');
const log = require('../log');
const { openPage } = require('../ouvrir');
const modeles = require('../modeles');

function register(ctx) {
  const { handle, prefs } = ctx;

  handle('app:info', () => ({ version: app.getVersion(), projectsRoot: projectsRoot(), platform: process.platform }));
  // « Copier le journal » (Réglages): Brique's log and the end of the MCP logs of the Claude agents of the game the
  // asking page shows, as one text to paste to whoever helps. The page says which game: the PC window
  // and a tablet may each show another one. Keys and tokens are masked (log.js).
  handle('app:log', (projectId) => log.report({ version: app.getVersion(), game: typeof projectId === 'string' && projectId ? projects.get(projectId) : null }));
  handle('app:openLogs', async () => {
    const error = await shell.openPath(log.folder());
    if (error) throw new Error(`Le dossier du journal ne s’ouvre pas : ${error}`);
    return true;
  });
  // First-launch checklist: small facts the window cannot find alone.
  handle('setup:facts', async () => ({
    node: Boolean(findOnPath('node')),
    prereqs: require('../prereqs').status(),
    pc: await require('../prereqs').pcFacts(projectsRoot()),
    version: app.getVersion(),
    // Screenshot tests skip the checklist unless they ask for it.
    done: Boolean(prefs.get('setupDone')) || Boolean(process.env.BRIQUE_SCREENSHOT && !process.env.BRIQUE_SHOW_SETUP),
  }));
  // « Ça marche pas ? » (diagnostic.js). projectId: the project the asking page shows.
  handle('app:diagnostic', (projectId) => require('../diagnostic').run(typeof projectId === 'string' ? projectId : null, {
    agents: require('../agents'), projects, projectsRoot: projectsRoot(), statfs: require('fs').promises.statfs,
    writeOwnFiles: (dir) => projects.rewriteOwnFiles(dir),
  }));
  let essai = null;
  const test = () => { essai ||= new (require('../essai').Essai)(ctx); return essai; };
  handle('essai:etat', () => test().state());
  handle('essai:lancer', () => { if (bench().on) throw new Error('Attends la fin de « Avec ou sans Brique ».'); test().run().catch(log.catcher('essai')); return test().state(); });
  handle('essai:arreter', () => test().stop());
  let banc = null;
  const bench = () => { banc ||= new (require('../banc').Banc)(ctx, { file: path.join(app.getPath('userData'), 'banc.json') }); return banc; };
  handle('banc:etat', () => bench().state());
  handle('banc:lancer', (agentId) => { if (test().on) throw new Error('Attends la fin de « Tester mes IA ».'); bench().run(agentId).catch(log.catcher('banc')); return bench().state(); });
  handle('banc:arreter', () => bench().stop());
  // Automatic updates (updater.js): where it stands, look now, restart on the downloaded version.
  handle('update:state', () => ctx.updater?.state || { etat: 'off', version: app.getVersion() });
  handle('update:check', () => ctx.updater?.check() || { etat: 'off', version: app.getVersion() });
  handle('update:install', () => {
    if (!ctx.updater) throw new Error('Aucune mise à jour téléchargée.');
    return ctx.updater.install();
  });
  handle('setup:done', (value = true) => { prefs.set('setupDone', Boolean(value)); return true; });
  handle('app:openExternal', (url) => {
    if (!/^https:\/\//.test(url)) throw new Error('Lien refusé.');
    return openPage(url);
  });

  // « Demandes enregistrées »: the person's usual requests, the same in every project.
  const requests = () => (Array.isArray(prefs.get('demandes')) ? prefs.get('demandes') : [
    'Lance le projet, teste-le comme une personne et corrige les bugs que tu trouves.',
    'Rends l’interface plus belle et plus claire, sans changer ce qu’elle fait.',
    'Regarde le site en taille téléphone et corrige ce qui dépasse ou se lit mal.',
    'Explique-moi simplement où en est le projet et ce que tu ferais ensuite.',
  ]).filter((t) => typeof t === 'string');
  handle('demandes:list', () => requests());
  handle('demandes:add', (text) => {
    const t = String(text || '').trim();
    if (!t || t.length > 4000) throw new Error(t ? 'Trop long à enregistrer (4 000 lettres au plus).' : 'Écris d’abord une demande.');
    if (requests().length >= 20 && !requests().includes(t)) throw new Error('20 demandes au plus : retires-en une.');
    prefs.set('demandes', [t, ...requests().filter((x) => x !== t)]);
    return requests();
  });
  handle('demandes:remove', (text) => { prefs.set('demandes', requests().filter((t) => t !== text)); return requests(); });

  // « Équipes » (préréglages, like VibeStarter's): a team of agents saved once, started again in one click on any game.
  // A team: { id, nom, agents: [{ agentId, equipe, reglage }] } — the first is the chief, the others helpers named by equipe.
  const teamList = () => (Array.isArray(prefs.get('equipes')) ? prefs.get('equipes') : []).filter((t) => t && typeof t.id === 'string' && Array.isArray(t.agents));
  handle('presets:list', () => teamList());
  handle('presets:save', (team = {}) => {
    const known = new Set(require('../agents').catalog().map((a) => a.id));
    const nom = String(team.nom || '').trim().slice(0, 40);
    if (!nom) throw new Error('Donne un nom à l’équipe.');
    const list = (Array.isArray(team.agents) ? team.agents : []).filter((a) => a && known.has(a.agentId)).slice(0, 8)
      .map((a, i) => ({ agentId: a.agentId, equipe: i === 0 ? null : (String(a.equipe || '').trim().slice(0, 40) || null), reglage: modeles.clean(a.reglage) }));
    if (!list.length) throw new Error('Ajoute au moins un agent.');
    const all = teamList();
    const id = typeof team.id === 'string' && all.some((t) => t.id === team.id) ? team.id : require('crypto').randomBytes(4).toString('hex');
    const next = [...all.filter((t) => t.id !== id), { id, nom, agents: list }].slice(-12);
    prefs.set('equipes', next);
    return next;
  });
  handle('presets:delete', (id) => {
    const next = teamList().filter((t) => t.id !== id);
    prefs.set('equipes', next);
    return next;
  });

  // Terminal copy / paste goes through the main process clipboard (works in the sandboxed window).
  handle('clipboard:read', () => clipboard.readText());
  handle('clipboard:write', (text) => clipboard.writeText(String(text ?? '')));

  handle('voice:start', () => ctx.voice.start(app.getPreferredSystemLanguages?.()[0] || 'fr-FR'));
  handle('whisper:status', () => ctx.whisper.status());
  handle('whisper:install', () => ctx.whisper.install());
  handle('whisper:transcribe', (audio, options) => {
    // Real bytes only (an ArrayBuffer from the window, a Buffer from the tablet): a number would make a giant buffer.
    if (!(Buffer.isBuffer(audio) || ArrayBuffer.isView(audio) || audio instanceof ArrayBuffer)) throw new Error('Son invalide.');
    if (audio.byteLength > 50 * 1024 * 1024) throw new Error('Enregistrement trop long.');
    // Continuous dictation: the end of what was already said, as context for the next phrase.
    const prompt = options && typeof options.prompt === 'string' ? options.prompt.slice(-2000) : '';
    return ctx.whisper.transcribe(Buffer.isBuffer(audio) ? audio : Buffer.from(ArrayBuffer.isView(audio) ? new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength) : new Uint8Array(audio)), { prompt });
  });
  // The microphone was pressed: load Whisper's model while the person starts talking.
  handle('whisper:warm', () => ctx.whisper.warm());
  // The older way of dictating: stop by itself at the first pause (off: talk until « stop dictée », F8 or the button).
  handle('voice:oneShot', (value) => {
    if (value !== undefined) prefs.set('voiceOneShot', Boolean(value));
    return Boolean(prefs.get('voiceOneShot'));
  });
  handle('voice:autoSend', (value) => {
    if (value !== undefined) prefs.set('voiceAutoSend', Boolean(value));
    return Boolean(prefs.get('voiceAutoSend'));
  });
  handle('whisper:engine', (value) => {
    if (value !== undefined) {
      if (!['whisper', 'windows'].includes(value)) throw new Error('Moteur inconnu.');
      prefs.set('voiceEngine', value);
    }
    return prefs.get('voiceEngine') || null;
  });
  handle('voice:stop', () => ctx.voice.stop());
}

module.exports = { register };
