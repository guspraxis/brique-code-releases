// « Mettre en ligne »: the project's site on GitHub Pages, in a public repository of its own that holds the finished
// site only, never the project.
const fs = require('fs');
const os = require('os');
const path = require('path');
const depot = require('./depot');
const { projectCommands } = require('./commands');
const { runCommand } = require('./espaces');

const LEFT = /^(\..*|node_modules|equipe|memoire-ia|pieces-jointes|AGENTS\.md|CLAUDE\.md|GEMINI\.md|opencode\.json|brique\.json.*)$/i;
const KEY = /\bsk-ant-[\w-]{20,}|\bsk-(?:proj-)?[\w-]{32,}|\bgh[pousr]_\w{30,}|\bgithub_pat_\w{30,}|\b[sr]k_live_\w{20,}|\bAKIA[0-9A-Z]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const MAX = 900 * 1024 * 1024; // GitHub Pages takes 1 GB
const WAIT = 4 * 60 * 1000;

const withPage = (dir, names) => names.map((n) => path.join(dir, n)).find((d) => fs.existsSync(path.join(d, 'index.html')));

// The folder of the finished site, built first when the project has a build.
async function finished(dir, say = () => {}) {
  const build = projectCommands(dir).find((c) => c.label === 'Construire')?.command;
  if (build) {
    const tool = build.split(' ')[0];
    if (!fs.existsSync(path.join(dir, 'node_modules'))) {
      say('Installation de ce qu’il faut au site…');
      const r = await runCommand(`${tool} install`, dir, { timeout: 10 * 60000 });
      if (!r.ok) throw new Error(`L’installation a échoué :\n${r.output.trim().slice(-600)}`);
    }
    say('Construction du site…');
    const script = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, '')).scripts.build;
    // A site of GitHub Pages lives in a folder: its files are asked from where the page is.
    const base = /\bvite build\s*$/.test(script) ? `${tool === 'npm' ? ' --' : ''} --base=./` : '';
    const r = await runCommand(`${build}${base}`, dir, { timeout: 10 * 60000 });
    if (!r.ok) throw new Error(`La construction du site a échoué. Demande à une IA de la réparer :\n${r.output.trim().slice(-600)}`);
    const out = withPage(dir, ['dist', 'build', 'out', '_site', 'public']);
    if (out) return { folder: out, built: true };
  }
  const folder = withPage(dir, ['', 'public', 'site', 'docs', 'dist', 'src']);
  if (!folder) throw new Error('Il n’y a pas de page à mettre en ligne (index.html). Une app qui a besoin d’un serveur ou d’une base de données ne marche pas ici.');
  return { folder, built: false };
}

// Copied without what is not the site; the addresses that start at the root start at the page instead.
function copy(from, to, built) {
  let size = 0;
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(from, rel), { withFileTypes: true })) {
      const at = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink() || (rel ? /^\.|^node_modules$/.test(e.name) : LEFT.test(e.name)) || depot.SECRET.test(at)) continue;
      if (e.isDirectory()) { walk(at); continue; }
      const data = fs.readFileSync(path.join(from, at));
      size += data.length;
      if (size > MAX) throw new Error('Ce site est trop gros pour être mis en ligne ici (900 Mo au plus).');
      if (data.length < 5 * 1024 * 1024 && !data.includes(0) && KEY.test(data.toString('utf8'))) throw new Error(`Rien n’a été envoyé : il y a une clé secrète dans ${at}. Tout le monde pourrait la lire. Demande à une IA de la sortir du site.`);
      fs.mkdirSync(path.dirname(path.join(to, at)), { recursive: true });
      if (!/\.html?$/i.test(at)) { fs.writeFileSync(path.join(to, at), data); continue; }
      const up = '../'.repeat(at.split('/').length - 1) || './';
      fs.writeFileSync(path.join(to, at), data.toString('utf8').replace(/(\s(?:src|href)=["'])\/(?!\/)/g, `$1${up}`));
    }
  };
  walk('');
  fs.writeFileSync(path.join(to, '.nojekyll'), '');
  if (built && !fs.existsSync(path.join(to, '404.html'))) fs.copyFileSync(path.join(to, 'index.html'), path.join(to, '404.html'));
}

// known: what was put online before, { repo }. Returns { repo, url, ready }.
async function publish(project, github, known, { say = () => {}, guard = async () => {}, wait = WAIT, pause = 4000 } = {}) {
  const user = await github.account();
  if (!user) throw new Error('Connecte-toi d’abord à GitHub.');
  const { folder, built } = await finished(project.dir, say);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-site-'));
  try {
    copy(folder, dir, built);
    await guard(dir);
    say('Envoi sur GitHub…');
    const git = (args, opts) => depot.must(dir, args, opts);
    await git(['init', '-q', '-b', 'main']);
    await git(['config', 'gc.auto', '0']);
    await git(['config', 'maintenance.auto', 'false']);
    let repo = known?.repo;
    if (repo && !(await github.api(`repos/${repo}`).catch((err) => { if (/HTTP 404/.test(err.err)) return null; throw err; }))) repo = null;
    if (repo) await github.api('-X', 'PATCH', `repos/${repo}`, '-F', 'private=false');
    else repo = (await github.newRepo(`${project.name}-site`, { isPrivate: false })).full_name;
    await depot.connect(dir, `https://github.com/${repo}.git`);
    await depot.identity(dir, user);
    const auth = await github.auth(dir);
    const before = await depot.git(dir, ['fetch', '-q', '--depth', '1', 'origin', 'main'], { timeout: 180000, auth });
    if (before.ok) await git(['reset', '-q', '--soft', 'FETCH_HEAD']);
    await git(['add', '-A', '-f']);
    if (!(await depot.git(dir, ['diff', '--cached', '--quiet'])).ok) await git(['commit', '-q', '--no-verify', '-m', `Site de ${project.name}`]);
    await depot.push(dir, auth, { noreply: null });
    let page = await github.call('GET', `repos/${repo}/pages`).then(JSON.parse, () => null);
    if (!page) {
      const made = await github.call('POST', `repos/${repo}/pages`, { source: { branch: 'main', path: '/' } });
      page = made.trim() ? JSON.parse(made) : {};
    }
    const url = page.html_url || `https://${repo.split('/')[0].toLowerCase()}.github.io/${repo.split('/')[1]}/`;
    say('GitHub met le site en ligne…');
    const end = Date.now() + wait;
    const sent = (await git(['rev-parse', 'HEAD'])).trim();
    for (;;) {
      const b = await github.call('GET', `repos/${repo}/pages/builds/latest`).then(JSON.parse, () => null);
      if (b?.status === 'built' && b.commit === sent) return { repo, url, ready: true };
      if (b?.status === 'errored') throw new Error(`GitHub n’a pas réussi à mettre le site en ligne : ${b.error?.message || 'réessaie'}`);
      if (Date.now() > end) return { repo, url, ready: false };
      await new Promise((r) => setTimeout(r, pause));
    }
    // On Windows a git still closing holds the folder a moment: the site is online all the same.
  } finally { fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch(() => {}); }
}

// Off the web: no page any more, and its repository private.
async function remove(github, { repo }) {
  await github.call('DELETE', `repos/${repo}/pages`).catch((err) => { if (!/HTTP 404/.test(err.err)) throw err; });
  await github.api('-X', 'PATCH', `repos/${repo}`, '-F', 'private=true');
}

module.exports = { finished, copy, publish, remove };
