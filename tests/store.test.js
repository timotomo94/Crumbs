import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openBook, openSettings } from '../src/store.js';

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)) };
}
const card = (id, title) => ({ id, title, ingredients: ['1 egg'], steps: [{ text: 'Boil it.', section: '' }] });

test('cards are saved, listed A to Z, replaced by id and removed', () => {
  const book = openBook(fakeStorage());
  assert.deepEqual(book.list(), []);
  book.save(card('b', 'tofu scramble'));
  book.save(card('a', 'Apple pie'));
  assert.deepEqual(book.list().map((raw) => raw.title), ['Apple pie', 'tofu scramble']);
  book.save(card('b', 'Banana bread'));
  assert.deepEqual(book.list().map((raw) => raw.title), ['Apple pie', 'Banana bread']);
  assert.equal(book.has('a'), true);
  assert.equal(book.get('b').title, 'Banana bread');
  assert.equal(typeof book.get('b').savedAt, 'number');
  book.remove('a');
  assert.equal(book.has('a'), false);
});

test('damaged storage is treated as an empty box', () => {
  assert.deepEqual(openBook(fakeStorage({ 'crumbs.book.v1': '{oops' })).list(), []);
  assert.deepEqual(openBook(fakeStorage({ 'crumbs.book.v1': '[null, {"id":"x"}]' })).list(), []);
});

test('a full storage is reported instead of thrown', () => {
  const storage = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  assert.equal(openBook(storage).save(card('a', 'Apple pie')), false);
});

test('metric is the default unit system and the choice is remembered', () => {
  const storage = fakeStorage();
  assert.equal(openSettings(storage).get().system, 'metric');
  openSettings(storage).set({ system: 'imperial' });
  assert.equal(openSettings(storage).get().system, 'imperial');
  assert.equal(openSettings(fakeStorage({ 'crumbs.settings.v1': '{"system":"stone"}' })).get().system, 'metric');
});
