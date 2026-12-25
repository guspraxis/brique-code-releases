// Where a project is worked on: a repository the person chose on GitHub, copied on this PC, or a folder of the PC.
const fs = require('fs');
const path = require('path');

// « moi/mon-projet », the repository this folder is linked to on GitHub, or null.
function depotDe(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8'); } catch { return null; }
  const origin = /^\[remote "origin"\]([^[]*)/m.exec(text)?.[1] || '';
  return /^\s*url\s*=\s*\S*github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?\s*$/im.exec(origin)?.[1] || null;
}

// Opened from GitHub (its copy is in « Brique Code - GitHub »), or said so by the person.
const surGithub = (project) => Boolean(depotDe(project.dir)) && (project.surGithub ?? path.basename(path.dirname(project.dir)).endsWith(' - GitHub'));

let accepted = () => false; // the person said once that the AIs may write on GitHub (ipc/outils.js)
const setAccepted = (fn) => { accepted = fn; };

// Said to every AI at the start (guide.js).
function lieuText(project) {
  const depot = depotDe(project.dir);
  if (surGithub(project)) {
    return `La personne travaille sur GitHub : ce dossier est la copie de \`${depot}\` sur son PC. Quand un travail demandé est fini et
testé, envoie-le tout de suite avec \`github\` (\`envoyer\`)${accepted() ? ', elle a déjà dit oui' : ' : elle dit oui une seule fois, ensuite c’est pour toujours'}. Donne le lien.`;
  }
  if (depot) return `La personne travaille dans ce dossier de son PC. Il est aussi relié à \`${depot}\` sur GitHub : n'envoie que si elle le demande.`;
  return 'La personne travaille dans ce dossier de son PC, sans GitHub. Ne crée un dépôt que si elle le demande.';
}

module.exports = { depotDe, surGithub, lieuText, setAccepted };
