const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { Updater, plain } = require('../src/main/updater');

function fakeUpdater() {
  const u = new EventEmitter();
  u.checks = 0;
  u.installed = null;
  u.checkForUpdates = async () => { u.checks += 1; };
  u.quitAndInstall = (silent, run) => { u.installed = { silent, run }; };
  return u;
}

test('updater off in dev: no check, install refused', async () => {
  const up = new Updater({ updater: null, enabled: false, currentVersion: '1.0.0' });
  assert.equal(up.state.etat, 'off');
  up.start();
  assert.equal((await up.check()).etat, 'off');
  assert.throws(() => up.install(), /Aucune mise à jour/);
});

test('updater follows download then installs silently and restarts', async () => {
  const fake = fakeUpdater();
  const up = new Updater({ updater: fake, enabled: true, currentVersion: '1.0.0' });
  const seen = [];
  up.on('state', (s) => seen.push(s.etat));
  assert.equal(fake.autoDownload, true);
  assert.equal(fake.autoInstallOnAppQuit, true);
  await up.check();
  assert.equal(fake.checks, 1);
  fake.emit('checking-for-update');
  fake.emit('update-available', { version: '1.1.0' });
  fake.emit('download-progress', { percent: 42.4 });
  assert.equal(up.state.progres, 42);
  await up.check();
  assert.equal(fake.checks, 1, 'no second check while downloading');
  fake.emit('update-downloaded', { version: '1.1.0' });
  assert.equal(up.state.etat, 'ready');
  // A later failure does not hide the downloaded update.
  fake.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
  assert.equal(up.state.etat, 'ready');
  assert.deepEqual(seen.slice(0, 2), ['checking', 'downloading']);
  up.install();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fake.installed, { silent: true, run: true });
});

test('updater errors are said plainly', async () => {
  const fake = fakeUpdater();
  fake.checkForUpdates = async () => { throw new Error('HttpError: 404 Not Found latest.yml'); };
  const up = new Updater({ updater: fake, enabled: true, currentVersion: '1.0.0' });
  assert.equal((await up.check()).erreur, 'Aucune version de Brique en ligne pour l’instant.');
  assert.equal(plain(new Error('getaddrinfo ENOTFOUND api.github.com')), 'Pas de connexion à Internet.');
  fake.emit('update-not-available');
  assert.equal(up.state.etat, 'uptodate');
});

test('updater loaded at the first check only', async () => {
  const fake = fakeUpdater();
  let loads = 0;
  const up = new Updater({ load: () => { loads += 1; return fake; }, enabled: true, currentVersion: '1.0.0' });
  assert.equal(up.state.etat, 'idle');
  assert.equal(loads, 0);
  await up.check();
  await up.check();
  assert.equal(loads, 1);
  assert.equal(fake.checks, 2);
  assert.equal(fake.autoInstallOnAppQuit, true);
  fake.emit('update-downloaded', { version: '1.1.0' });
  assert.equal(up.state.etat, 'ready');
});
