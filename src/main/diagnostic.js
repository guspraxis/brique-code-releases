// « Ça marche pas ? » (Comptes IA): checks the agents, the internet, the disk and the project folder, repairs what it
// can, and says in plain words what the person still has to do.
// Each check: { id, label, state: 'ok' | 'warn' | 'bad', detail, repaired?: text }.
const fs = require('fs');
const path = require('path');
const dns = require('dns');

const LOW_DISK = 2 * 1024 ** 3;
const HOSTS = ['api.anthropic.com', 'chatgpt.com', 'google.com'];
const OWN_FILES = ['.brique/guides/equipe.md', '.brique/hooks/brique-hook.js', '.brique/hooks/package.json', '.brique/mcp/brique-mcp.js', '.brique/mcp/package.json'];

const wait = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });
const withTimeout = (promise, ms, fallback) => Promise.race([Promise.resolve(promise).catch(() => fallback), wait(ms).then(() => fallback)]);
const online = () => Promise.any(HOSTS.map((h) => dns.promises.lookup(h))).then(() => true, () => false);

async function agentCheck(agents) {
  const check = { id: 'agents', label: 'Agents IA' };
  const list = (agents.catalog() || []).filter((a) => a.installed);
  if (!list.length) return { ...check, state: 'bad', detail: 'Aucun agent IA n’est installé : dans Comptes IA, installe Claude Code (conseillé) et connecte ton compte.' };
  const signed = await Promise.all(list.map(async (a) => [a.name, await withTimeout(agents.loginStatus(a.id), 10000, null)]));
  const ok = signed.filter(([, v]) => v === true).map(([name]) => name);
  const out = signed.filter(([, v]) => v === false).map(([name]) => name);
  if (ok.length) return { ...check, state: out.length ? 'warn' : 'ok', detail: `Prêt : ${ok.join(', ')}.${out.length ? ` Pas connecté : ${out.join(', ')} (bouton « Se connecter » dans Comptes IA).` : ''}` };
  if (out.length) return { ...check, state: 'bad', detail: `Installé mais pas connecté : ${out.join(', ')}. Clique « Se connecter » dans Comptes IA.` };
  return { ...check, state: 'ok', detail: `Installé : ${list.map((a) => a.name).join(', ')}.` };
}

async function diskCheck(statfs, root) {
  const check = { id: 'disque', label: 'Place sur le disque' };
  try {
    const st = await statfs(root);
    const free = Number(st.bavail) * Number(st.bsize);
    const go = (free / 1024 ** 3).toFixed(1).replace('.', ',');
    return free < LOW_DISK
      ? { ...check, state: 'bad', detail: `Il reste ${go} Go : libère de la place (les agents plantent quand le disque est plein).` }
      : { ...check, state: 'ok', detail: `${go} Go libres.` };
  } catch { return { ...check, state: 'ok', detail: 'Pas vérifié.' }; }
}

function folderCheck(project, { repair, writeOwnFiles }) {
  const check = { id: 'dossier', label: 'Dossier du projet' };
  try {
    const probe = path.join(project.dir, '.brique', 'diagnostic.tmp');
    fs.mkdirSync(path.dirname(probe), { recursive: true });
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe, { force: true });
    const missing = OWN_FILES.filter((f) => !fs.existsSync(path.join(project.dir, f)));
    if (!missing.length) return { ...check, state: 'ok', detail: 'Le dossier du projet est en ordre.' };
    if (!repair || !writeOwnFiles) return { ...check, state: 'warn', detail: `Fichiers Brique manquants : ${missing.join(', ')}.` };
    writeOwnFiles(project.dir);
    return { ...check, state: 'ok', detail: 'Le dossier du projet est en ordre.', repaired: 'Brique a remis ses fichiers dans le dossier du projet.' };
  } catch (err) {
    return { ...check, state: 'bad', detail: `Brique ne peut pas écrire dans le dossier du projet (${err.code || err.message}). Ferme ce qui l’utilise, ou vérifie l’antivirus.` };
  }
}

// repair = false: only looks. isOnline: given by the tests.
async function run(projectId, { agents, projects, projectsRoot, statfs, writeOwnFiles, repair = true, isOnline = online }) {
  const project = projectId ? projects.get(projectId) : null;
  const checks = await Promise.all([
    agentCheck(agents),
    withTimeout(isOnline(), 8000, false).then((ok) => ({
      id: 'internet', label: 'Internet', state: ok ? 'ok' : 'bad', detail: ok ? 'La connexion marche.' : 'Pas d’internet : vérifie ta connexion.',
    })),
    ...(statfs ? [diskCheck(statfs, projectsRoot)] : []),
  ]);
  if (project?.dir) checks.push(folderCheck(project, { repair, writeOwnFiles }));

  const bad = checks.filter((c) => c.state === 'bad').length;
  const warn = checks.filter((c) => c.state === 'warn').length;
  const summary = bad ? `${bad} problème${bad > 1 ? 's' : ''} à régler${warn ? `, ${warn} à surveiller` : ''}.`
    : warn ? `Tout marche, ${warn} point${warn > 1 ? 's' : ''} à surveiller.` : 'Tout marche.';
  return { at: Date.now(), summary, bad, warn, repaired: checks.filter((c) => c.repaired).map((c) => c.repaired), checks };
}

module.exports = { run };
