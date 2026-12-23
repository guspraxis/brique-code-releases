// Envoie le code du dernier commit dans le dépôt public, sans l'historique : GitHub y fabrique et publie la version.
const { execFileSync } = require('child_process');

const DEPOT = process.env.BRIQUE_DEPOT || 'https://github.com/guspraxis/brique-code-releases';
const git = (...args) => execFileSync('git', args, { cwd: `${__dirname}/..`, encoding: 'utf8' }).trim();
const version = JSON.parse(git('show', 'HEAD:package.json')).version;

if (git('status', '--porcelain')) {
  console.error('Des changements ne sont pas commités.');
  process.exit(1);
}
git('fetch', '-q', DEPOT, 'main');
const avant = git('rev-parse', 'FETCH_HEAD');
const code = git('rev-parse', 'HEAD^{tree}');
if (git('rev-parse', `${avant}^{tree}`) === code) console.log('Déjà envoyé.');
else {
  if (JSON.parse(git('ls-tree', '--name-only', avant, 'package.json') ? git('show', `${avant}:package.json`) : '{}').version === version) {
    console.error(`La version ${version} est déjà envoyée : change le numéro dans package.json.`);
    process.exit(1);
  }
  const commit = git('commit-tree', code, '-p', avant, '-m', `Version ${version}`);
  git('push', '-q', DEPOT, `${commit}:refs/heads/main`);
  console.log(`Version ${version} envoyée. GitHub la publie dans environ 30 minutes.`);
}
