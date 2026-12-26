// What the person's requests go through: remarks on lines, « @ », ↑, and the ones still waiting.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { Delivery } = require('../src/main/delivery');
const fichiers = require('../src/main/fichiers');
const { tmpDir } = require('./tmp');

test('a remark says the file, the line and what it is about', async () => {
  const { numbered, remarksText } = await import('../src/renderer/js/diff.js');
  const lines = numbered(['@@ -10,3 +10,3 @@', ' a', '-b', '+c', ' d', '\\ No newline at end of file', '@@ -40 +41,2 @@', '+e']);
  assert.deepStrictEqual(lines.map((l) => l.line), [undefined, 10, 11, 11, 12, undefined, undefined, 41]);
  const text = remarksText([{ file: 'a.js', line: 11, text: '-  b()', said: 'garde-la ' }, { file: 'a.js', line: 11, text: '+c', said: 'non' }]);
  assert.match(text, /a\.js, ligne 11 \(supprimée\) : b\(\)\n→ garde-la\n\na\.js, ligne 11 : c\n→ non$/);
});

test('« @ » shows the closest names first', async () => {
  const { bestFiles } = await import('../src/renderer/js/input-help.js');
  const files = ['src/page/index.html', 'docs/ma-page.md', 'src/page.js', 'README.md'];
  assert.deepStrictEqual(bestFiles(files, 'page'), ['src/page.js', 'docs/ma-page.md', 'src/page/index.html']);
  assert.strictEqual(bestFiles(files, '').length, 4);
  assert.deepStrictEqual(bestFiles(files, 'zzz'), []);
});

test('↑ goes back through the requests, never over a text being written', async () => {
  const { recall } = await import('../src/renderer/js/input-help.js');
  const input = { value: '' };
  const key = recall(input, () => ['un', 'deux', 'deux'], () => {});
  const press = (k) => key({ key: k, preventDefault() {} });
  assert.strictEqual(press('ArrowDown'), false);
  press('ArrowUp');
  assert.strictEqual(input.value, 'deux');
  press('ArrowUp');
  assert.strictEqual(input.value, 'un');
  assert.strictEqual(press('ArrowUp'), false);
  press('ArrowDown');
  press('ArrowDown');
  assert.strictEqual(input.value, '');
  input.value = 'à moi';
  assert.strictEqual(press('ArrowUp'), false);
});

test('the project’s files, without the ones of its tools', () => {
  const dir = tmpDir();
  for (const f of ['src/a.js', 'b.md', 'node_modules/x/i.js', '.git/HEAD', '.brique/x']) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), ''); }
  assert.deepStrictEqual(fichiers.names(dir), ['b.md', 'src/a.js']);
});

test('a waiting request can be taken back until it goes, Brique’s notes cannot', async () => {
  const terminals = Object.assign(new EventEmitter(), { status: 'busy', snapshot() { return { status: this.status, meta: { kind: 'agent' } }; } });
  const sent = [];
  const d = new Delivery({ terminals, send: async (id, text) => { sent.push(text); return true; }, gatherMs: 0 });
  const said = [];
  d.on('queue', (q) => said.push(q.items.map((i) => i.text)));
  d.push('t', 'un');
  d.push('t', 'note', { quiet: true });
  d.push('t', 'deux');
  const [un, deux] = d.waiting('t');
  assert.deepStrictEqual([un.text, deux.text], ['un', 'deux']);
  assert.strictEqual(d.remove('t', un.n), 'un');
  assert.strictEqual(d.remove('t', un.n), null);
  assert.strictEqual(d.remove('t', un.n + 1), null);
  assert.deepStrictEqual(said.at(-1), ['deux']);
  assert.strictEqual(d.pending('t'), 2);
  terminals.status = 'ready';
  d.deliver('t');
  await new Promise((r) => { setTimeout(r, 20); });
  assert.deepStrictEqual(sent, ['note']);
  d.stop();
});

test('a stale file menu does not insert a file after a cursor move', async (t) => {
  const { filePicker, bestFiles } = await import('../src/renderer/js/input-help.js');
  const files = Array.from({ length: 20000 }, (_, i) => 'src/' + i + '.js');
  assert.deepStrictEqual(bestFiles(files, '19', 3), ['src/19.js', 'src/190.js', 'src/191.js']);
  class Element {
    hidden = true;
    setAttribute() {} append() {} addEventListener() {} replaceChildren() {}
  }
  const globals = { Node: Element, document: { createElement: () => new Element(), createTextNode: String },
    window: { brique: { files: { names: async () => ['test.js'] } } } };
  for (const [k, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, k);
    t.after(() => { if (before) Object.defineProperty(globalThis, k, before); else delete globalThis[k]; });
    globalThis[k] = value;
  }
  const input = { value: '@t', selectionStart: 2, addEventListener(k, fn) { this[k] = fn; } };
  const picker = filePicker(input, 'p');
  await input.input();
  assert.strictEqual(picker.el.hidden, false);
  input.selectionStart = 0;
  assert.strictEqual(picker.key({ key: 'Enter' }), false);
  assert.strictEqual(picker.el.hidden, true);
  input.selectionStart = 2;
  const pending = input.input();
  input.blur();
  await pending;
  assert.strictEqual(picker.el.hidden, true);
});
