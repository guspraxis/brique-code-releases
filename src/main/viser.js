// « Modifier en cliquant » (Aperçu): run inside the page shown, it outlines what is under the mouse and gives back the
// element clicked: where it is, its text, the beginning of its code. The page itself never gets the click.
function pick() {
  window.__briqueViser?.();
  window.__briqueStudio?.(null, null);
  return new Promise((resolve) => {
    const doc = document;
    const box = doc.createElement('div');
    box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #f26b2e;background:rgba(242,107,46,.15);border-radius:4px;display:none';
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
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const key = crypto.randomUUID();
      let layer = null;
      // A paused animation overlays the page without replacing its own inline styles.
      window.__briqueStudio = (id, values) => {
        if (id !== null && id !== key) return false;
        layer?.cancel();
        layer = null;
        if (values === null || !el.isConnected) {
          delete window.__briqueStudio;
          return values === null;
        }
        if (Object.keys(values).length) {
          layer = el.animate([values, values], { duration: 1000, fill: 'both' });
          layer.pause();
        }
        return true;
      };
      const styles = {};
      for (const prop of ['color', 'backgroundColor', 'fontSize', 'borderTopLeftRadius', 'paddingTop', 'paddingLeft']) styles[prop] = style[prop];
      const privateField = el.closest('input,textarea,select,[contenteditable]');
      const sample = el.cloneNode(false);
      for (const attr of Array.from(sample.attributes)) if (!['id', 'class', 'role'].includes(attr.name)) sample.removeAttribute(attr.name);
      end({
        key, styles, width: Math.round(rect.width), height: Math.round(rect.height), viewport: innerWidth,
        page: location.pathname, tag: el.tagName.toLowerCase(), where: where(el),
        text: privateField ? '' : (el.innerText || el.getAttribute('alt') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 120),
        html: sample.outerHTML.slice(0, 500),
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

// Build an invocation from a fixed set of CSS values. No page text or selector is executed.
function studioScript(key, values) {
  if (typeof key !== 'string' || !/^[0-9a-f-]{36}$/i.test(key)) throw new Error('Sélection invalide.');
  if (values !== null) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Style invalide.');
    for (const [name, value] of Object.entries(values)) {
      const color = ['color', 'backgroundColor'].includes(name);
      const size = ['fontSize', 'borderRadius', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom'].includes(name);
      if (typeof value !== 'string' || !(color && /^#[0-9a-f]{6}$/i.test(value) || size && /^\d{1,3}px$/.test(value) && parseInt(value, 10) <= 256)) throw new Error('Style invalide.');
    }
  }
  return 'window.__briqueStudio?.(' + JSON.stringify(key) + ',' + JSON.stringify(values) + ') === true';
}

module.exports = { studioScript, PICK: `(${pick})()`, frameOf };
