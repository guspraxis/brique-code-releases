// The project's own Git repository (never Brique's hidden one): what changed, commit, pull, push. GitHub's program signs
// in (github.js, given as `auth`), else the person's own Git (its window opens by itself the first time).
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const { hideFromGit, HIDDEN } = require('./linked');
const { findOnPath } = require('./paths');

const SECRET = /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|(secrets?|credentials)\.json|id_(rsa|ed25519)[^/]*|[^/]*\.(pem|key|p12|pfx))$/i;

function git(dir, args, { timeout = 30000, auth = null, input = null } = {}) {
  return new Promise((resolve) => {
    const child = execFile(findOnPath('git') || 'git', ['-c', 'core.quotepath=off', ...(auth?.args || []), ...args], {
      cwd: dir, windowsHide: true, timeout, maxBuffer: 32 * 1024 * 1024, env: { ...(auth?.env || process.env), GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
    }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || err?.message || ''), late: Boolean(err?.killed) }));
    if (input === null) return;
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
  });
}

// Git's own words, in plain French.
function explain({ err, late }) {
  if (late) return 'Git n’a pas répondu à temps : réessaie.';
  if (/spawn .*ENOENT/.test(err)) return 'Git n’est pas installé sur ce PC.';
  if (/GH001|exceeds GitHub's file size limit/i.test(err)) return 'Un fichier dépasse 100 Mo : GitHub n’en veut pas. Demande à une IA de le sortir du dépôt.';
  if (/GH013|push protection/i.test(err)) return 'GitHub a refusé l’envoi : il a vu une clé dans un fichier, ou une règle du dépôt l’interdit.';
  if (/GH007/.test(err)) return 'GitHub a refusé l’envoi : il montrerait ton adresse e-mail privée. Change ce réglage sur github.com/settings/emails.';
  if (/not found|does not exist|correct access rights/i.test(err) && /repositor/i.test(err)) return 'Ce dépôt n’existe pas, ou ton compte n’y a pas accès.';
  if (/could not read Username|Authentication failed|403|Permission denied|terminal prompts disabled/i.test(err)) return 'GitHub refuse la connexion : connecte-toi à GitHub, et vérifie que ton compte a le droit d’écrire dans ce dépôt.';
  if (/Could not resolve host|unable to access|Connection/i.test(err)) return 'Pas de connexion à GitHub : vérifie internet.';
  if (/fetch first|non-fast-forward|rejected/i.test(err)) return 'Le dépôt en ligne a des nouveautés : clique « Récupérer » d’abord.';
  if (/CONFLICT|could not apply/i.test(err)) return 'Les mêmes lignes ont changé en ligne et ici. Rien n’a été changé : demande à une IA de récupérer les nouveautés (git pull) et de régler le conflit.';
  if (/HEAD detached|not a symbolic ref|not currently on a branch/i.test(err)) return 'Le projet n’est sur aucune branche Git : demande à une IA de revenir sur la branche principale, puis renvoie.';
  return err.trim().split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300) || 'Git a échoué.';
}

async function must(dir, args, opts) {
  const r = await git(dir, args, opts);
  if (!r.ok) throw new Error(explain({ err: `${r.err}\n${r.out}`, late: r.late }));
  return r.out;
}

// https://github.com/moi/projet from any of its addresses.
function webPage(remote) {
  const m = /^(?:https:\/\/(?:[^@/]+@)?|git@|ssh:\/\/git@)([\w.-]+)[:/](.+?)(?:\.git)?\/?$/.exec(remote || '');
  return m ? `https://${m[1]}/${m[2]}` : null;
}

