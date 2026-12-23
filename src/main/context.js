// What the window.brique handlers (src/main/ipc/) share: the services, the preferences and a few main.js helpers.
// The services are made in app.whenReady, after the handlers are registered (the tablet server even later, in
// startRemote): a handler reads them when it runs (ctx.terminals.list()), never from a copy taken while registering.
const { ipcMain } = require('electron');
const log = require('./log');

// base: main.js's object (getters for the services and the state, plain helpers); it becomes the context, getters kept.
function createContext(base) {
  // Every window.brique handler, so the tablet page (remote.js) runs exactly the same code as the window.
  const channels = new Map();
  const sendChannels = new Map();
  const handle = (channel, fn) => {
    const run = async (...args) => {
      try {
        return { ok: true, value: await fn(...args) };
      } catch (err) {
        // The window shows the message; the log keeps where it came from (« Copier le journal »).
        log.warn('demande', { canal: channel, message: err?.message || String(err), pile: String(err?.stack || '').split('\n').slice(1, 6).join(' | ') });
        return { ok: false, error: err.message || String(err) };
      }
    };
    channels.set(channel, run);
    ipcMain.handle(channel, (_event, ...args) => run(...args));
  };
  // { from: true }: fn(from, ...args), from = the page that sent it ('pc:<window>' or, from remote.js, 'web:<device>:
  // <page>'). It comes first, so whatever a page sends cannot pass for another page. A failure is logged (window and
  // tablet alike).
  const listen = (channel, fn, { from = false } = {}) => {
    const run = (args, sender) => {
      try { return from ? fn(sender, ...args) : fn(...args); } catch (err) { log.warn('envoi', { canal: channel, error: err }); return undefined; }
    };
    sendChannels.set(channel, run);
    ipcMain.on(channel, (event, ...args) => run(args, `pc:${event.sender.id}`));
  };
  return Object.assign(base, { channels, sendChannels, handle, listen });
}

module.exports = { createContext };
