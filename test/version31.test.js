const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const depot = require('../src/main/depot');
const { GitHub } = require('../src/main/github');
const { tmpDir } = require('./tmp');

async function repository() {
  const dir = tmpDir();
  const git = (...args) => depot.must(dir, args);
  await git('init', '-q', '-b', 'main');
  await git('config', 'user.name', 'Test');
  await git('config', 'user.email', 'test@example.org');
  await git('config', 'commit.gpgsign', 'false');
  const write = (file, data) => fs.writeFileSync(path.join(dir, file), data);
  write('first', 'one');
  await depot.commit(dir, 'first', {}, ['first']);
  return { dir, git, write };
}

test('selected paths are literal and do not include other staged changes', async () => {
  const { dir, git, write } = await repository();
  write('staged', 'other');
  await git('add', 'staged');
  write('[a].txt', 'selected');
  write('a.txt', 'other');
  await depot.commit(dir, 'selection', {}, ['[a].txt']);
  assert.equal((await git('show', '--pretty=', '--name-only', 'HEAD')).trim(), '[a].txt');
  assert.equal((await git('diff', '--cached', '--name-only')).trim(), 'staged');
  write('.env', 'example');
  for (const files of [[], ['.env'], ['unknown']]) await assert.rejects(depot.commit(dir, 'no', {}, files));
  fs.unlinkSync(path.join(dir, 'first'));
  await depot.commit(dir, 'removed', {}, ['first']);
  assert.equal((await git('diff', '--cached', '--name-only')).trim(), 'staged');
});

test('switch refuses dirty changes, preserves history and supports new branches', async () => {
  const { dir, write } = await repository();
  await depot.switchBranch(dir, 'feature/login', true);
  assert.equal((await depot.info(dir)).branch, 'feature/login');
  await depot.switchBranch(dir, 'main', false);
  assert.equal((await depot.overview(dir)).history.length, 1);
  write('first', 'two');
  await assert.rejects(depot.switchBranch(dir, 'feature/login', false), /changements/);
  assert.equal((await depot.info(dir)).branch, 'main');
});

test('issues exclude PRs, Actions are scoped, PR requires the published head', async () => {
  const { dir, git } = await repository();
  await git('remote', 'add', 'origin', 'https://github.com/example/project.git');
  const gh = new GitHub();
  const head = (await git('rev-parse', 'HEAD')).trim();
  let sha = 'stale';
  gh.api = async (endpoint) => {
    if (endpoint.includes('/issues?')) return [{ number: 2, title: 'Bug' }, { pull_request: {} }];
    if (endpoint.endsWith('branch=main')) return { workflow_runs: [{ name: 'CI', conclusion: 'success' }] };
    return { object: { sha } };
  };
  gh.call = async (method, endpoint, data) => {
    assert.equal(method, 'POST');
    assert.equal(endpoint, 'repos/example/project/pulls');
    assert.equal(data.head, 'main');
    return '{"html_url":"https://github.com/example/project/pull/1"}';
  };
  assert.equal((await gh.collaboration(dir, 'issues')).length, 1);
  assert.equal((await gh.collaboration(dir, 'runs'))[0].name, 'CI');
  const options = { base: 'release', head: 'main', title: 'Ready' };
  await assert.rejects(gh.collaboration(dir, 'pr', options), /Envoie/);
  sha = head;
  assert.match(await gh.collaboration(dir, 'pr', options), /pull\/1$/);
});

// A repository with one commit already online, and the main button.
async function online() {
  const made = await repository();
  const bare = path.join(tmpDir(), 'o.git');
  await made.git('init', '-q', '--bare', '-b', 'main', bare);
  await made.git('remote', 'add', 'origin', bare);
  await made.git('push', '-q', '-u', 'origin', 'main');
  const gh = new GitHub();
  gh.account = async () => null;
  gh.auth = async () => null;
  const there = async () => (await made.git('ls-tree', '-r', '--name-only', 'origin/main')).trim().split('\n');
  return { ...made, there, send: (files = null, at = made.dir) => gh.send(at, 'p', 'message', null, files) };
}

