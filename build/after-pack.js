// electron-builder afterPack: writes resources/app-update.yml (where src/main/updater.js looks for new versions).
// electron-builder writes it only when it packs for an installer target, and `npm run pack` packs with --dir, then
// the installer is made from that folder (--prepackaged): without this file the installed Brique never updates.
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  const publish = context.packager.config.publish;
  const p = Array.isArray(publish) ? publish[0] : publish;
  if (!p || p.provider !== 'github') return;
  const yml = `owner: ${p.owner}\nrepo: ${p.repo}\nprovider: github\nreleaseType: ${p.releaseType || 'release'}\nupdaterCacheDirName: brique-code-updater\n`;
  fs.writeFileSync(path.join(context.appOutDir, 'resources', 'app-update.yml'), yml);
};
