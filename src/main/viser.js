// « Modifier en cliquant » (Aperçu): run inside the page shown, it outlines what is under the mouse and gives back the
// element clicked: where it is, its text, the beginning of its code. The page itself never gets the click.
function pick() {
  window.__briqueViser?.();
  return new Promise((resolve) => {
    const doc = document;
    const box = doc.createElement('div');
    box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #ff6b1a;background:rgba(255,107,26,.15);border-radius:4px;display:none';
    doc.documentElement.append(box);
    const at = (e) => doc.elementFromPoint(e.clientX, e.clientY);
    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const show = (e) => {
      const r = at(e)?.getBoundingClientRect();
      if (r) Object.assign(box.style, { display: 'block', left: `${r.left - 2}px`, top: `${r.top - 2}px`, width: `${r.width}px`, height: `${r.height}px` });
    };
    const where = (el) => {
      const steps = [];
      for (let n = el; n && n !== doc.body && n.parentElement && steps.length < 5; n = n.parentElement) {
        if (n.id) { steps.unshift(`#${CSS.escape(n.id)}`); break; }
        const twins = [...n.parentElement.children].filter((x) => x.tagName === n.tagName);
        steps.unshift(n.tagName.toLowerCase() + (twins.length > 1 ? `:nth-of-type(${twins.indexOf(n) + 1})` : ''));
      }
      return steps.join(' > ') || el.tagName.toLowerCase();
    };
    const click = (e) => {
      stop(e);
      const el = at(e);
      if (!el) return;
      end({
        page: location.pathname, tag: el.tagName.toLowerCase(), where: where(el),
        text: (el.innerText || el.getAttribute('alt') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 120),
        html: el.outerHTML.slice(0, 500),
      });
    };
    const key = (e) => { if (e.key === 'Escape') { stop(e); end(null); } };
    const on = [['mousemove', show], ['pointerdown', stop], ['mousedown', stop], ['mouseup', stop], ['pointerup', stop], ['click', click], ['keydown', key]];
    for (const [name, fn] of on) window.addEventListener(name, fn, true);
    function end(found) {
      for (const [name, fn] of on) window.removeEventListener(name, fn, true);
      box.remove();
      delete window.__briqueViser;
      resolve(found);
    }
    window.__briqueViser = () => end(null);
  });
}

// The frame of the preview in Brique's window.
function frameOf(win, url) {
  const { origin } = new URL(url);
  const from = (u) => { try { return new URL(u).origin; } catch { return null; } };
  return win?.webContents.mainFrame.framesInSubtree.find((f) => f !== win.webContents.mainFrame && from(f.url) === origin) || null;
}

module.exports = { PICK: `(${pick})()`, frameOf };
