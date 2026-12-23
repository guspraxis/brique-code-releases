// An AI on this PC, without a subscription: a model served by Ollama or LM Studio, that OpenCode works with.
const SERVERS = {
  ollama: { name: 'Ollama', url: 'http://127.0.0.1:11434' },
  lmstudio: { name: 'LM Studio', url: 'http://127.0.0.1:1234' },
};
// Models that can use tools, by the graphics memory they need (sizes of ollama.com).
const ADVISED = [
  { model: 'devstral-small-2:24b', size: 15, text: 'fait pour les agents de code' },
  { model: 'qwen3-coder:30b', size: 19, text: 'fort en code, remplit une carte de 20 Go' },
  { model: 'gpt-oss:20b', size: 14, text: 'le plus léger et rapide' },
];
// Ollama's own default is too short for an agent: it forgets the request.
const CONTEXT = 32768;
const NAME = /^[\w.-]+(\/[\w.-]+)*(:[\w.-]+)?$/;
const PREFIX = 'brique-';

class Locale {
  constructor({ prefs, send = () => {}, servers = SERVERS } = {}) {
    this.prefs = prefs;
    this.send = send;
    this.servers = servers;
    this.pulling = null;
  }

  chosen() {
    const c = this.prefs.get('locale');
    return c && this.servers[c.server] && NAME.test(c.model || '') ? c : null;
  }

  async ask(server, route, body, timeout = 1500) {
    const res = await fetch(`${this.servers[server].url}${route}`, { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(timeout) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message || data.error || `${this.servers[server].name} a répondu ${res.status}`);
    return data;
  }

  async info() {
    const found = await Promise.all(Object.keys(this.servers).map(async (id) => {
      try {
        const names = id === 'ollama' ? (await this.ask(id, '/api/tags')).models.map((m) => m.name) : (await this.ask(id, '/v1/models')).data.map((m) => m.id);
        return { id, name: this.servers[id].name, models: names.filter((n) => NAME.test(n) && !n.startsWith(PREFIX) && !/embed/i.test(n)) };
      } catch { return null; }
    }));
    return { servers: found.filter(Boolean), chosen: this.chosen(), advised: ADVISED, pulling: this.pulling };
  }

  async choose(server, model) {
    if (!server) { this.prefs.set('locale', null); return null; }
    if (!this.servers[server] || !NAME.test(model || '')) throw new Error('Modèle inconnu.');
    let used = model;
    if (server === 'ollama') {
      used = `${PREFIX}${model.replace(/[/:]/g, '-')}`;
      try { await this.ask(server, '/api/create', { model: used, from: model, parameters: { num_ctx: CONTEXT }, stream: false }, 60000); } catch (err) {
        throw new Error(`Ollama n’a pas pu préparer ${model} : ${err.message}`);
      }
    }
    this.prefs.set('locale', { server, model, used });
    return this.chosen();
  }

  // Ollama downloads a model: { model, percent } on the way ('locale:progress').
  async pull(model) {
    if (!NAME.test(model || '')) throw new Error('Modèle inconnu.');
    if (this.pulling) throw new Error('Un téléchargement est déjà en cours.');
    this.pulling = { model, percent: 0 };
    this.send('locale:progress', this.pulling);
    try {
      const res = await fetch(`${this.servers.ollama.url}/api/pull`, { method: 'POST', body: JSON.stringify({ model }) });
      let rest = '';
      for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
        const lines = (rest + part).split('\n');
        rest = lines.pop();
        for (const line of lines.filter(Boolean)) {
          const said = JSON.parse(line);
          if (said.error) throw new Error(said.error);
          const percent = said.total ? Math.floor((100 * (said.completed || 0)) / said.total) : this.pulling.percent;
          if (percent === this.pulling.percent) continue;
          this.pulling = { model, percent };
          this.send('locale:progress', this.pulling);
        }
      }
      if (!res.ok) throw new Error(`Ollama a répondu ${res.status}`);
    } finally {
      this.pulling = null;
      this.send('locale:progress', null);
    }
    return this.choose('ollama', model);
  }

  // What OpenCode starts with.
  env() {
    const c = this.chosen();
    if (!c) return {};
    const model = c.used || c.model;
    return {
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        model: `pc/${model}`, small_model: `pc/${model}`,
        provider: { pc: { npm: '@ai-sdk/openai-compatible', name: 'Sur ce PC', options: { baseURL: `${this.servers[c.server].url}/v1`, apiKey: 'pc' }, models: { [model]: { name: c.model, tool_call: true, limit: { context: CONTEXT, output: 8192 } } } } },
      }),
    };
  }
}

module.exports = { Locale, CONTEXT };
