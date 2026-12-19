import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ImportError, importFromUrl, pageSources } from '../src/import.js';
import { nativeBridge, readInApp } from '../src/native.js';

const PAGE = `<html><head><title>Soup</title><script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org', '@type': 'Recipe', name: 'Soup',
  recipeIngredient: ['2 carrots', '1 litre water'], recipeInstructions: ['Chop the carrots.', 'Boil the carrots in the water for 20 minutes.'],
})}</script></head><body></body></html>`;

/** A stand-in for the Android app: answers a moment after it is asked, the way the real one does. */
function fakeApp(answer) {
  const target = new EventTarget();
  const pages = new Map();
  const asked = [];
  const bridge = {
    fetchPage(id, url) {
      asked.push(url);
      const { status, html } = answer(url);
      if (html) pages.set(id, html);
      setTimeout(() => target.dispatchEvent(Object.assign(new Event('crumbs-native-page'), { detail: { id, status } })), 0);
    },
    take(id) { const html = pages.get(id) ?? ''; pages.delete(id); return html; },
  };
  return { bridge, target, asked };
}

test('there is no bridge in a browser', () => {
  assert.equal(nativeBridge({}), null);
  assert.equal(nativeBridge({ CrumbsNative: {} }), null);
  const bridge = { fetchPage() {}, take() {} };
  assert.equal(nativeBridge({ CrumbsNative: bridge }), bridge);
});

test('reads a page through the app, and takes it only once', async () => {
  const { bridge, target, asked } = fakeApp(() => ({ status: 'ok', html: PAGE }));
  assert.equal(await readInApp('https://example.com/soup', { bridge, target }), PAGE);
  assert.deepEqual(asked, ['https://example.com/soup']);
  assert.equal(bridge.take('anything'), '');
});

test('says why when the app has no page', async () => {
  const cancelled = fakeApp(() => ({ status: 'cancelled' }));
  await assert.rejects(readInApp('https://example.com/', cancelled), { message: 'cancelled' });
  const failed = fakeApp(() => ({ status: 'failed' }));
  await assert.rejects(readInApp('https://example.com/', failed), { message: 'failed' });
  const empty = fakeApp(() => ({ status: 'ok', html: '' }));
  await assert.rejects(readInApp('https://example.com/', empty), { message: 'failed' });
  const silent = { bridge: { fetchPage() {}, take: () => '' }, target: new EventTarget(), waitMs: 10 };
  await assert.rejects(readInApp('https://example.com/', silent), { message: 'timeout' });
});

test('ignores answers meant for another request', async () => {
  const target = new EventTarget();
  const bridge = {
    fetchPage(id) {
      setTimeout(() => {
        target.dispatchEvent(Object.assign(new Event('crumbs-native-page'), { detail: { id: 'someone-else', status: 'failed' } }));
        target.dispatchEvent(Object.assign(new Event('crumbs-native-page'), { detail: { id, status: 'ok' } }));
      }, 0);
    },
    take: () => PAGE,
  };
  assert.equal(await readInApp('https://example.com/', { bridge, target }), PAGE);
});

test('inside the app, the app reads the page first', async () => {
  const { bridge, target } = fakeApp(() => ({ status: 'ok', html: PAGE }));
  const sources = pageSources({ publicReader: true }, { bridge });
  assert.deepEqual(sources.map((s) => s.name), ['the app', 'the public reader', 'the public reader (text)']);
  sources[0].read = (url) => readInApp(url, { bridge, target });
  const fetchImpl = () => { throw new Error('the reader should not be asked'); };
  const { raw, via } = await importFromUrl('https://example.com/soup', { sources, fetchImpl });
  assert.equal(via, 'the app');
  assert.equal(raw.title, 'Soup');
  assert.deepEqual(pageSources({ publicReader: true }).map((s) => s.name), ['the public reader', 'the public reader (text)']);
});

test('closing the reader stops the import; a failed read moves on', async () => {
  const fetchImpl = async () => ({ status: 200, text: async () => PAGE });
  const stopped = fakeApp(() => ({ status: 'cancelled' }));
  const stopSources = [{ name: 'the app', read: (url) => readInApp(url, stopped) }, ...pageSources({})];
  await assert.rejects(importFromUrl('https://example.com/soup', { sources: stopSources, fetchImpl }), (err) => err instanceof ImportError && err.reason === 'cancelled');
  const broken = fakeApp(() => ({ status: 'failed' }));
  const sources = [{ name: 'the app', read: (url) => readInApp(url, broken) }, ...pageSources({})];
  assert.equal((await importFromUrl('https://example.com/soup', { sources, fetchImpl })).via, 'the public reader');
});
