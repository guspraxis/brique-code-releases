// A page in the person's browser. Windows sometimes answers no (no default browser): asked another way.
const { execFile } = require('child_process');
const { shell } = require('electron');

async function openPage(url) {
  try { await shell.openExternal(url); } catch {
    await new Promise((resolve, reject) => {
      if (process.platform !== 'win32') { reject(new Error('Ton navigateur ne s’ouvre pas.')); return; }
      execFile('rundll32', ['url.dll,FileProtocolHandler', url], { windowsHide: true, timeout: 10000 }, (err) => (err ? reject(new Error('Ton navigateur ne s’ouvre pas.')) : resolve()));
    });
  }
}

module.exports = { openPage };
