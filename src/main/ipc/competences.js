// « Skills » (../competences.js).
const { dialog, shell } = require('electron');
const competences = require('../competences');
const projects = require('../projects');
const { keysFor } = require('./terminals');

function register(ctx) {
  const { handle } = ctx;
  // The page again after each change.
  const change = (channel, fn) => handle(channel, async (...args) => { const done = await fn(...args); competences.forAgy(); return { ...competences.page(), done }; });
  handle('skills:page', () => competences.page());
  handle('skills:read', (id) => competences.read(id));
  handle('skills:look', (address) => competences.look(String(address || '')));
  handle('skills:vus', () => {
    const { check, SEES } = require('../skills-vus');
    // Tests: the fake AIs say nothing of themselves, only the files are looked at.
    const fake = process.env.BRIQUE_FAKE_AGENT ? { sees: Object.fromEntries(Object.keys(SEES).map((id) => [id, SEES.agy])) } : {};
    const project = require('../essai').ownProject();
    projects.writeAgentFiles(project);
    return check(project.dir, { env: (id) => keysFor(ctx, id), ...fake });
  });
  change('skills:save', (skill) => competences.save(skill || {}));
  change('skills:take', (address, chosen) => competences.take(String(address), Array.isArray(chosen) ? chosen : []));
  change('skills:share', (id) => competences.share(String(id)));
  change('skills:remove', (id) => competences.remove(String(id), (dir) => shell.trashItem(dir)));
  change('skills:rule', (text) => competences.addRule(String(text || '')));
  change('skills:unrule', (text) => competences.dropRule(String(text || '')));
  change('skills:folder', async () => {
    const fake = process.env.BRIQUE_FAKE_FOLDER;
    const { canceled, filePaths } = fake ? { canceled: false, filePaths: [fake] } : await dialog.showOpenDialog(ctx.win, { title: 'Choisis le dossier du skill (celui où il y a SKILL.md)', properties: ['openDirectory'] });
    return canceled || !filePaths[0] ? [] : competences.fromFolder(filePaths[0]);
  });
}

module.exports = { register };
