// Automatic updates: the installed Brique looks for a newer version on GitHub Releases (guspraxis/brique-code-releases,
// public), downloads it in the background and tells the window. The person restarts when they
// want; a downloaded update is also installed when Brique quits.
// Only in the installed app (app.isPackaged): `npm start` and the tests never look.
const { EventEmitter } = require('events');

const CHECK_MS = 6 * 60 * 60 * 1000;

class Updater extends EventEmitter {
  // updater: electron-updater's autoUpdater (tests pass a fake), or load: gives it at the first check (it takes about
  // 0.3 s to load: never before the window shows). enabled: false in dev and tests.
  // beforeInstall(): Brique's own shutdown (Plays stopped, agents closed…), awaited before the installer takes over:
  // quitAndInstall quits without the usual « window-all-closed » steps.
  // source: 'dossier' (local-updates.js, the build folder of this PC) or 'github'.
  constructor({ updater = null, load = null, enabled, log, currentVersion, beforeInstall = null, source = 'github' }) {
    super();
    // The build folder is on this PC and cheap to read: every 30 minutes; GitHub every 6 hours.
    this.everyMs = source === 'dossier' ? 30 * 60 * 1000 : CHECK_MS;
    this.load = load;
    this.beforeInstall = beforeInstall;
    this.enabled = Boolean(enabled && (updater || load));
    this.log = log;
    // etat: 'off' (dev), 'idle', 'checking', 'downloading', 'ready', 'uptodate', 'error'.
    this.state = { etat: this.enabled ? 'idle' : 'off', version: currentVersion, nouvelle: null, progres: 0, erreur: null, verifie: null, source };
    if (this.enabled && updater) this.wire(updater);
  }

  wire(updater) {
    this.updater = updater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on('checking-for-update', () => this.set({ etat: 'checking', erreur: null }));
    updater.on('update-available', (info) => this.set({ etat: 'downloading', nouvelle: info?.version || null, progres: 0 }));
    updater.on('update-not-available', () => this.set({ etat: 'uptodate', verifie: Date.now() }));
    updater.on('download-progress', (p) => this.set({ etat: 'downloading', progres: Math.round(p?.percent || 0) }));
    updater.on('update-downloaded', (info) => {
      this.set({ etat: 'ready', nouvelle: info?.version || this.state.nouvelle, progres: 100, verifie: Date.now() });
      this.log?.info('mise-a-jour-prete', { version: this.state.nouvelle });
    });
    updater.on('error', (error) => {
      // The install under way failed (installer removed, refused): not a failed check, see installFailed.
      if (this.installing) { this.installFailed(error); return; }
      this.set({ etat: 'error', erreur: plain(error), verifie: Date.now() });
      this.log?.warn('mise-a-jour', { message: String(error?.message || error) });
    });
  }

  // Out of « prête » (set() keeps it for a failed check) into an error the page shows, and « Redémarrer » can be
  // pressed again once the update is found again (else it did nothing at all).
  installFailed(error) {
    this.installing = false;
    this.log?.warn('mise-a-jour-installation', { message: String(error?.message || error) });
    const version = this.state.nouvelle ? ` ${this.state.nouvelle}` : '';
    this.state = { ...this.state, etat: 'error', erreur: `La mise à jour${version} n’a pas pu s’installer. Ferme Brique puis rouvre-le pour réessayer.` };
    this.emit('state', this.state);
  }

  set(changes) {
    // A failed later check does not hide an update already downloaded.
    if (this.state.etat === 'ready' && changes.etat && changes.etat !== 'ready') return;
    this.state = { ...this.state, ...changes };
    this.emit('state', this.state);
  }

  start() {
    if (!this.enabled) return;
    this.check();
    this.timer = setInterval(() => this.check(), this.everyMs);
    this.timer.unref?.();
  }

  async check() {
    if (!this.enabled) return this.state;
    if (this.state.etat === 'ready' || this.state.etat === 'checking' || this.state.etat === 'downloading') return this.state;
    try {
      if (!this.updater) this.wire(this.load());
      await this.updater.checkForUpdates();
    } catch (error) {
      this.set({ etat: 'error', erreur: plain(error), verifie: Date.now() });
    }
    return this.state;
  }

  // Restarts Brique on the new version (silent install, then Brique opens again).
  install() {
    if (this.state.etat !== 'ready') throw new Error('Aucune mise à jour téléchargée.');
    if (this.installing) return true;
    this.installing = true;
    setImmediate(async () => {
      let timer = null;
      try {
        await Promise.race([
          Promise.resolve(this.beforeInstall ? this.beforeInstall() : null),
          new Promise((resolve) => { timer = setTimeout(resolve, 15000); timer.unref?.(); }),
        ]);
      } catch { /* the update still installs */ }
      clearTimeout(timer);
      try { this.updater.quitAndInstall(true, true); } catch (error) { this.installFailed(error); }
    });
    return true;
  }
}

// What the person reads: no stack, no URL soup.
function plain(error) {
  const text = String(error?.message || error || '');
  // The build folder's own messages (local-updates.js) are already in plain words.
  if (/^L’installeur /.test(text)) return text;
  if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|net::/i.test(text)) return 'Pas de connexion à Internet.';
  // A 404 means no version is online yet.
  if (/404|latest\.yml|No published versions/i.test(text)) return 'Aucune version de Brique en ligne pour l’instant.';
  return 'La recherche de mise à jour a échoué.';
}

module.exports = { Updater, plain, CHECK_MS };
