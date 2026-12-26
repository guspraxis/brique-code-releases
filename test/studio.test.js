const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { studioScript } = require('../src/main/viser');

test('Studio limits preview to colors, sizes and spacing', () => {
  const key = randomUUID();
  assert.match(studioScript(key, { color: '#12aBC3', paddingTop: '0px', fontSize: '256px' }), /paddingTop/);
  assert.match(studioScript(key, null), /null/);
  assert.throws(() => studioScript('old', {}), /invalide/);
  for (const value of [{ color: 'red' }, { fontSize: '257px' }, { paddingTop: '-1px' }, { paddingRight: 20 }, { width: '2px' }, []]) {
    assert.throws(() => studioScript(key, value), /invalide/);
  }
});

test('Studio sends selected changes and context, without passing session keys', async () => {
  const { hex, requestFor } = await import('../src/renderer/js/studio.js');
  assert.equal(hex('rgb(10, 20, 30)'), '#0a141e');
  const el = { page: '/test', where: '#home', width: 110, height: 30, key: randomUUID(), viewport: 390 };
  const msg = requestFor(el, 'Plus lisible', { backgroundColor: '#112233', paddingLeft: '14px' });
  assert.match(msg, /background-color: #112233;/);
  assert.match(msg, /padding-left: 14px;/);
  assert.ok(msg.includes('#home') && msg.includes('390') && !msg.includes(el.key));
  assert.ok(!requestFor(el, 'Texte seul', {}).includes('Applique ces réglages'));
});
