// What an AI on its official channel (canal.js) may do alone: the same rules as the hooks of Claude Code (agent-hook.js).
const path = require('path');
const { freeOutput, collisionOutput, isOutside, installs } = require('./agent-hook');

const OWN = /^(\.brique|\.git)(\/|$)|^brique\.json$/i;
const saidIn = (output) => JSON.parse(output).hookSpecificOutput;

// place: where it works (its copy, or the project). open: the person's folders with « La main partout ».
// action: { command, cwd, seul } (seul: out of the sandbox), { files, cwd, lire } or { autre: true, libre }.
function accord({ dir, place = dir, tag = '', alone = false, open = [], askFirst = false }, { command = null, files = null, cwd = place, seul = false, lire = false, libre = false }) {
  if (askFirst) return { ask: 'Ce projet vient d’une autre personne.' };
  if (command !== null) {
    const said = freeOutput({ tool_name: 'Bash', tool_input: { command }, cwd }, { env: { BRIQUE_PARTOUT: open.join(path.delimiter) }, dir, own: place });
    if (said) { const { permissionDecision, permissionDecisionReason: why } = saidIn(said); return permissionDecision === 'deny' ? { refuse: why } : { ask: why }; }
    return seul && !open.length && !installs(command, cwd) ? { ask: 'Elle a besoin de sortir du bac à sable.' } : { ok: true };
  }
  if (libre) return { ok: true };
  if (!files?.length) return { ask: '' };
  if (lire) return files.some((f) => isOutside(path.resolve(cwd, f), cwd, [dir, place, ...open])) ? { ask: '' } : { ok: true };
  for (const f of files) {
    const full = path.resolve(cwd, f);
    if ([dir, place].some((root) => OWN.test(path.relative(root, full).split(path.sep).join('/')))) return { refuse: 'Brique : ces fichiers sont à Brique ou à Git, ne les modifie pas.' };
    if (isOutside(full, cwd, [dir, place, ...open])) return { ask: 'Il est hors du projet.' };
    const hit = collisionOutput({ tool_name: 'Edit', tool_input: { file_path: full }, cwd }, { env: { BRIQUE_TAG: tag, ...(alone ? { BRIQUE_SEUL: '1' } : {}) }, dir });
    if (hit) return { refuse: saidIn(hit).permissionDecisionReason };
  }
  return { ok: true };
}

module.exports = { accord };
