// The code folders of this PC (../trouver.js), looked for once then kept a few minutes.
const { find } = require('../trouver');
const { projectsRoot } = require('../paths');
const linked = require('../linked');

const KEEP_MS = 5 * 60 * 1000;

function register(ctx) {
  let last = null;
  ctx.handle('dossiers:list', ({ again = false } = {}) => {
    if (last && !again && Date.now() - last.at < KEEP_MS) return last.found;
    const root = projectsRoot();
    const home = process.env.BRIQUE_FAKE_HOME;
    const found = find({ skip: [root], ...(home ? { home, disks: [] } : {}) }).then(({ folders, all }) => ({
      all, folders: folders.filter(({ dir }) => { try { linked.checked(dir, root); return true; } catch { return false; } }),
    }));
    last = { at: Date.now(), found };
    found.catch(() => { last = null; });
    return found;
  });
}

module.exports = { register };
