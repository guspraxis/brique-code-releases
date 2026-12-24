// A tablet for UI tests: a second browser (its own Electron, its own data) on Brique's tablet page (remote.js), with
// a device the test runner paired beforehand. Runs BRIQUE_TABLET_SCRIPT in the page and prints "TABLET: <result>".
//   BRIQUE_TABLET_URL=http://127.0.0.1:<port> BRIQUE_TABLET_TOKEN=<device token> BRIQUE_TABLET_DATA=<folder>
const fs = require('fs');
const http = require('http');
const { app, BrowserWindow, session } = require('electron');

app.setPath('userData', process.env.BRIQUE_TABLET_DATA);

// Brique starts its tablet server with its window: wait for it.
async function serverUp(base, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const ok = await new Promise((resolve) => {
      http.get(`${base}/connexion`, (res) => { res.resume(); resolve(res.statusCode === 200); }).on('error', () => resolve(false));
    });
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

app.whenReady().then(async () => {
  const base = process.env.BRIQUE_TABLET_URL;
  let result;
  try {
    if (!(await serverUp(base))) throw new Error('Brique’s tablet server never answered');
    await session.defaultSession.cookies.set({ url: base, name: 'brique_appareil', value: process.env.BRIQUE_TABLET_TOKEN, httpOnly: true, sameSite: 'strict' });
    // A portrait tablet: narrower and taller than the PC window.
    const win = new BrowserWindow({ show: false, width: 820, height: 1100, webPreferences: { backgroundThrottling: false } });
    await win.loadURL(`${base}/src/renderer/index.html`);
    await new Promise((r) => setTimeout(r, 800));
    await win.webContents.executeJavaScript("localStorage.setItem('brique-vue', 'terminal')");
    result = await win.webContents.executeJavaScript(fs.readFileSync(process.env.BRIQUE_TABLET_SCRIPT, 'utf8'));
  } catch (err) {
    result = { ok: false, errors: [`tablet: ${err.message}`] };
  }
  console.log('TABLET:', JSON.stringify(result));
  app.quit();
});
