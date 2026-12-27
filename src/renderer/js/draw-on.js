// « Montrer »: the person draws on a picture (the site in the preview, an image they joined) and says what is wrong.
import { h, icon, modal, toast } from './ui.js';
import { state, onGameLeft } from './store.js';

const RED = '#ff2d2d';

// image: a data: address. onDone(file, text) gets the drawn picture, saved in the project; it answers false to keep the window open.
export function drawOn(image, { projectId: pid = state.project.id, title = 'Entoure ce qui ne va pas', placeholder = null, action = 'Demander', onDone }) {
  const canvas = h('canvas', { class: 'draw-canvas' });
  const pen = canvas.getContext('2d');
  const picture = new Image();
  const lines = [];
  let line = null;

  function draw() {
    pen.drawImage(picture, 0, 0);
    pen.strokeStyle = RED;
    pen.lineCap = pen.lineJoin = 'round';
    pen.lineWidth = Math.max(4, canvas.width / 260);
    for (const l of lines) {
      pen.beginPath();
      pen.moveTo(...l[0]);
      for (const p of l) pen.lineTo(...p);
      pen.stroke();
    }
    undo.disabled = !lines.length;
  }
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height];
  };
  canvas.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); canvas.setPointerCapture(e.pointerId); line = [at(e)]; lines.push(line); draw(); });
  canvas.addEventListener('pointermove', (e) => { if (line) { line.push(at(e)); draw(); } });
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => { line = null; });

  const undo = h('button', { class: 'btn subtle', disabled: true, onclick: () => { lines.pop(); draw(); } }, icon('undo'), 'Annuler le trait');
  const wish = placeholder ? h('input', { class: 'input', placeholder }) : null;
  const go = h('button', { class: 'btn primary draw-go', onclick: async () => {
    if (wish && !wish.value.trim() && !lines.length) { toast('Entoure quelque chose, ou écris ce qui ne va pas.', 'error'); return; }
    go.disabled = true;
    try {
      const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
      const file = await window.brique.attach.save(pid, 'montre.png', await blob.arrayBuffer());
      if (await onDone(file, wish?.value.trim() || '', lines.length > 0) !== false) m.close();
    } catch (err) { toast(err.message, 'error'); }
    go.disabled = false;
  } }, action);
  wish?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) go.click(); });
  const m = modal({ title, wide: true, body: h('div', { class: 'draw-on' }, canvas), footer: [undo, wish || h('div', { class: 'spacer' }), go], onClose: () => leave() });
  const leave = onGameLeft(pid, () => m.close());
  picture.onload = () => { canvas.width = picture.naturalWidth; canvas.height = picture.naturalHeight; draw(); wish?.focus(); };
  picture.onerror = () => { toast('Image illisible.', 'error'); m.close(); };
  picture.src = image;
}