test('everything leaves, even past what the list shows', async () => {
  const { dir, write, there, send } = await online();
  for (let i = 0; i < 620; i += 1) write(`f${i}`, '1');
  const g = await depot.info(dir);
  assert.equal(g.files.length, 500);
  assert.equal(g.total, 620);
  await send();
  assert.equal((await there()).length, 621);
  assert.equal((await depot.info(dir)).total, 0);
});

test('hundreds of chosen files with long names', async () => {
  const { dir, write, there, send } = await online();
  fs.mkdirSync(path.join(dir, 'dossier/assez/long/pour/depasser/la/limite'), { recursive: true });
  const names = Array.from({ length: 480 }, (_, i) => `dossier/assez/long/pour/depasser/la/limite/un nom de fichier vraiment long ${i}.js`);
  names.forEach((f) => write(f, '1'));
  await send(names.slice(1));
  assert.equal((await there()).length, 480);
  assert.deepEqual((await depot.info(dir)).files.map((f) => f.file), names.slice(0, 1));
});

test('commits already made leave when only a key, or nothing chosen, is left', async () => {
  const { dir, git, write, there, send } = await online();
  write('deux', '2');
  await git('add', 'deux');
  await git('commit', '-qm', 'deux');
  write('.env', 'K=1');
  assert.deepEqual((await send()).secrets, ['.env']);
  assert.deepEqual(await there(), ['deux', 'first']);
  write('trois', '3');
  await assert.rejects(send([]), /au moins un fichier/);
  await depot.commit(dir, 'trois', {}, ['trois']);
  write('quatre', '4');
  await send([]);
  assert.deepEqual(await there(), ['deux', 'first', 'trois']);
  assert.equal((await depot.info(dir)).total, 2);
});

test('a project in a folder of a repository, all or chosen', async () => {
  const { dir, write, there, send } = await online();
  const sous = path.join(dir, 'sous');
  fs.mkdirSync(sous);
  ['sous/un', 'sous/deux', 'sous/trois', 'dehors'].forEach((f) => write(f, '1'));
  await send(['sous/un'], sous);
  assert.deepEqual(await there(), ['first', 'sous/un']);
  await send(null, sous);
  assert.deepEqual(await there(), ['first', 'sous/deux', 'sous/trois', 'sous/un']);
});

test('a merge ends with every file, a part of them is refused before anything changes', async () => {
  const { dir, git, write, send } = await online();
  await git('switch', '-qc', 'x');
  write('first', 'x');
  await git('commit', '-qam', 'x');
  await git('switch', '-q', 'main');
  write('first', 'm');
  await git('commit', '-qam', 'm');
  await depot.git(dir, ['merge', 'x']);
  write('first', 'les deux');
  write('autre', '1');
  const before = await git('status', '--porcelain');
  await assert.rejects(send(['first']), /fusion est en cours/);
  assert.equal(await git('status', '--porcelain'), before);
  await send();
  assert.equal((await git('log', '-1', '--format=%P')).trim().split(' ').length, 2);
  assert.equal((await depot.info(dir)).ahead, 0);
});

test('what a check of the project says is kept, all or chosen', { skip: process.platform === 'win32' }, async () => {
  const { dir, write, send } = await online();
  fs.writeFileSync(path.join(dir, '.git/hooks/pre-commit'), '#!/bin/sh\necho "a.js: ligne 12"\necho "b.js: ligne 3"\necho "2 problemes"\necho "erreur"\nexit 1\n', { mode: 0o755 });
  write('first', '2');
  await assert.rejects(send(), /a\.js: ligne 12/);
  await assert.rejects(send(['first']), /a\.js: ligne 12/);
});

test('removed files and keys already followed', async () => {
  const { dir, git, write, there, send } = await online();
  write('.env', 'K=1');
  write('a', '1');
  await git('add', '-A');
  await git('commit', '-qm', 'suivis');
  write('.env', 'K=2');
  await git('rm', '-q', 'a');
  const of = async (name) => (await depot.info(dir)).files.find((f) => f.file === name);
  assert.equal((await of('.env')).sensitive, true);
  await send(['a']);
  assert.deepEqual(await there(), ['.env', 'first']);
  fs.unlinkSync(path.join(dir, '.env'));
  assert.ok(!(await of('.env')).sensitive);
  await send(['.env']);
  assert.deepEqual(await there(), ['first']);
});
