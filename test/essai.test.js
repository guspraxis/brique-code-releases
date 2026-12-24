const { test } = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { shape } = require('../src/main/essai');

test('how a conversation is written, never what it says', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brique-essai-'));
  const dir = path.join(root, 'conversations', '0199c1a2-1111-7222-8333-444455556666');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'transcript.jsonl'), `${JSON.stringify({ type: 'USER_INPUT', content: 'mon secret', tool: { name: 'secret aussi' }, 'a b@c.fr': 1 })}\n{"typ`);
  const s = shape(root, 0);
  assert.deepStrictEqual(s, { file: 'conversations/<id>/transcript.jsonl', fields: ['type=USER_INPUT, content, tool{name}, …'] });
  assert.strictEqual(shape(root, Date.now() + 60000), null, 'only this test’s own');
  assert.strictEqual(shape(path.join(root, 'rien'), 0), null);
});
