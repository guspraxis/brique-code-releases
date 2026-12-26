// Safe bridge between the window and the main process.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function call(channel, ...args) {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (!res.ok) throw new Error(res.error);
  return res.value;
}

function on(channel, fn) {
  const listener = (_event, payload) => fn(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('brique', {
  info: () => call('app:info'),
  openExternal: (url) => call('app:openExternal', url),
  // « Copier le journal » (Réglages): what went wrong in Brique or an agent, as text to paste, with
  // the agents' logs of the game this page shows (projectId).
  journal: {
    text: (projectId) => call('app:log', projectId),
    open: () => call('app:openLogs'),
    // « Ça marche pas ? »: every check, with what Brique repaired by itself.
    diagnostic: (projectId) => call('app:diagnostic', projectId),
  },
  // « Tester mes IA » (essai.js).
  essai: {
    state: () => call('essai:etat'),
    start: () => call('essai:lancer'),
    stop: () => call('essai:arreter'),
    onChanged: (fn) => on('essai:changed', fn),
  },
  // « Avec ou sans Brique » (banc.js).
  banc: {
    state: () => call('banc:etat'),
    start: (agentId) => call('banc:lancer', agentId),
    stop: () => call('banc:arreter'),
    onChanged: (fn) => on('banc:changed', fn),
  },
  update: {
    state: () => call('update:state'),
    check: () => call('update:check'),
    install: () => call('update:install'),
    onState: (fn) => on('update:state', fn),
  },
  setup: {
    facts: () => call('setup:facts'),
    done: (value) => call('setup:done', value),
  },
  projects: {
    list: () => call('projects:list'),
    exportAll: () => call('projects:exportAll'),
    create: (data) => call('projects:create', data),
    open: (id) => call('projects:open', id),
    openFolder: (dir) => call('projects:openFolder', dir),
    // Where a folder dropped on the page is.
    pathOf: (file) => webUtils.getPathForFile(file),
    // The game this page shows now (after opening it, or back online): the PC follows each page's game.
    shown: (id) => ipcRenderer.send('projects:shown', id),
    update: (id, changes) => call('projects:update', id, changes),
    reveal: (id) => call('projects:reveal', id),
    steps: (id) => call('projects:etapes', id),
    step: (id, what) => call('projects:etape', id, what),
    getPlan: (id) => call('projects:getPlan', id),
    savePlan: (id, text, base, prefer) => call('projects:savePlan', id, text, base, prefer),
    exportGame: (id) => call('projects:export', id),
    shareInfo: (id) => call('projects:shareInfo', id),
    importGame: () => call('projects:import'),
  },
  agents: {
    catalog: () => call('agents:catalog'),
    locate: (agentId) => call('agents:locate', agentId),
    // Sign-in: true / false / null, or { ok, compte, perdu } (loginInfo); opts.fresh checks again now. known: what
    // Brique already knows, at once. onLogin: a sign-in changed; onSignInLost: an agent said its sign-in is gone.
    loginStatus: (agentId, opts) => call('agents:loginStatus', agentId, opts),
    canal: (on) => call('agents:canal', on),
    loginInfo: (agentId, opts) => call('agents:loginInfo', agentId, opts),
    known: () => call('agents:known'),
    onLogin: (fn) => on('agents:login', fn),
    onSignInLost: (fn) => on('agents:perdu', fn),
    setGeminiKey: (key) => call('secrets:setGemini', key),
    // « Équipes »: saved teams of agents (ipc/app.js).
    teams: () => call('presets:list'),
    saveTeam: (team) => call('presets:save', team),
    deleteTeam: (id) => call('presets:delete', id),
    setAnthropicKey: (key) => call('secrets:setAnthropic', key),
    claudeSettings: (changes) => call('claude:settings', changes),
    costs: () => call('costs:summary'),
    limits: () => call('limites:info'),
    // Its model and its effort (modeles.js): the list, then the choice, for the next conversations and for one that is open.
    modeles: (agentId) => call('modeles:list', agentId),
    choose: (agentId, reglage, opts) => call('modeles:choose', agentId, reglage, opts),
    onModeles: (fn) => on('modeles:changed', fn),
    // « Orchestrateur »: the model of each size of task (orchestre.js); choix: { agentId, modele }, null: automatic.
    orchestre: () => call('orchestre:etat'),
    orchestreChoix: (taille, choix) => call('orchestre:choisir', taille, choix),
    // Demander / Plan / Auto / Bypass (droits.js), the same way.
    nextDroits: (droits) => call('droits:next', droits),
    changeDroits: (id, droits) => call('droits:change', id, droits),
    setRelay: (on) => call('limites:relais', on),
  },
  // Agents are started, closed and restarted in the main process: every page (this window, tablets) hears of it
  // (onStarted, onClosed, onMeta) and shows the same agents.
  term: {
    prepare: (id, size) => call('term:prepare', id, size),
    ahead: (on) => call('term:avance', on),
    startAgent: (opts) => call('term:startAgent', opts),
    // « Reprendre »: which agents come back, each in its own conversation (resumeDone: this page started them).
    resumePlan: (projectId, token) => call('term:resumePlan', projectId, token),
    pause: (projectId, opts) => call('term:pause', projectId, opts),
    dropPause: (projectId) => call('term:dropPause', projectId),
    resumeDone: (projectId, token) => call('term:resumeDone', projectId, token),
    startHelper: (opts) => call('term:startHelper', opts),
    write: (id, data) => ipcRenderer.send('term:write', id, data),
    resize: (id, cols, rows) => ipcRenderer.send('term:resize', id, cols, rows),
    // The person touched this terminal (or came back to this page): its size here wins.
    claim: (id, cols, rows) => ipcRenderer.send('term:claim', id, cols, rows),
    send: (id, text) => call('term:send', id, text),
    // A request for that agent, typed by the main process when the agent is ready (opts: { quiet }).
    ask: (id, text, opts) => call('agent:ask', id, text, opts),
    kill: (id) => call('term:kill', id),
    // « Relancer »: the same agent, role, team name and conversation (opts: { id, cols, rows } and the page's copy of
    // the agent: projectId, agentId, slot, role, teamName).
    restart: (opts) => call('term:restart', opts),
    // opts { buffer: false }: the status only, without the terminal's output.
    snapshot: (id, opts) => call('term:snapshot', id, opts),
    list: (projectId) => call('term:list', projectId),
    // The AIs of every project. onOpen: a notification was clicked ({ projectId, id }).
    everywhere: () => call('term:partout'),
    onOpen: (fn) => on('agent:open', fn),
    onActivity: (fn) => on('activity:item', fn),
    // A request that still waits, taken back: its text, or null when it already went.
    takeBack: (id, n) => call('agent:retirer', id, n),
    onData: (fn) => on('term:data', fn),
    onStatus: (fn) => on('term:status', fn),
    onExit: (fn) => on('term:exit', fn),
    onStarted: (fn) => on('term:started', fn),
    onClosed: (fn) => on('term:closed', fn),
    // « Garde-fou mémoire »: a new agent waits for memory ({ waiting, freeMb, late }).
    onMemory: (fn) => on('term:memory', fn),
    onMeta: (fn) => on('term:meta', fn),
    // An agent at its subscription's limit: go on now, the other AIs that can take over, hand its task to one.
    goOn: (id) => call('agent:goOn', id),
    relays: (id) => call('agent:relays', id),
    relay: (id, agentId) => call('agent:relay', id, agentId),
    onTrust: (fn) => on('term:trust', fn),
    onSize: (fn) => on('term:size', fn),
    // The requests that wait for an agent ({ id, count, items: [{ n, text }] }).
    onQueue: (fn) => on('agent:queue', fn),
    onFinished: (fn) => on('agent:finished', fn),
    // A remark for the agent that made something (tag), or the chief.
    tell: (projectId, tag, text) => call('agent:tell', projectId, tag, text),
  },
  // The « Conversation » screen (ipc/fil.js).
  fil: {
    read: (id, had) => call('fil:lire', id, had),
    answer: (id, n, text) => call('fil:repondre', id, n, text),
    choose: (id, key, choice) => call('fil:choisir', id, key, choice),
    again: (id) => call('fil:renvoyer', id),
    list: (projectId) => call('fil:liste', projectId),
    remove: (projectId, id) => call('fil:supprimer', projectId, id),
    before: (id, i) => call('fil:avant', id, i),
    goBack: (id, i, opts) => call('fil:revenir', id, i, opts),
    search: (words) => call('fil:chercher', words),
  },
  // The chief's team is run by the main process; the pages say what happens ({ projectId, text }).
  team: {
    onNews: (fn) => on('team:news', fn),
    onReport: (fn) => on('team:report', fn),
    onError: (fn) => on('team:error', fn),
  },
  versions: {
    list: (projectId) => call('versions:list', projectId),
    changes: (projectId, hash) => call('versions:changes', projectId, hash),
    save: (projectId, name) => call('versions:save', projectId, name),
    publish: (projectId) => call('versions:publish', projectId),
    restore: (projectId, hash, label, scope) => call('versions:restore', projectId, hash, label, scope),
    // « Annuler son dernier travail » of an agent (its terminal): what it would change, then yes to that version.
    secondLook: (id) => call('versions:relire', id),
    undoPlan: (id) => call('versions:undoPlan', id),
    undo: (id, hash) => call('versions:undo', id, hash),
    startFix: (projectId, n) => call('versions:startFix', projectId, n),
    finishFix: (projectId) => call('versions:finishFix', projectId),
    onChanged: (fn) => on('versions:changed', fn),
    // A version could not be saved (versions.js): { projectId, name, message }.
    onError: (fn) => on('versions:error', fn),
  },
  // The agents' own copies of the project (« Changements »).
  espaces: {
    list: (projectId) => call('espaces:list', projectId),
    changes: (projectId, n) => call('espaces:changes', projectId, n),
    accept: (projectId, n) => call('espaces:accept', projectId, n),
    refuse: (projectId, n) => call('espaces:refuse', projectId, n),
    resume: (projectId, n) => call('espaces:resume', projectId, n),
    settings: (changes) => call('espaces:settings', changes),
    test: (projectId) => call('espaces:test', projectId),
    onChanged: (fn) => on('espaces:changed', fn),
    onState: (fn) => on('espaces:state', fn),
  },
  // Signing in to an AI (main: connexion.js).
  connexion: {
    list: () => call('connexion:list'),
    start: (agentId, opts) => call('connexion:start', agentId, opts),
    paste: (agentId, code) => call('connexion:paste', agentId, code),
    cancel: (agentId) => call('connexion:cancel', agentId),
    onChange: (fn) => on('connexion:change', fn),
  },
  // The AI on this PC (ipc/agents.js).
  locale: {
    info: () => call('locale:info'),
    choose: (server, model) => call('locale:choose', server, model),
    pull: (model) => call('locale:pull', model),
    onProgress: (fn) => on('locale:progress', fn),
  },
  // The project's files, its site and its Git (ipc/outils.js).
  files: {
    list: (projectId, folder) => call('fichiers:list', projectId, folder),
    read: (projectId, file) => call('fichiers:read', projectId, file),
    write: (projectId, file, text, at) => call('fichiers:write', projectId, file, text, at),
    search: (projectId, words) => call('fichiers:search', projectId, words),
    names: (projectId) => call('fichiers:names', projectId),
  },
  apercu: {
    state: (projectId) => call('apercu:state', projectId),
    start: (projectId) => call('apercu:start', projectId),
    stop: (projectId) => call('apercu:stop', projectId),
    browser: (projectId) => call('apercu:browser', projectId),
    pick: (projectId) => call('apercu:viser', projectId),
    studio: (pid, key, values) => call('apercu:studio', pid, key, values),
    stopPick: (projectId) => call('apercu:viserFin', projectId),
    show: (projectId, zone) => call('apercu:montrer', projectId, zone),
    onChanged: (fn) => on('apercu:changed', fn),
    photo: (name) => call('apercu:photo', name),
    everywhere: (yes) => call('apercu:partout', yes),
    onSeen: (fn) => on('apercu:ia', fn),
  },
  memoire: {
    read: (projectId) => call('memoire:lire', projectId),
    resume: (projectId) => call('memoire:reprise', projectId),
    context: (projectId) => call('memoire:contexte', projectId),
    browse: (projectId, opts) => call('memoire:catalogue', projectId, opts),
    card: (projectId, args) => call('memoire:fiche', projectId, args),
    budget: (projectId, n) => call('memoire:budget', projectId, n),
    preview: (projectId, words) => call('memoire:apercu', projectId, words),
    search: (projectId, words) => call('memoire:chercher', projectId, words),
    rule: (projectId, text) => call('memoire:regle', projectId, text),
    forget: (projectId, text) => call('memoire:oublier', projectId, text),
    ignore: (projectId, text) => call('memoire:ignorer', projectId, text),
    onIdea: (fn) => on('memoire:idee', fn),
  },
  graph: {
    read: (projectId) => call('graphe:lire', projectId),
    live: (projectId) => call('graphe:direct', projectId),
    folder: (projectId) => call('graphe:dossier', projectId),
  },
  depot: {
    info: (projectId) => call('depot:info', projectId),
    connect: (projectId, url) => call('depot:connect', projectId, url),
    pull: (projectId) => call('depot:pull', projectId),
    suggest: (projectId) => call('depot:suggest', projectId),
    send: (projectId, message, who, files) => call('depot:send', projectId, message, who, files),
    init: (id) => call('depot:init', id),
    overview: (id) => call('depot:overview', id),
    switchBranch: (id, branch, create) => call('depot:switch', id, branch, create),
    commit: (id, message, files, who) => call('depot:commit', id, message, files, who),
    collab: (id, action, options) => call('depot:collab', id, action, options),
    online: (projectId) => call('depot:online', projectId),
    setPublic: (projectId, isPublic) => call('depot:setPublic', projectId, isPublic),
    // The GitHub account (main: github.js).
    account: () => call('depot:account'),
    signIn: () => call('depot:signIn'),
    cancelSignIn: () => call('depot:cancelSignIn'),
    signOut: () => call('depot:signOut'),
    repos: () => call('depot:repos'),
    clone: (name) => call('depot:clone', name),
    setFree: (yes) => call('depot:libre', yes),
    onAccount: (fn) => on('depot:account', fn),
    // What an AI asks to do on GitHub.
    asks: () => call('depot:asks'),
    answer: (id, yes) => call('depot:answer', id, yes),
    setOnGitHub: (id, yes) => call('depot:surGithub', id, yes),
    // What came of an AI's sending: { projectId, ok, text, page }.
    onDone: (fn) => on('depot:done', fn),
    onAsks: (fn) => on('depot:asks', fn),
  },
  // « Skills »: written once for every AI and project (main: competences.js).
  skills: {
    page: () => call('skills:page'),
    vus: () => call('skills:vus'),
    read: (id) => call('skills:read', id),
    save: (skill) => call('skills:save', skill),
    look: (address) => call('skills:look', address),
    take: (address, chosen) => call('skills:take', address, chosen),
    share: (id) => call('skills:share', id),
    folder: () => call('skills:folder'),
    remove: (id) => call('skills:remove', id),
    rule: (text) => call('skills:rule', text),
    unrule: (text) => call('skills:unrule', text),
  },
  // « Services »: the services connected for every AI (main: services.js).
  services: {
    list: () => call('services:list'),
    connect: (spec) => call('services:connect', spec),
    cancel: () => call('services:cancel'),
    remove: (id) => call('services:remove', id),
    onChange: (fn) => on('services:change', fn),
  },
  // The code folders of this PC (main: trouver.js).
  dossiers: { list: (opts) => call('dossiers:list', opts) },
  // « Clés » (main: cles.js).
  cles: {
    list: () => call('cles:list'),
    known: () => call('cles:known'),
    add: (spec, value, projectId) => call('cles:add', spec, value, projectId),
    replace: (id, value) => call('cles:replace', id, value),
    link: (id, projectId, on) => call('cles:link', id, projectId, on),
    remove: (id) => call('cles:remove', id),
    check: (id) => call('cles:check', id),
    copy: (id) => call('cles:copy', id),
    env: (projectId) => call('cles:env', projectId),
    shelter: (projectId) => call('cles:shelter', projectId),
    asks: () => call('cles:asks'),
    answer: (id, given) => call('cles:answer', id, given),
    onChange: (fn) => on('cles:change', fn),
    onAsks: (fn) => on('cles:asks', fn),
  },
  // « Mettre en ligne » (main: site.js).
  site: {
    state: (projectId) => call('site:state', projectId),
    publish: (projectId) => call('site:publish', projectId),
    remove: (projectId) => call('site:remove', projectId),
    onStep: (fn) => on('site:step', fn),
  },
  // « Tâches » (ipc/taches.js).
  taches: {
    onOpen: (fn) => on('taches:open', fn),
    mission: (pid, action, options) => call('taches:mission', pid, action, options),
    propose: (pid, options) => call('taches:propose', pid, options),
    list: (projectId) => call('taches:list', projectId),
    add: (projectId, text, agentId) => call('taches:add', projectId, text, agentId),
    change: (projectId, id, changes) => call('taches:change', projectId, id, changes),
    remove: (projectId, id) => call('taches:remove', projectId, id),
    launch: (projectId, id) => call('taches:launch', projectId, id),
    auto: (projectId, on) => call('taches:auto', projectId, on),
    onChanged: (fn) => on('taches:changed', fn),
  },
  // « Comparer » (ipc/comparer.js).
  comparer: {
    history: (projectId) => call('comparer:historique', projectId),
    state: (projectId) => call('comparer:etat', projectId),
    ready: (projectId) => call('comparer:pretes', projectId),
    launch: (projectId, text, agentIds) => call('comparer:lancer', projectId, text, agentIds),
    keep: (projectId, n, anyway) => call('comparer:garder', projectId, n, anyway),
    repair: (projectId, n) => call('comparer:reparer', projectId, n),
    drop: (projectId) => call('comparer:laisser', projectId),
    show: (projectId, n) => call('comparer:essayer', projectId, n),
    hide: (projectId, n) => call('comparer:fermer', projectId, n),
    onChanged: (fn) => on('comparer:changed', fn),
  },
  // A long Claude conversation Brique started again by itself (fresh-conversation.js): { projectId, sessionId,
  // name, number, answer } with the agent's last answer, cleared from its screen.
  conversation: {
    onReset: (fn) => on('conversation:reset', fn),
  },
  // "Accès depuis la tablette" (remote.js), set up on the PC only.
  remote: {
    status: () => call('remote:status'),
    enable: (on) => call('remote:enable', on),
    newCode: () => call('remote:newCode'),
    revoke: (id) => call('remote:revoke', id),
    onStatus: (fn) => on('remote:status', fn),
  },
  history: {
    // limit: only the newest tasks (the page shows 200 at first).
    list: (projectId, limit) => call('history:list', projectId, limit),
    totals: (projectId) => call('history:totals', projectId),
    resultats: (projectId) => call('history:resultats', projectId),
    onUpdate: (fn) => on('history:update', fn),
  },
  // « Supprimer ce projet » and « Vider l’historique »: moved to the Windows Recycle Bin, PC only.
  deleteGame: {
    remove: (id, opts) => call('projects:remove', id, opts),
    clearHistory: (projectId) => call('history:clear', projectId),
    onRemoved: (fn) => on('projects:removed', fn),
  },
  // « Copies du jour » (daily-copies.js): newest first, one now, put one back.
  copies: {
    list: (projectId) => call('copies:list', projectId),
    make: (projectId) => call('copies:make', projectId),
    restore: (projectId, id) => call('copies:restore', projectId, id),
  },
  clipboard: {
    read: () => call('clipboard:read'),
    write: (text) => call('clipboard:write', text),
  },
  demandes: {
    list: () => call('demandes:list'),
    add: (text) => call('demandes:add', text),
    remove: (text) => call('demandes:remove', text),
  },
  // Pasted images and imported documents, saved in the game folder for the agents.
  attach: {
    save: (projectId, name, data) => call('attach:save', projectId, name, data),
    image: (projectId, file) => call('attach:image', projectId, file),
    fromClipboard: (projectId) => call('attach:fromClipboard', projectId),
  },
  whisper: {
    status: () => call('whisper:status'),
    install: () => call('whisper:install'),
    transcribe: (audio, options) => call('whisper:transcribe', audio, options),
    warm: () => call('whisper:warm'),
    engine: (value) => call('whisper:engine', value),
    autoSend: (value) => call('voice:autoSend', value),
    oneShot: (value) => call('voice:oneShot', value),
    onProgress: (fn) => on('whisper:progress', fn),
  },
  voice: {
    start: () => call('voice:start'),
    stop: () => call('voice:stop'),
    onEvent: (fn) => on('voice:event', fn),
  },
  // « presenter »: an agent's question with pictures, answered by the person (asks.js).
  asks: {
    list: (projectId, opts) => call('asks:list', projectId, opts),
    answer: (projectId, id, answer) => call('asks:answer', projectId, id, answer),
    onUpdate: (fn) => on('asks:update', fn),
    onOpen: (fn) => on('asks:open', fn),
  },
});
