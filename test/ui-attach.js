// UI test for files given to the AI: an image pasted in the send bar becomes a chip, then the agent is told to read it;
// a document dropped on a terminal gets its path typed there. Files land in the game folder (pieces-jointes/).
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
  const b = window.__brique;
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const flat = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\s+/g, '');
  const seen = async (s, text) => flat((await window.brique.term.snapshot(s.id))?.buffer || '').includes(flat(text));
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJgQEAKgcCAfQdjUUAAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
  const files = (...list) => { const dt = new DataTransfer(); for (const f of list) dt.items.add(f); return dt; };

  const project = await window.brique.projects.create({ name: 'Pieces ' + Date.now() });
  await b.openProject(project, { tab: 'swarm' });
  document.querySelector('.agent-pick').click();
  const agent = () => [...b.state.sessions.values()].find((s) => s.meta.kind === 'agent');
  check(await until(() => agent()?.status === 'ready'), 'agent ready');

  // 1. Paste an image in the send bar.
  const input = document.querySelector('.send-bar textarea');
  input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files(new File([png], 'capture écran.png', { type: 'image/png' })), bubbles: true, cancelable: true }));
  check(await until(() => document.querySelectorAll('.attach-chip').length === 1), 'chip after paste');
  input.value = 'Fais un bouton comme sur cette capture';
  document.querySelector('.send-bar .btn.primary').click();
  check(await until(async () => await seen(agent(), 'Fais un bouton comme sur cette capture (Fichier joint, lis-le : pieces-jointes/'), 20000), 'agent told to read the image');
  check(await seen(agent(), 'capture-ecran.png)'), 'safe file name');
  check(!document.querySelectorAll('.attach-chip').length, 'chips cleared after send');

  // 2. Drop a document on the terminal: its path is typed in. First the agent answers the request (Brique types it
  // when the agent is ready, its status is the CLI's own).
  await until(async () => await seen(agent(), 'Reçu : Fais un bouton comme sur cette capture'), 20000);
  await until(() => agent().status === 'ready', 20000);
  const host = document.querySelector('.pane .xterm-host');
  host.dispatchEvent(new DragEvent('drop', { dataTransfer: files(new File(['Idée : un site de pirates'], 'idee.txt', { type: 'text/plain' })), bubbles: true, cancelable: true }));
  check(await until(async () => await seen(agent(), 'idee.txt)'), 15000), 'path typed in the terminal');

  // 3. Paperclip: the picker exists and accepts documents.
  const picker = document.querySelector('.send-bar input[type=file]');
  check(picker && /\.docx/.test(picker.accept) && picker.multiple, 'paperclip picker');
  return { ok: errors.length === 0, errors };
})()
