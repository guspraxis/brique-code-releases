// « Connexions »: the agents Brique knows, where they are, sign-in, API keys, Claude settings and what agents cost.
const path = require('path');
const { dialog } = require('electron');
const agents = require('../agents');
const { Connexion } = require('../connexion');
const { projectsRoot } = require('../paths');
const { claudeSettings, writeBudget } = require('../app-helpers');

function register(ctx) {
  const { handle, prefs } = ctx;

  handle('agents:catalog', () => agents.catalog());
  // « Je l'ai déjà : le trouver » — an agent installed somewhere Brique does not look (desktop app, custom folder).
  handle('agents:locate', async (agentId) => {
    const agent = agents.byId(agentId);
    if (!agent) throw new Error('Agent inconnu.');
    const { canceled, filePaths } = await dialog.showOpenDialog(ctx.win, {
      title: `Où est ${agent.name} ? (${agent.bin}.exe ou ${agent.bin}.cmd)`,
      properties: ['openFile'], filters: [{ name: 'Programme', extensions: ['exe', 'cmd', 'bat'] }],
    });
    if (canceled || !filePaths || !filePaths[0]) return agents.catalog();
    const file = filePaths[0];
    // The right program has the agent's name (opencode.exe, opencode-cli.exe…), not any .exe.
    if (!path.basename(file).toLowerCase().startsWith(agent.bin)) {
      throw new Error(`Ce fichier n’est pas ${agent.name} : choisis ${agent.bin}.exe (ou ${agent.bin}.cmd).`);
    }
    if (require('../paths').isDesktopApp(agent.bin, file)) {
      throw new Error(`C’est la fenêtre de l’appli ${agent.name}, Brique ne peut pas la piloter. Clique sur « Installer » : ton appli reste, Brique ajoute l’outil qu’il lui faut.`);
    }
    const map = { ...(prefs.get('agentPaths') || {}), [agent.bin]: file };
    prefs.set('agentPaths', map);
    require('../paths').setCustomPaths(map);
    return agents.catalog();
  });
  // An agent's sign-in as the pages show it: { ok: true | false | null (cannot tell), compte (« Claude Max 20x »),
  // perdu (an agent said, while it worked, that its sign-in expired or was refused) }. opts.fresh: checked again now.
  async function signIn(agentId, opts) {
    const lost = agents.knownLogins()[agentId]?.perdu ? { ok: false, perdu: true } : {};
    if (agentId === 'gemini') return ctx.secrets.has('gemini') ? { ok: true, compte: 'clé API Gemini', ...lost } : { ok: null, compte: null };
    // An Anthropic API key counts as signed in for Claude Code.
    if (agentId === 'claude' && ctx.secrets.has('anthropic')) return { ok: true, compte: 'clé API Anthropic', ...lost };
    // UI tests: which agents count as signed in (« Bien démarrer »), without running the real CLIs.
    if (process.env.BRIQUE_FAKE_SETUP) return { ok: require('../prereqs').fakeState().logins.includes(agentId), compte: null, ...lost };
    // Other UI tests: the fake agents count as signed in (no « Connecte ton IA » box in their way).
    if (process.env.BRIQUE_FAKE_AGENT) return { ok: true, compte: null, ...lost };
    return agents.loginInfo(agentId, { fresh: Boolean(opts && opts.fresh) });
  }
  handle('agents:loginStatus', async (agentId, opts) => (await signIn(agentId, opts)).ok);
  // Their official channel (canal.js), or their terminal as before.
  handle('agents:canal', (on) => { if (typeof on === 'boolean') ctx.prefs.set('canal', on); return ctx.prefs.get('canal') !== false; });
  handle('agents:loginInfo', (agentId, opts) => signIn(agentId, opts));
  // What Brique already knows, shown at once while the pages check again: { claude: { ok, compte, at, perdu? } }.
  // The AI on this PC (../locale.js).
  handle('locale:info', () => ctx.locale.info());
  handle('locale:choose', (server, model) => ctx.locale.choose(server, model));
  handle('locale:pull', (model) => ctx.locale.pull(model));
  handle('agents:known', () => agents.knownLogins());
  // Signing in (../connexion.js).
  ctx.connexion = new Connexion({
    terminals: ctx.terminals,
    check: (id) => signIn(id, { fresh: true }),
    done: async (id) => {
      const fake = process.env.BRIQUE_FAKE_SETUP ? require('../prereqs').fakeState().logins.includes(id) : process.env.BRIQUE_FAKE_AGENT ? true : null;
      return agents.signInDone(id, fake === null ? {} : { check: false, known: fake });
    },
  });
  ctx.connexion.on('change', (list) => ctx.send?.('connexion:change', list));
  handle('connexion:list', () => ctx.connexion.list());
  handle('connexion:start', (id, opts) => ctx.connexion.start(id, opts || {}));
  handle('connexion:paste', (id, code) => ctx.connexion.paste(id, code));
  handle('connexion:cancel', (id) => ctx.connexion.cancel(id));
  // Every page hears when an agent's sign-in changes (checked, lost while it worked, back).
  agents.onLoginChange((change) => ctx.send?.('agents:login', change));
  handle('claude:settings', (changes) => {
    if (changes && 'limiteJour' in changes) {
      const n = Number(changes.limiteJour);
      if (!(n >= 0 && n <= 1000)) throw new Error('Mets une limite entre 0 et 1000 $ (0 = pas de limite).');
      prefs.set('limiteJour', Math.round(n * 100) / 100);
      writeBudget(ctx);
    }
    // « Remise à zéro automatique des longues conversations »: new agents get it in their env (term:startAgent).
    // Turned off, running ones stop at once: their hook stops asking for the note (it reads the budget file) and
    // fresh-conversation.js stops clearing them (it reads the setting when they are ready).
    if (changes && 'fresh' in changes) {
      if (typeof changes.fresh !== 'boolean') throw new Error('Réglage inconnu.');
      prefs.set('claudeFresh', changes.fresh);
      writeBudget(ctx);
    }
    return claudeSettings(ctx);
  });
  handle('secrets:setAnthropic', async (key) => {
    const clean = String(key || '').trim();
    if (clean) {
      if (!agents.looksLikeAnthropicKey(clean)) throw new Error('Cette clé ne ressemble pas à une clé Anthropic (elle commence par « sk-ant- »). Recopie-la en entier depuis console.anthropic.com.');
      const check = await agents.checkAnthropicKey(clean);
      if (check.ok === false) throw new Error(check.error);
      // A first key gets a safety limit: once what the key paid today reaches it, the agents stop (checked at each
      // request and during it, at their building tools; a tool already running finishes first).
      if (!ctx.secrets.has('anthropic') && !prefs.get('limiteJour')) prefs.set('limiteJour', 5);
    }
    ctx.secrets.set('anthropic', clean);
    // A new key: a « refused » said by an agent about the old one is over.
    if (clean) agents.forgetLost('claude');
    writeBudget(ctx);
    return claudeSettings(ctx);
  });
  // What the agents cost, from the log the hook writes (API prices).
  handle('costs:summary', () => {
    const log = require('../agent-hook').readLog(projectsRoot());
    const sum = (list) => list.reduce((s, e) => s + (e.usd || 0), 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return {
      today: sum(log.filter((e) => e.at >= today.getTime())),
      week: sum(log.filter((e) => e.at >= Date.now() - 7 * 86400000)),
      month: sum(log.filter((e) => e.at >= Date.now() - 30 * 86400000)),
      last: log.sort((a, b) => b.at - a.at).slice(0, 15),
    };
  });
  // The key never goes back to the window: only "is there one".
  handle('secrets:setGemini', async (key) => {
    const clean = String(key || '').trim();
    if (clean) {
      // Old keys start with "AIza", the new AI Studio keys (since May 2026) with "AQ." (with a dot).
      if (!agents.looksLikeGeminiKey(clean)) throw new Error('Cette clé ne ressemble pas à une clé Gemini (elle commence par « AQ. » ou « AIza »). Recopie-la en entier depuis Google AI Studio.');
      const check = await agents.checkGeminiKey(clean);
      if (check.ok === false) throw new Error(check.error);
    }
    ctx.secrets.set('gemini', clean);
    if (clean) agents.forgetLost('gemini');
    return ctx.secrets.has('gemini');
  });
}

module.exports = { register };
