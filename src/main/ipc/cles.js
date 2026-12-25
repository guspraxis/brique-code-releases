// « Clés » (../cles.js), on the PC only.
const { clipboard } = require('electron');
const projects = require('../projects');
const { Cles, KNOWN, inEnv, shelter } = require('../cles');

function register(ctx) {
  const { handle } = ctx;
  const cles = ctx.cles = new Cles({ prefs: ctx.prefs, secrets: { get: (n) => ctx.secrets.get(n), set: (n, v) => ctx.secrets.set(n, v) } });
  const tell = (channel, payload) => { if (ctx.win && !ctx.win.isDestroyed()) ctx.win.webContents.send(channel, payload); };
  cles.on('change', () => tell('cles:change', cles.list()));
  cles.on('asks', (list) => tell('cles:asks', list));
  const project = (id) => { const p = projects.get(id); if (!p) throw new Error('Projet introuvable.'); return p; };

  handle('cles:list', () => cles.list());
  handle('cles:known', () => KNOWN.map(({ name, variable, page, hint }) => ({ name, variable, page, hint })));
  handle('cles:add', (spec, value, projectId) => cles.add(spec || {}, value, projectId ? project(projectId).id : null));
  handle('cles:replace', (id, value) => { cles.replace(id, value); });
  handle('cles:link', (id, projectId, on) => { cles.link(id, project(projectId).id, on === true); });
  handle('cles:remove', (id) => { cles.remove(id); });
  handle('cles:check', (id) => cles.check(id));
  // To put a site online elsewhere. Gone from the clipboard a minute later, if it is still there.
  handle('cles:copy', (id) => {
    const value = cles.value(id);
    if (!value) throw new Error('Cette clé n’est plus lisible : change-la.');
    clipboard.writeText(value);
    setTimeout(async () => { if (await clipboard.readText() === value) clipboard.writeText(''); }, 60000).unref();
  });
  handle('cles:asks', () => cles.asks());
  handle('cles:answer', (id, given) => cles.answer(id, given));
  handle('cles:env', (projectId) => [...new Set(inEnv(project(projectId).dir).map((f) => f.variable))]);
  handle('cles:shelter', (projectId) => shelter(cles, project(projectId)));
}

module.exports = { register };
