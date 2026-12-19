import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE } from '../src/sample.js';
import { decodeShare, encodeShare, shareLink } from '../src/share.js';

test('a recipe survives the trip through a link', async () => {
  const raw = { ...SAMPLE, url: 'https://example.com/gnocchi', steps: [...SAMPLE.steps, { text: 'Serve with bread.', section: 'To serve' }] };
  const back = await decodeShare(await encodeShare(raw));
  assert.deepEqual(back, { ...raw });
});

test('the link is compact and safe to put in an address', async () => {
  const data = await encodeShare(SAMPLE);
  assert.match(data, /^1\.[A-Za-z0-9_-]+$/);
  assert.equal(data.length < JSON.stringify(SAMPLE).length, true);
  assert.equal(await shareLink(SAMPLE, 'https://example.com/Crumbs/#/card/abc'), `https://example.com/Crumbs/#r=${data}`);
});

test('uncompressed links (from browsers that cannot compress) are read too', async () => {
  const plain = `0.${Buffer.from(JSON.stringify({ t: 'Toast', i: ['2 slices bread'], s: ['Toast the bread.'] })).toString('base64url')}`;
  const raw = await decodeShare(plain);
  assert.equal(raw.title, 'Toast');
  assert.deepEqual(raw.steps, [{ text: 'Toast the bread.', section: '' }]);
});

test("a stranger's link is checked: no script links, no oversized or malformed data", async () => {
  const pack = (data) => `0.${Buffer.from(JSON.stringify(data)).toString('base64url')}`;
  const raw = await decodeShare(pack({ t: 'x'.repeat(5000), u: 'javascript:alert(1)', y: 'four', i: ['1 egg', 42, null], s: ['Boil the egg.', ['Peel it.', 'After']] }));
  assert.equal(raw.url, '');
  assert.equal(raw.title.length, 200);
  assert.equal(raw.servings, null);
  assert.deepEqual(raw.ingredients, ['1 egg']);
  assert.deepEqual(raw.steps[1], { text: 'Peel it.', section: 'After' });
  await assert.rejects(decodeShare(pack({ t: 'No lists' })), /Not a recipe/);
  await assert.rejects(decodeShare('garbage'), /Not a recipe link/);
  await assert.rejects(decodeShare('1.AAAA'));
});
