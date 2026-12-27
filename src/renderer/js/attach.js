// Images and documents given to the AI: Brique saves them in the game folder (pieces-jointes/) and the agent
// gets their path, so every agent (Claude, Codex, Gemini, Antigravity…) can open them without asking for permission.
import { toast } from './ui.js';
import { state } from './store.js';

export const ACCEPT = 'image/*,video/mp4,video/webm,.mov,.m4v,.pdf,.txt,.md,.csv,.json,.js,.docx,.html,.xml';

// Text that tells the agent to read the files. A video comes with its sheet of frames.
export function mention(files) {
  if (!files.length) return '';
  const videos = files.filter((f) => f.kind === 'video');
  const others = files.filter((f) => f.kind !== 'video');
  return [others.length ? readThem(others) : '', ...videos.map(videoText)].filter(Boolean).join(' ');
}

function videoText(f) {
  if (!f.frames) return `(Vidéo jointe : ${f.file}. Brique n’a pas pu en tirer les images${f.framesError ? ` : ${f.framesError}` : ''}.)`;
  return `(Vidéo jointe : ${f.file}, ${f.duration} s. Regarde ses images : ${f.frames} (16 moments, temps écrits dessus). Pour voir un passage image par image et recopier l’effet, suis .brique/guides/vfx.md.)`;
}

function readThem(files) {
  const list = files.map((f) => f.file).join(', ');
  return files.length === 1 ? `(Fichier joint, lis-le : ${list})` : `(Fichiers joints, lis-les : ${list})`;
}

// File objects (from a paste, a drop or the file picker) -> saved files.
export async function saveFiles(fileList, projectId = state.project?.id) {
  if (!projectId) { toast('Ouvre d’abord un projet.', 'error'); return []; }
  const saved = [];
  for (const file of [...fileList].slice(0, 10)) {
    try {
      saved.push(await window.brique.attach.save(projectId, file.name || 'image-collee.png', await file.arrayBuffer()));
    } catch (err) {
      toast(`${file.name} : ${err.message}`, 'error', 7000);
    }
  }
  return saved;
}

// Image or Explorer files on the clipboard (Ctrl+V with no text). A file refused before it was read (too big) comes
// back with its reason.
export async function fromClipboard(projectId = state.project?.id) {
  if (!projectId) return [];
  let items = [];
  try { items = await window.brique.attach.fromClipboard(projectId); } catch (err) { toast(err.message, 'error'); return []; }
  for (const item of items.filter((i) => i.error)) toast(`${item.name} : ${item.error}`, 'error', 7000);
  return items.filter((i) => !i.error);
}

// Lets an element accept dropped files; onFiles(saved) gets what was saved.
export function acceptDrops(el, onFiles, projectId) {
  el.addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
    el.classList.add('drop-target');
  });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop-target'); });
  el.addEventListener('drop', async (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    el.classList.remove('drop-target');
    const saved = await saveFiles(e.dataTransfer.files, projectId);
    if (saved.length) onFiles(saved);
  });
}
