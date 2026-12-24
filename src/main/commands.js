// The commands that test and start a project, read from its own files: the agents get them without searching.
const fs = require('fs');
const path = require('path');

function projectCommands(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
  const out = [];
  const add = (label, command) => out.push({ label, command });

  let scripts = {};
  try { scripts = JSON.parse(read('package.json').replace(/^\uFEFF/, '')).scripts || {}; } catch { /* no package.json, or a broken one */ }
  const tool = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lockb') || has('bun.lock') ? 'bun' : 'npm';
  const labels = { test: 'Tests', lint: 'Vérification', typecheck: 'Types', build: 'Construire', dev: 'Lancer', start: 'Lancer' };
  for (const [name, label] of Object.entries(labels)) {
    if (typeof scripts[name] !== 'string' || /no test specified/.test(scripts[name])) continue;
    if (name === 'start' && scripts.dev) continue;
    add(label, `${tool} run ${name}`);
  }

  const python = `${read('pyproject.toml')}\n${read('requirements.txt')}\n${read('requirements-dev.txt')}`;
  if (has('pytest.ini') || has('conftest.py') || has('tests/conftest.py') || /pytest/.test(python)) add('Tests', 'python -m pytest');
  else if (has('manage.py')) add('Tests', 'python manage.py test');
  if (has('manage.py')) add('Lancer', 'python manage.py runserver');
  if (has('Cargo.toml')) add('Tests', 'cargo test');
  if (has('go.mod')) add('Tests', 'go test ./...');
  if (has('pom.xml')) add('Tests', 'mvn test');
  if (has('gradlew')) add('Tests', process.platform === 'win32' ? '.\\gradlew.bat test' : './gradlew test');
  if (has('composer.json') && (has('phpunit.xml') || has('phpunit.xml.dist'))) add('Tests', 'vendor/bin/phpunit');
  let names = [];
  try { names = fs.readdirSync(dir); } catch { /* unreadable */ }
  if (names.some((n) => /\.slnx?$/i.test(n))) add('Tests', 'dotnet test');
  if (!out.some((c) => c.label === 'Tests') && /^test:/m.test(read('Makefile'))) add('Tests', 'make test');
  if (!out.some((c) => c.label === 'Lancer')) {
    const script = ['main.py', 'app.py', 'run.py'].find((f) => has(f));
    if (script) add('Lancer', `python ${script}`);
    else if (has('Cargo.toml')) add('Lancer', 'cargo run');
    else if (has('main.go')) add('Lancer', 'go run .');
  }
  return out;
}

module.exports = { projectCommands };
