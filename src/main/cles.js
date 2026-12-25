// « Clés »: the API keys of the person's projects, encrypted on this PC (secrets.js). An AI knows their names, never their
// value: Brique gives a key to the project's program when it starts it (apercu.js), or puts it in one request (call).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { execFile } = require('child_process');
const { place } = require('./fichiers');

// header: how the service wants its key. test: an address that only reads, to see whether the key works.
const KNOWN = [
  { name: 'ElevenLabs', variable: 'ELEVENLABS_API_KEY', hosts: ['api.elevenlabs.io'], header: 'xi-api-key: {cle}', page: 'https://elevenlabs.io/app/settings/api-keys', test: 'https://api.elevenlabs.io/v1/models' },
  { name: 'OpenAI', variable: 'OPENAI_API_KEY', hosts: ['api.openai.com'], header: 'Authorization: Bearer {cle}', page: 'https://platform.openai.com/api-keys', test: 'https://api.openai.com/v1/models' },
  { name: 'Anthropic', variable: 'ANTHROPIC_API_KEY', hosts: ['api.anthropic.com'], header: 'x-api-key: {cle}', page: 'https://console.anthropic.com/settings/keys' },
  { name: 'Google Gemini', variable: 'GEMINI_API_KEY', hosts: ['generativelanguage.googleapis.com'], header: 'x-goog-api-key: {cle}', page: 'https://aistudio.google.com/apikey', test: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1' },
  { name: 'Mistral', variable: 'MISTRAL_API_KEY', hosts: ['api.mistral.ai'], header: 'Authorization: Bearer {cle}', page: 'https://console.mistral.ai/api-keys', test: 'https://api.mistral.ai/v1/models' },
  { name: 'Groq', variable: 'GROQ_API_KEY', hosts: ['api.groq.com'], header: 'Authorization: Bearer {cle}', page: 'https://console.groq.com/keys', test: 'https://api.groq.com/openai/v1/models' },
  { name: 'Replicate', variable: 'REPLICATE_API_TOKEN', hosts: ['api.replicate.com'], header: 'Authorization: Bearer {cle}', page: 'https://replicate.com/account/api-tokens', test: 'https://api.replicate.com/v1/account' },
  { name: 'fal', variable: 'FAL_KEY', hosts: ['fal.run', 'queue.fal.run'], header: 'Authorization: Key {cle}', page: 'https://fal.ai/dashboard/keys' },
  { name: 'Higgsfield', variable: 'HF_KEY', hosts: ['platform.higgsfield.ai'], header: 'Authorization: Key {cle}', page: 'https://cloud.higgsfield.ai/api-keys', hint: 'Colle l’identifiant et le secret, collés par deux points : identifiant:secret.' },
  { name: 'Stripe', variable: 'STRIPE_SECRET_KEY', hosts: ['api.stripe.com'], header: 'Authorization: Bearer {cle}', page: 'https://dashboard.stripe.com/apikeys', test: 'https://api.stripe.com/v1/products?limit=1' },
  { name: 'Resend', variable: 'RESEND_API_KEY', hosts: ['api.resend.com'], header: 'Authorization: Bearer {cle}', page: 'https://resend.com/api-keys' },
  { name: 'DeepL', variable: 'DEEPL_API_KEY', hosts: ['api-free.deepl.com', 'api.deepl.com'], header: 'Authorization: DeepL-Auth-Key {cle}', page: 'https://www.deepl.com/your-account/keys' },
  { name: 'Notion', variable: 'NOTION_TOKEN', hosts: ['api.notion.com'], header: 'Authorization: Bearer {cle}', page: 'https://www.notion.so/profile/integrations' },
  { name: 'OpenWeather', variable: 'OPENWEATHER_API_KEY', hosts: ['api.openweathermap.org'], page: 'https://home.openweathermap.org/api_keys', test: 'https://api.openweathermap.org/data/2.5/weather?q=Paris&appid={cle}' },
  { name: 'TMDB', variable: 'TMDB_API_KEY', hosts: ['api.themoviedb.org'], page: 'https://www.themoviedb.org/settings/api' },
  { name: 'Discord', variable: 'DISCORD_TOKEN', hosts: ['discord.com'], header: 'Authorization: Bot {cle}', page: 'https://discord.com/developers/applications', test: 'https://discord.com/api/v10/users/@me' },
  { name: 'Telegram', variable: 'TELEGRAM_BOT_TOKEN', hosts: ['api.telegram.org'], page: 'https://t.me/BotFather', hint: 'Écris /newbot à BotFather : il te donne la clé.', test: 'https://api.telegram.org/bot{cle}/getMe' },
];
const WAIT_MS = 150 * 1000; // Claude Code gives a tool 3 minutes
const CALL_MS = 2 * 60 * 1000;
const MAX_TEXT = 20000;
const MAX_FILE = 100 * 1024 * 1024;

const NAME = /^[A-Z][A-Z0-9_]{1,63}$/;
const variableOf = (text) => String(text || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
// What a program or Brique already uses: never written over by a key.
const TAKEN = /^(PATH|HOME|USER|USERNAME|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|SHELL|COMSPEC|PORT|HOST|LANG|PWD|OS|WINDIR|SYSTEMROOT|PATHEXT|NODE_\w+|NPM_\w+|ELECTRON_\w+|BRIQUE_\w+|LD_\w+|DYLD_\w+|PYTHON\w+|GIT_\w+|JAVA_TOOL_OPTIONS|(HTTPS?|ALL|NO)_PROXY|SSL_CERT_\w+)$/;
const isLocal = (host) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
const hostOf = (h) => { const m = /^(?:https?:\/\/)?([a-z0-9.-]+(?::\d+)?)(?:\/|$)/i.exec(String(h || '').trim()); return m ? m[1].toLowerCase() : null; };
const web = (url) => (/^https:\/\/[^\s"'<>]+$/.test(String(url || '')) ? String(url) : null);

// What Brique knows of the service comes first: an AI cannot send a known key to another address.
function describe({ nom, variable, hotes = [], entete = null, page = null } = {}) {
  const named = String(nom || '').trim().slice(0, 40);
  const v = variableOf(variable) || (KNOWN.find((k) => k.name.toLowerCase() === named.toLowerCase())?.variable) || variableOf(`${named} API KEY`);
  if (!NAME.test(v) || TAKEN.test(v)) throw new Error('Ce nom de clé ne va pas : par exemple ELEVENLABS_API_KEY.');
  const known = KNOWN.find((k) => k.variable === v);
  const header = /^[\w-]{1,60}: ?[^\r\n]*\{cle\}[^\r\n]*$/.test(String(entete || '')) ? String(entete) : null;
  return known ? { name: known.name, variable: v, hosts: known.hosts, header: known.header || null, page: known.page, hint: known.hint || '' }
    : { name: named || v, variable: v, hosts: [...new Set([].concat(hotes || []).map(hostOf).filter(Boolean))].slice(0, 5), header, page: web(page) };
}

class Cles extends EventEmitter {
  constructor({ prefs, secrets, fetch: get = fetch, wait = WAIT_MS }) {
    super();
    Object.assign(this, { prefs, secrets, get, wait });
    this.waiting = new Map(); // id -> { shown, resolve }
    this.read = null; // id -> value, read once
  }

  all() { const list = this.prefs.get('cles'); return Array.isArray(list) ? list : []; }
  save(list) { this.read = null; this.prefs.set('cles', list); this.emit('change'); }
  values() {
    if (!this.read) this.read = new Map(this.all().map((k) => [k.id, this.secrets.get(`cle:${k.id}`)]).filter(([, v]) => v));
    return this.read;
  }
  of(projectId, variable) { return this.all().find((k) => k.variable === variable && k.projets.includes(projectId)) || null; }

  // For the window: the end of a key tells two of them apart.
  list() { return this.all().map((k) => { const v = this.values().get(k.id) || ''; return { ...k, fin: v.length >= 16 ? v.slice(-4) : '', perdue: !v }; }); }

  // One key for a name in a project.
  add(spec, value, projectId = null) {
    const clean = String(value || '').trim();
    if (clean.length < 4 || clean.length > 8000 || /[\r\n\0]/.test(clean)) throw new Error('Cette clé ne semble pas complète : recopie-la en entier.');
    const what = describe(spec);
    const id = crypto.randomBytes(5).toString('hex');
    this.secrets.set(`cle:${id}`, clean);
    this.save([{ id, ...what, projets: projectId ? [projectId] : [], at: Date.now() }, ...this.all().map((k) => (projectId && k.variable === what.variable ? { ...k, projets: k.projets.filter((p) => p !== projectId) } : k))]);
    return id;
  }

  replace(id, value) {
    if (!this.all().some((k) => k.id === id)) throw new Error('Clé introuvable.');
    const clean = String(value || '').trim();
    if (clean.length < 4 || clean.length > 8000 || /[\r\n\0]/.test(clean)) throw new Error('Cette clé ne semble pas complète : recopie-la en entier.');
    this.secrets.set(`cle:${id}`, clean);
    this.save(this.all().map((k) => (k.id === id ? { ...k, at: Date.now() } : k)));
  }

  link(id, projectId, on = true) {
    const key = this.all().find((k) => k.id === id);
    if (!key) throw new Error('Clé introuvable.');
    this.save(this.all().map((k) => {
      const others = k.projets.filter((p) => p !== projectId);
      if (k.id === id) return { ...k, projets: on ? [...others, projectId] : others };
      return on && k.variable === key.variable ? { ...k, projets: others } : k;
    }));
  }

  remove(id) {
    this.secrets.set(`cle:${id}`, '');
    this.save(this.all().filter((k) => k.id !== id));
  }

  value(id) { return this.values().get(id) || null; }

  // Given to the project's own program, when Brique starts it.
  env(projectId) {
    return Object.fromEntries(this.all().filter((k) => k.projets.includes(projectId) && this.value(k.id)).map((k) => [k.variable, this.value(k.id)]));
  }

  // Out of anything an AI reads.
  hide(text) {
    let out = String(text ?? '');
    for (const k of this.all()) {
      const v = this.value(k.id);
      if (!v || v.length < 8) continue;
      for (const form of new Set([v, encodeURIComponent(v), JSON.stringify(v).slice(1, -1), Buffer.from(v).toString('base64')])) if (out.includes(form)) out = out.split(form).join(`‹${k.variable}›`);
    }
    return out;
  }

  // { ok: true | false | null (cannot tell) }.
  async check(id) {
    const key = this.all().find((k) => k.id === id);
    const known = KNOWN.find((k) => k.variable === key?.variable);
    if (!known?.test) return { ok: null };
    try {
      const res = await this.get(known.test.replace('{cle}', this.value(id)), { headers: this.headers(known.header, id), redirect: 'manual', signal: AbortSignal.timeout(15000) });
      const said = res.status === 401 || res.status === 403 ? String(await res.text().catch(() => '')) : '';
      // A key made for less than this address still works for the rest.
      if (/permission|scope|restricted/i.test(said)) return { ok: null };
      return { ok: res.ok ? true : said || res.status === 401 || res.status === 403 || res.status === 404 && known.name === 'Telegram' ? false : null };
    } catch { return { ok: null }; }
  }

  headers(header, id) {
    if (!header) return {};
    const at = header.indexOf(':');
    return { [header.slice(0, at).trim()]: header.slice(at + 1).trim().replace('{cle}', this.value(id)) };
  }

  // ---- What the AIs ask ----
  asks() { return [...this.waiting.values()].map((w) => w.shown); }

  // true once the person gave the key, false when they said no, null while they have not answered.
  async ask({ projectId, project, agent = null, pourquoi = '', ...spec }) {
    const what = describe(spec);
    if (this.of(projectId, what.variable) && this.value(this.of(projectId, what.variable).id)) return true;
    let w = [...this.waiting.values()].find((x) => x.shown.projectId === projectId && x.shown.variable === what.variable);
    if (!w) {
      const id = crypto.randomBytes(5).toString('hex');
      w = { shown: { id, projectId, project, agent, pourquoi: String(pourquoi || '').slice(0, 300), ...what } };
      w.done = new Promise((resolve) => { w.resolve = resolve; });
      this.waiting.set(id, w);
      this.emit('asks', this.asks());
      this.emit('asked', w.shown);
    }
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, this.wait, null); });
    return Promise.race([w.done, late]).finally(() => clearTimeout(timer));
  }

  // { value } typed now, { id } one already here, nothing for « no ».
  answer(askId, given = {}) {
    const w = this.waiting.get(askId);
    if (!w) return null;
    let id = null;
    if (given?.id) { this.link(given.id, w.shown.projectId); id = given.id; } else if (given?.value) id = this.add({ nom: w.shown.name, variable: w.shown.variable, hotes: w.shown.hosts, entete: w.shown.header, page: w.shown.page }, given.value, w.shown.projectId);
    this.waiting.delete(askId);
    this.emit('asks', this.asks());
    w.resolve(Boolean(id));
    return id;
  }

  // One request to the key's own service. dir: where a sound or a picture it answers is written.
  async call(projectId, dir, { nom, methode = 'GET', url, entetes = {}, corps, fichier } = {}) {
    const key = this.of(projectId, variableOf(nom));
    const v = key && this.value(key.id);
    if (!v) throw new Error('Cette clé n’est pas dans ce projet : "demander" d’abord.');
    const inUrl = /^[\w:.~-]+$/.test(v) ? v : encodeURIComponent(v);
    let to;
    try { to = new URL(String(url || '')); } catch { throw new Error('"url" illisible.'); }
    if (!key.hosts.includes(to.host.toLowerCase())) throw new Error(`Cette clé ne part que vers ${key.hosts.join(', ') || 'aucune adresse connue'}.`);
    if (to.username || to.password || (to.protocol !== 'https:' && !(to.protocol === 'http:' && isLocal(to.host)))) throw new Error('"url" doit commencer par https://.');
    const put = (t) => String(t).split('{cle}').join(v);
    const body = corps === undefined || corps === null ? undefined : put(typeof corps === 'string' ? corps : JSON.stringify(corps));
    const headers = Object.fromEntries(Object.entries(entetes || {}).map(([k, x]) => [k, put(x)]));
    if (body && typeof corps !== 'string' && !Object.keys(headers).some((k) => /^content-type$/i.test(k))) headers['Content-Type'] = 'application/json';
    if (!JSON.stringify([url, entetes, corps]).includes('{cle}')) Object.assign(headers, this.headers(key.header, key.id));
    const target = fichier ? place(dir, fichier) : null;
    let res;
    try {
      // No redirect followed: the key would go with it.
      res = await this.get(String(url).split('{cle}').join(inUrl), { method: String(methode).toUpperCase(), headers, body, redirect: 'manual', signal: AbortSignal.timeout(CALL_MS) });
    } catch (err) { throw new Error(this.hide(`Pas de réponse de ${to.host} : ${err.cause?.code || err.message}`)); }
    const data = Buffer.from(await res.arrayBuffer());
    const type = res.headers.get('content-type') || '';
    const head = `Réponse ${res.status} de ${to.host} (${type || 'type inconnu'}, ${data.length} octets).`;
    if (res.ok && target) {
      if (data.length > MAX_FILE) throw new Error(`${head} Trop gros.`);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, /json|text|xml|javascript/.test(type) ? this.hide(data.toString('utf8')) : data);
      return { ok: true, text: `${head} Écrit dans ${fichier}.` };
    }
    if (data.includes(0)) return { ok: res.ok, text: `${head} Ce n’est pas du texte : donne "fichier" pour le garder.` };
    return { ok: res.ok, text: `${head}\n${this.hide(data.toString('utf8')).slice(0, MAX_TEXT)}` };
  }

  // Before a folder leaves this PC: no key is written in it.
  async guard(dir) {
    const found = await this.written(dir);
    if (found.length) throw new Error(`Rien n’est parti : ta clé ${found[0].name} est écrite dans ${[...new Set(found.map((f) => f.file))].slice(0, 5).join(', ')}. Demande à une IA de lire ${found[0].variable} depuis l’environnement à la place.`);
  }

  // The files of a folder where a key is written in full. Git reads them, its ignored files left out.
  async written(dir) {
    const found = [];
    for (const k of this.all()) {
      const v = this.value(k.id);
      if (!v || v.length < 12) continue;
      const out = await new Promise((resolve) => {
        const child = execFile('git', ['grep', '--no-index', '--exclude-standard', '-l', '-I', '-z', '-F', '-f', '-'], { cwd: dir, windowsHide: true, timeout: 60000, maxBuffer: 1024 * 1024 }, (_e, stdout) => resolve(String(stdout || '')));
        child.stdin.on('error', () => {});
        child.stdin.end(v);
      });
      found.push(...out.split('\0').filter((f) => f && !/(^|\/)(node_modules|\.brique)\//.test(f)).map((file) => ({ file, name: k.name, variable: k.variable })));
    }
    return found;
  }
}

// ---- A project's .env, which every AI can read ----
const ENV_FILES = ['.env', '.env.local', '.env.development', '.env.development.local', '.env.production', '.env.production.local'];
const LINE = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/;
const PUBLIC = /^(VITE|NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC|PUBLIC|NUXT_PUBLIC|GATSBY)_/;
const bare = (v) => { const m = /^(["'`])(.*)\1\s*(#.*)?$/.exec(v.trim()); return m ? m[2] : v.replace(/\s+#.*$/, '').trim(); };
const secret = (name, value) => NAME.test(name) && !TAKEN.test(name) && !PUBLIC.test(name) && /KEY|TOKEN|SECRET|PASS(WORD)?$|_PAT$|DSN|DATABASE_URL/.test(name)
  && value.length >= 8 && !/^(x+|\.+|<.*>|your[-_ ].*|ta[-_ ].*|change[-_ ]?me.*|\$\{.*)$/i.test(value);

function inEnv(dir) {
  const found = [];
  for (const file of ENV_FILES) {
    let text;
    try { text = fs.readFileSync(place(dir, file), 'utf8'); } catch { continue; }
    text.split(/\r?\n/).forEach((l, at) => { const m = LINE.exec(l); if (m && secret(m[1], bare(m[2]))) found.push({ file, at, variable: m[1], value: bare(m[2]) }); });
  }
  return found;
}

// Each one goes to Brique, and its line says where it went. The program Brique starts still gets it.
function shelter(cles, project) {
  const found = inEnv(project.dir);
  const seen = new Set();
  for (const f of found) {
    // The most local file wins, as for the programs that read them.
    const last = found.filter((x) => x.variable === f.variable).sort((a, b) => ENV_FILES.indexOf(b.file) - ENV_FILES.indexOf(a.file)).find((x) => !/production/.test(x.file)) || f;
    if (!seen.has(f.variable)) { seen.add(f.variable); cles.add({ variable: f.variable }, last.value, project.id); }
    if (cles.value(cles.of(project.id, f.variable)?.id) !== f.value) f.keep = true;
  }
  for (const file of new Set(found.filter((f) => !f.keep).map((f) => f.file))) {
    const full = place(project.dir, file);
    const lines = fs.readFileSync(full, 'utf8').split('\n');
    for (const f of found) if (f.file === file && !f.keep) lines[f.at] = `# ${f.variable} : dans Brique, page « Clés »${lines[f.at].endsWith('\r') ? '\r' : ''}`;
    fs.writeFileSync(full, lines.join('\n'));
  }
  return seen.size;
}

module.exports = { Cles, KNOWN, describe, inEnv, shelter, variableOf };
