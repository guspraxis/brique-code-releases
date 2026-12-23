// Web bridge: the same window.brique as preload.js, over HTTP to the PC (calls) and one event stream (events).
// The map (function name → [kind, channel]) is filled in by the PC when it serves this file.
(() => {
  const MAP = /*MAP*/{};

  // JSON plus undefined and bytes, as remote.js reads them.
  const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const encode = (value) => JSON.stringify(value, function (key, v) {
    const raw = this[key];
    if (raw === undefined) return { $u: 1 };
    if (raw instanceof ArrayBuffer) return { $b: b64(new Uint8Array(raw)) };
    if (ArrayBuffer.isView(raw)) return { $b: b64(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)) };
    return v;
  });
  const decode = (text) => JSON.parse(text, (_k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if (v.$u === 1 && Object.keys(v).length === 1) return undefined;
      if (typeof v.$b === 'string' && Object.keys(v).length === 1) return Uint8Array.from(atob(v.$b), (c) => c.charCodeAt(0));
    }
    return v;
  });

  // This opened page (the PC tells pages apart: the one the person types in owns a terminal's size, remote.js pageOf).
  const PAGE = Math.random().toString(36).slice(2, 12);
  const post = (route, body) => fetch(route, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Brique': '1', 'X-Brique-Page': PAGE }, body, credentials: 'same-origin' })
    .then((res) => {
      if (res.status === 401) { location.href = '/connexion'; throw new Error('Appareil pas connecté.'); }
      return res.text();
    });

  // A request carries at most 40 MB of text (remote.js): bytes travel as base64 (4/3 bigger), so about 28 MB of file.
  const MAX_FILE = 28 * 1024 * 1024;
  const sizeOf = (v) => (v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? v.byteLength : 0);

  async function call(channel, args) {
    if (args.some((a) => sizeOf(a) > MAX_FILE)) {
      throw new Error('Ce fichier est trop gros pour être envoyé depuis la tablette (28 Mo au plus) : ajoute-le depuis le PC, ou envoie une vidéo plus courte.');
    }
    const res = decode(await post('/api/call', encode({ channel, args })));
    if (!res.ok) throw new Error(res.error);
    return res.value;
  }

  // Keystrokes must arrive in order: one request at a time, the waiting ones go together.
  let queue = [];
  let sending = false;
  async function flush() {
    if (sending || !queue.length) return;
    sending = true;
    const items = queue;
    queue = [];
    try { await post('/api/send', encode({ items })); } catch { /* lost keystrokes: the terminal shows what arrived */ }
    sending = false;
    flush();
  }
  function send(channel, args) {
    const last = queue[queue.length - 1];
    if (channel === 'term:write' && last && last[0] === channel && last[1][0] === args[0]) last[1][1] += args[1];
    else queue.push([channel, args]);
    flush();
  }

  const listeners = new Map();
  let stream = null;
  function connect() {
    stream = new EventSource(`/api/events?page=${PAGE}`);
    stream.onmessage = (event) => {
      const { c, p } = decode(event.data);
      for (const fn of listeners.get(c) || []) { try { fn(p); } catch (err) { console.error(err); } }
    };
    stream.onerror = () => {
      document.documentElement.dataset.horsLigne = '1';
      // Closed for good (the PC answered an error, or the tablet's browser killed it in the background): tried again.
      if (stream.readyState === EventSource.CLOSED) retry();
    };
    stream.onopen = () => {
      // Back after a cut: events were missed meanwhile (an agent finished, a helper started): the page reads again.
      if (document.documentElement.dataset.horsLigne) window.dispatchEvent(new Event('brique:reconnecte'));
      delete document.documentElement.dataset.horsLigne;
    };
  }
  // A closed stream comes back: a light request first (a device removed on the PC goes to /connexion), then the stream.
  let retrying = null;
  function retry(delay = 3000) {
    if (retrying) return;
    retrying = setTimeout(async () => {
      retrying = null;
      try { await post('/api/send', '{"items":[]}'); } catch { retry(Math.min(30000, delay * 2)); return; }
      if (!stream || stream.readyState === EventSource.CLOSED) connect();
    }, delay);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && stream && stream.readyState === EventSource.CLOSED) retry(0);
  });

  function on(channel, fn) {
    if (!stream) connect();
    if (!listeners.has(channel)) listeners.set(channel, new Set());
    listeners.get(channel).add(fn);
    return () => listeners.get(channel).delete(fn);
  }

  const api = { web: true, deconnecter: () => post('/api/deconnexion', '{}').then(() => { location.href = '/connexion'; }) };
  for (const [name, [kind, channel]] of Object.entries(MAP)) {
    const parts = name.split('.');
    let obj = api;
    for (const p of parts.slice(0, -1)) obj = obj[p] || (obj[p] = {});
    const fn = parts[parts.length - 1];
    if (kind === 'call') obj[fn] = (...args) => call(channel, args);
    else if (kind === 'send') obj[fn] = (...args) => send(channel, args);
    else obj[fn] = (listener) => on(channel, listener);
  }
  window.brique = api;
  connect();
})();
