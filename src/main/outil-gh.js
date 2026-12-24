// GitHub's own program (gh), fetched from its official page the first time it is needed: nothing to install, no
// administrator. A copy already on the PC is used first.
const fs = require('fs');
const path = require('path');
const { findOnPath } = require('./paths');

const VERSION = '2.108.0';
const FILES = {
  x64: { arch: 'amd64', size: 15420133, sha256: 'fbf16c540c4c167fd0b55da15e52cd62ee47a36bdb54e3092583699eff301ef7' },
  arm64: { arch: 'arm64', size: 0, sha256: 'b5c83ab9c836e89ebbe779902495565903b9eddf98688c7bf4af8898693c087e' },
};
const MAX = 200 * 1024 * 1024;

const root = () => process.env.BRIQUE_OUTILS || '';
const own = () => path.join(root(), `gh-${VERSION}`, 'gh.exe');
const canGet = () => process.platform === 'win32' && Boolean(root() && FILES[process.arch]);

function find() {
  const file = findOnPath('gh');
  if (file) return file;
  return root() && fs.existsSync(own()) ? own() : null;
}

async function get(onProgress) {
  if (!canGet()) throw new Error('Installe d’abord l’outil de GitHub : https://cli.github.com');
  const f = FILES[process.arch];
  const { download } = require('./whisper');
  const { openZip } = require('./unzip');
  fs.mkdirSync(path.dirname(own()), { recursive: true });
  const zip = path.join(root(), 'gh.zip');
  await download(`https://github.com/cli/cli/releases/download/v${VERSION}/gh_${VERSION}_windows_${f.arch}.zip`, zip, { ...f, onProgress });
  const pack = await openZip(zip);
  try {
    const exe = pack.entries.find((e) => e.name.endsWith('bin/gh.exe'));
    if (!exe) throw new Error('L’outil de GitHub est abîmé : réessaie.');
    await pack.extract(exe, `${own()}.part`, MAX);
    fs.renameSync(`${own()}.part`, own());
  } finally {
    await pack.close();
    fs.rmSync(zip, { force: true });
  }
  return own();
}

module.exports = { find, get, canGet, VERSION };