// What changed in the project: { head, files }. Their paths start from the top of the repository.
async function changed(dir) {
  const status = (await must(dir, ['status', '--porcelain=v1', '--no-renames', '-z', '--branch', '--untracked-files=all', '--', '.'])).split('\0');
  const head = status[0].replace(/^## /, '');
  const files = [];
  for (let i = 1; i < status.length; i += 1) {
    if (!status[i]) continue;
    const code = status[i].slice(0, 2);
    const file = status[i].slice(3);
    const f = { file, state: /[?A]/.test(code) ? 'nouveau' : /D/.test(code) ? 'supprimé' : 'modifié' };
    if (SECRET.test(file) && f.state !== 'supprimé') f.sensitive = true;
    if (code === 'D ') f.gone = true; // already removed from Git's list
    files.push(f);
  }
  return { head, files };
}

async function info(dir) {
  const inside = await git(dir, ['rev-parse', '--show-toplevel']);
  if (!inside.ok) return { git: false };
  const { head, files } = await changed(dir);
  const remote = (await git(dir, ['config', '--get', 'remote.origin.url'])).out.trim();
  const count = (name) => Number(new RegExp(`${name} (\\d+)`).exec(head)?.[1] || 0);
  const commits = Number((await git(dir, ['rev-list', '--count', 'HEAD'])).out.trim() || 0);
  return {
    git: true, branch: head.replace(/^No commits yet on /, '').split('...')[0].split(' ')[0], files: files.slice(0, 500), total: files.length,
    ahead: head.includes('...') ? count('ahead') : commits, commits, behind: count('behind'), page: webPage(remote), remote: Boolean(remote),
    name: (await git(dir, ['config', 'user.name'])).out.trim(), email: (await git(dir, ['config', 'user.email'])).out.trim(),
  };
}

async function start(dir) {
  if ((await git(dir, ['rev-parse', '--git-dir'])).ok) return;
  await must(dir, ['init', '-q', '-b', 'main']);
  hideFromGit(dir, HIDDEN);
}

function saved(r) {
  if (r.ok) return;
  const said = `${r.err}\n${r.out}`.trim().split('\n').filter(Boolean).slice(-6).join('\n').slice(0, 600);
  throw new Error(r.late || /spawn .*ENOENT/.test(r.err) ? explain(r) : `Git n’a pas voulu enregistrer (souvent une vérification du projet qui échoue) :\n${said}`);
}

// files: only these ones, null for everything.
async function commit(dir, message, { name, email } = {}, files = null) {
  if (name && email) {
    if (!/^[^\n<>]{1,100}$/.test(name) || !/^[^\s<>]+@[^\s<>]+$/.test(email)) throw new Error('Nom ou adresse invalide.');
    await must(dir, ['config', 'user.name', name]);
    await must(dir, ['config', 'user.email', email]);
  }
  const text = String(message || '').trim();
  if (!text) throw new Error('Écris en quelques mots ce qui a changé.');
  if (files !== null) {
    if (!Array.isArray(files) || !files.length) throw new Error('Choisis au moins un fichier.');
    const now = new Map((await changed(dir)).files.map((f) => [f.file, f]));
    if (files.some((f) => !now.has(f))) throw new Error('Les fichiers ont changé entre-temps : regarde la liste, puis recommence.');
    if (files.some((f) => now.get(f).sensitive && now.get(f).state === 'nouveau')) throw new Error('Ce fichier ressemble à une clé : Brique ne l’envoie pas.');
    for (const ref of ['MERGE_HEAD', 'CHERRY_PICK_HEAD']) {
      if ((await git(dir, ['rev-parse', '-q', '--verify', ref])).ok) throw new Error('Une fusion est en cours : coche tous les fichiers pour la terminer.');
    }
    const top = (await must(dir, ['rev-parse', '--show-toplevel'])).trim();
    // Given on the input: hundreds of names do not fit in a Windows command.
    const only = (list) => ({ timeout: 180000, input: list.join('\0') });
    const from = ['--pathspec-from-file=-', '--pathspec-file-nul'];
    const add = files.filter((f) => !now.get(f).gone);
    if (add.length) await must(top, ['--literal-pathspecs', 'add', '-A', ...from], only(add));
    // --only leaves out what was already staged beside them.
    saved(await git(top, ['--literal-pathspecs', 'commit', '-q', '--only', '-m', text, ...from], only(files)));
    return { done: true, secrets: [] };
  }
  await must(dir, ['add', '-A', '--', '.']);
  // A key never leaves by accident: a new file that looks like one stays out.
  const secrets = (await must(dir, ['diff', '--cached', '--name-only', '--diff-filter=ACR', '-z'])).split('\0').filter((f) => SECRET.test(f));
  if (secrets.length) {
    const top = (await must(dir, ['rev-parse', '--show-toplevel'])).trim();
    const known = (await git(dir, ['rev-parse', '-q', '--verify', 'HEAD'])).ok;
    await must(top, known ? ['reset', '-q', '--', ...secrets] : ['rm', '-q', '--cached', '--', ...secrets]);
  }
  if ((await git(dir, ['diff', '--cached', '--quiet'])).ok) return { done: false, secrets };
  saved(await git(dir, ['commit', '-q', '-m', text], { timeout: 180000 }));
  return { done: true, secrets };
}

const sending = (dir, auth) => git(dir, ['push', '-q', '-u', 'origin', 'HEAD'], { timeout: 600000, auth });
// noreply: GitHub's private address of the account, put on the commit when GitHub refuses to show the real one.
async function push(dir, auth, { noreply = null } = {}) {
  await must(dir, ['symbolic-ref', '--short', 'HEAD']);
  let r = await sending(dir, auth);
  if (!r.ok && /GH007/.test(r.err) && noreply) {
    const unsent = Number((await git(dir, ['rev-list', '--count', 'HEAD', '--not', '--remotes=origin'])).out.trim());
    if (unsent === 1) {
      await must(dir, ['config', 'user.email', noreply]);
      await must(dir, ['commit', '-q', '--amend', '--only', '--no-edit', '--reset-author', '--no-verify']);
      r = await sending(dir, auth);
    }
  }
  // Something new online: taken first, then sent.
  if (!r.ok && /fetch first|non-fast-forward/i.test(r.err)) {
    await pull(dir, auth);
    r = await sending(dir, auth);
  }
  if (!r.ok) throw new Error(explain({ err: `${r.err}\n${r.out}`, late: r.late }));
}

async function clone(url, dir, auth) {
  try { await must(path.dirname(dir), ['clone', '-q', '--', url, dir], { timeout: 900000, auth }); } catch (err) { fs.rmSync(dir, { recursive: true, force: true }); throw err; }
}

async function pull(dir, auth) {
  // Just linked to a repository that already exists: no branch followed yet.
  const follows = (await git(dir, ['rev-parse', '-q', '--verify', '@{u}'])).ok;
  const from = follows ? [] : ['origin', (await must(dir, ['symbolic-ref', '--short', 'HEAD'])).trim()];
  const r = await git(dir, ['pull', '-q', '--rebase', '--autostash', ...from], { timeout: 180000, auth });
  if (r.ok) return;
  const at = (await git(dir, ['rev-parse', '--git-path', 'rebase-merge'])).out.trim();
  if (at && fs.existsSync(path.resolve(dir, at))) await git(dir, ['rebase', '--abort']);
  throw new Error(explain({ err: `${r.err}\n${r.out}`, late: r.late }));
}

async function connect(dir, url) {
  const address = String(url || '').trim();
  if (!/^(https:\/\/[\w.-]+\/[\w./~-]+|git@[\w.-]+:[\w./~-]+)$/.test(address)) throw new Error('Colle l’adresse du dépôt, par exemple https://github.com/moi/mon-projet');
  const known = (await git(dir, ['remote', 'get-url', 'origin'])).ok;
  await must(dir, ['remote', known ? 'set-url' : 'add', 'origin', address]);
}

// The name and address of the commits, from the GitHub account, only here and only when missing. GitHub's « noreply »
// address: the real one stays private.
async function identity(dir, { login, id, name }) {
  for (const [key, value] of [['user.name', name], ['user.email', `${id}+${login}@users.noreply.github.com`]]) {
    if (!(await git(dir, ['config', key])).out.trim()) await must(dir, ['config', key, value]);
  }
}

// A project inside a bigger repository would send all of it.
async function ownRepository(dir) {
  const top = (await must(dir, ['rev-parse', '--show-toplevel'])).trim();
  const real = (d) => fs.realpathSync.native(path.resolve(d));
  if (real(top) !== real(dir)) throw new Error(`Ce projet est rangé dans un autre dépôt Git (${top}) : Brique n’en crée pas un nouveau.`);
}

// The files that look like keys in what is, or was, online: read again there first.
async function keysOnline(dir, auth) {
  if ((await must(dir, ['rev-parse', '--is-shallow-repository'])).trim() === 'true') throw new Error('Ce dépôt n’a pas tout son historique sur ce PC : Brique ne peut pas vérifier qu’il ne contient pas de clé.');
  await must(dir, ['fetch', '-q', 'origin', '+refs/heads/*:refs/remotes/origin/*'], { timeout: 180000, auth });
  const names = await must(dir, ['log', '--format=', '--name-only', '-m', '-z', 'HEAD', '--remotes=origin', '--tags'], { timeout: 60000 });
  return [...new Set(names.split(/[\0\n]/).filter((f) => SECRET.test(f)))];
}

// A message for the next commit: what was asked since the last one, else the files.
const PLAIN = /^(Début de|Retour à|Version( |$)|Avant )/;
async function suggest(dir, versions = []) {
  const g = await info(dir);
  if (!g.commits) return 'Première version';
  const last = Number((await must(dir, ['log', '-1', '--format=%ct'])).trim()) * 1000;
  const asked = [...new Set(versions.filter((v) => v.at > last && !PLAIN.test(v.message)).map((v) => v.message.trim()))].slice(0, 3);
  const files = g.files.map((f) => f.file).filter((f) => !SECRET.test(f));
  const text = asked.join(' ; ') || `Mise à jour de ${files.slice(0, 3).map((f) => path.posix.basename(f)).join(', ')}${files.length > 3 ? '…' : ''}`;
  return text.length > 120 ? `${text.slice(0, 119)}…` : text;
}

async function overview(dir) {
  const g = await info(dir);
  const branches = (await must(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'])).trim().split('\n').filter(Boolean);
  const history = g.commits ? (await must(dir, ['log', '-25', '--format=%h  %as  %s'])).trim().split('\n') : [];
  return { branches, history };
}

async function switchBranch(dir, branch, create) {
  await ownRepository(dir);
  if (typeof branch !== 'string' || !branch || branch.startsWith('-') || branch.includes('@{') ||
      !(await git(dir, ['check-ref-format', 'refs/heads/' + branch])).ok) throw new Error('Nom de branche invalide.');
  if ((await must(dir, ['status', '--porcelain', '--untracked-files=all'])).trim()) throw new Error('Enregistre tes changements avant de changer de branche.');
  if (!create && !(await git(dir, ['show-ref', '--verify', '--quiet', 'refs/heads/' + branch])).ok) throw new Error('Branche locale inconnue.');
  await must(dir, ['switch', '--no-overwrite-ignore', '--no-guess', ...(create ? ['-c'] : []), branch]);
}

module.exports = { overview, switchBranch, git, must, info, start, commit, push, clone, pull, connect, identity, ownRepository, keysOnline, suggest, webPage, explain, SECRET };
