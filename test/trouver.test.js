const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./tmp');
const { find } = require('../src/main/trouver');

test('les dossiers de code du PC sont trouvés, le dernier changé d’abord, sans entrer dans les autres', async () => {
  const home = tmpDir('brique-pc-');
  const file = (rel) => { const f = path.join(home, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); };
  for (const f of ['Documents/index.html', 'Documents/site/package.json', 'Documents/site/sous/package.json', 'OneDrive/Bureau/jeu/project.godot', 'source/repos/App/App.sln', 'seul/.git/HEAD', 'AppData/x/package.json', '.cache/y/package.json', 'Documents/photos/a.png', 'brique/un/package.json']) file(f);
  const old = new Date(Date.now() - 1e8);
  for (const d of ['Documents/site', 'OneDrive/Bureau/jeu', 'source/repos/App']) fs.utimesSync(path.join(home, d), old, old);
  const got = await find({ home, disks: [], skip: [path.join(home, 'brique')] });
  assert.ok(got.all);
  assert.strictEqual(got.folders[0].name, 'seul');
  assert.deepStrictEqual(got.folders.map((f) => path.relative(home, f.dir).replace(/\\/g, '/')).sort(), ['Documents/site', 'OneDrive/Bureau/jeu', 'seul', 'source/repos/App']);
});
