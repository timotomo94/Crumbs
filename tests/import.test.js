import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ImportError, findUrl, importFromText, importFromUrl, pageSources } from '../src/import.js';

const RECIPE_PAGE = '<script type="application/ld+json">{"@type":"Recipe","name":"Toast","recipeIngredient":["2 slices bread"],"recipeInstructions":["Toast the bread."]}</script>';
const BOT_CHECK = '<html><head><title>Just a moment...</title></head><body></body></html>';
const page = (body, status = 200) => ({ status, text: async () => body });

test('findUrl takes a link out of whatever was typed or shared', () => {
  assert.equal(findUrl(' https://example.com/recipe/ '), 'https://example.com/recipe/');
  assert.equal(findUrl('Look at this: https://example.com/a?b=1.'), 'https://example.com/a?b=1');
  assert.equal(findUrl('example.com/recipe'), 'https://example.com/recipe');
  assert.equal(findUrl('just some words'), null);
  assert.equal(findUrl('javascript:alert(1)'), null);
  assert.equal(findUrl(null), null);
});

test('your own Worker is asked first, then the public reader', () => {
  const names = (config) => pageSources(config).map((source) => source.name);
  assert.deepEqual(names({}), ['the public reader', 'the public reader (text)']);
  assert.deepEqual(names({ fetchWorkerUrl: 'https://w.example.workers.dev' }), ['your Worker', 'the public reader', 'the public reader (text)']);
  assert.deepEqual(names({ fetchWorkerUrl: 'https://w.example.workers.dev', publicReader: false }), ['your Worker']);
  const [address] = pageSources({ fetchWorkerUrl: 'https://w.example.workers.dev' })[0].request('https://example.com/a?b=1');
  assert.equal(address, 'https://w.example.workers.dev?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1');
});

test('the first source that delivers a recipe wins', async () => {
  const asked = [];
  const fetchImpl = async (address) => {
    asked.push(address);
    return address.startsWith('https://w.example') ? page(BOT_CHECK, 403) : page(RECIPE_PAGE);
  };
  const { raw, via } = await importFromUrl('https://example.com/toast', { config: { fetchWorkerUrl: 'https://w.example.workers.dev' }, fetchImpl });
  assert.equal(raw.title, 'Toast');
  assert.equal(raw.url, 'https://example.com/toast');
  assert.equal(via, 'the public reader');
  assert.equal(asked.length, 2);
});

test('when every source is turned away, the error says the site blocked us', async () => {
  const fetchImpl = async () => page(BOT_CHECK, 403);
  await assert.rejects(importFromUrl('https://example.com/toast', { fetchImpl }), (err) => err instanceof ImportError && err.reason === 'blocked' && err.attempts.length === 2);
});

test('a page without a recipe and a dead connection are told apart', async () => {
  await assert.rejects(importFromUrl('https://example.com/', { fetchImpl: async () => page('<html><body>Hello</body></html>') }), (err) => err.reason === 'no-recipe');
  await assert.rejects(importFromUrl('https://example.com/', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }), (err) => err.reason === 'offline');
});

test('pasted text and pasted page source both work, and a given name is used', () => {
  const text = 'Ingredients\n2 slices bread\n1 tbsp butter\nMethod\nToast the bread until golden.\nSpread the butter on it.';
  const raw = importFromText(text, { url: 'https://example.com/toast', title: 'Buttered toast' });
  assert.equal(raw.title, 'Buttered toast');
  assert.equal(raw.url, 'https://example.com/toast');
  assert.equal(raw.ingredients.length, 2);
  assert.equal(importFromText(RECIPE_PAGE).title, 'Toast');
  assert.equal(importFromText('nothing useful in here at all'), null);
});
