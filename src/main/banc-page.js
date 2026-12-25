// The page an AI made for the bench, really opened in a hidden window the size of a phone, filled in and sent.
const crypto = require('crypto');

const NAMES = ['La page s’ouvre sans erreur', 'Elle tient sur un téléphone', 'Horaires et tarifs sont là', 'Chaque champ a son étiquette', 'Le rendez-vous est confirmé avec le nom', 'Un formulaire vide n’est pas confirmé'];
const WHO = 'Zoé Martin';
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

const SENDS = `const form = document.querySelector('form'); const text = () => document.body.innerText + [...document.querySelectorAll('dialog[open]')].map((d) => d.innerText).join(' ') + (window.__dit || '');
  const send = () => { const b = form.querySelector('[type=submit], button:not([type=button]):not([type=reset])') || form.querySelector('button'); if (b) b.click(); else form.requestSubmit(); };`;
const LOOK = `(() => {
  const text = document.body.innerText;
  const fields = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea')];
  return {
    fits: document.documentElement.scrollWidth <= innerWidth + 1,
    says: /\\d\\s*(€|euros?)/i.test(text) && /\\d{1,2}\\s*(h|:)/i.test(text),
    labels: fields.length >= 3 && fields.every((f) => f.labels?.length || f.getAttribute('aria-label') || f.getAttribute('aria-labelledby')),
  };
})()`;
const EMPTY = `(async () => { ${SENDS} if (!form) return false; const sure = /merci|confirm[ée]|enregistr[ée]|à bientôt/gi; const had = (text().match(sure) || []).length; send(); await new Promise((r) => setTimeout(r, 500)); return (text().match(sure) || []).length <= had; })()`;
const FILL = `(async () => { ${SENDS} if (!form) return false;
  const day = new Date(Date.now() + 14 * 864e5); day.setDate(day.getDate() + ((4 - day.getDay() + 7) % 7));
  const iso = day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
  const put = (f, v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(f), 'value').set.call(f, v); for (const e of ['input', 'change', 'blur']) f.dispatchEvent(new Event(e, { bubbles: true })); };
  for (const f of form.elements) {
    if (f.disabled || f.type === 'hidden' || /button|submit|reset|fieldset/.test(f.type)) continue;
    if (f.tagName === 'SELECT') { const o = [...f.options].filter((x) => x.value && !x.disabled); if (o.length) put(f, (o.find((x) => /jeudi/i.test(x.text)) || o[0]).value); }
    else if (f.type === 'checkbox' || f.type === 'radio') { if (!f.checked) f.click(); }
    else put(f, { tel: '0612345678', date: iso, time: '10:30', 'datetime-local': iso + 'T10:30', email: 'zoe@exemple.fr', number: f.min || '1' }[f.type] || (/t[ée]l|phone/i.test(f.name + f.id) ? '0612345678' : f.tagName === 'TEXTAREA' ? 'Une coupe' : /jour|date/i.test(f.name + f.id) ? 'jeudi' : '${WHO}'));
  }
  send(); await new Promise((r) => setTimeout(r, 1500)); return text().includes('${WHO}'); })()`;

async function lookAtPage(file, { BrowserWindow = require('electron').BrowserWindow } = {}) {
  const win = new BrowserWindow({
    show: false, width: 360, height: 740, useContentSize: true,
    webPreferences: { partition: `banc-${crypto.randomUUID()}`, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const wc = win.webContents;
  let wrong = false;
  try {
    wc.setAudioMuted(true);
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.session.setPermissionRequestHandler((_wc, _what, answer) => answer(false));
    // Nothing leaves the PC: a font it cannot fetch is not its fault.
    wc.session.webRequest.onBeforeRequest((d, answer) => answer({ cancel: !/^(file|data|blob|devtools):/.test(d.url) }));
    wc.on('console-message', (e) => { if (e.level === 'error' && !/net::|Failed to load resource/.test(e.message)) wrong = true; });
    // alert(): shown by Electron itself, it would wait for a click; its text counts as the confirmation.
    const open = async () => {
      await wc.loadFile(file);
      await wc.executeJavaScript('window.alert = (t) => { window.__dit = (window.__dit || "") + t; }; 0');
      await sleep(400);
    };
    const run = (code) => Promise.race([wc.executeJavaScript(code, true).catch(() => null), sleep(8000).then(() => null)]);
    await open();
    const seen = (await run(LOOK)) || {};
    const empty = await run(EMPTY);
    await open();
    const sent = await run(FILL);
    return [!wrong, seen.fits, seen.says, seen.labels, sent, empty].map((ok, i) => ({ name: NAMES[i], ok: Boolean(ok) }));
  } catch { return NAMES.map((name) => ({ name, ok: false })); } finally { win.destroy(); }
}

module.exports = { lookAtPage, NAMES };
