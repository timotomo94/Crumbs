import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecipe, recipeId, renameRaw, sourceName, splitLongStep } from '../src/recipe.js';
import { SAMPLE } from '../src/sample.js';
import { stepText } from '../src/steps.js';

test('the sample card reads the way the app promises', () => {
  const recipe = buildRecipe(SAMPLE);
  const steps = recipe.steps.map((step) => stepText(step.parts, recipe.ingredients));
  assert.equal(steps[0], 'Heat the oven to 220°C.');
  assert.equal(steps[1], 'On a large sheet pan, toss 1 package (500 g) gnocchi, 360 g tomatoes and 1 onion with 2 tbsp of the olive oil and ½ tsp salt. Spread everything out in one layer.');
  assert.equal(steps[3], 'Stir in 2 cloves garlic and 1 can (425 g) beans, drizzle with the remaining olive oil (1 tbsp) and roast for 5 minutes more.');
  assert.equal(steps[4], 'Fold in 60 g spinach until it wilts. Squeeze over the lemon juice (from ½ lemon), grind over some black pepper and serve from the pan.');
  assert.deepEqual(recipe.unplaced, []);
  assert.equal(recipe.total, 30);
});

test('a long paragraph becomes several cards, cut between sentences', () => {
  const sentence = 'Stir the pot gently and let it simmer for a few minutes more.';
  const parts = splitLongStep({ text: Array(10).fill(sentence).join(' '), section: 'Stew' });
  assert.equal(parts.length > 1, true);
  assert.equal(parts.every((part) => part.text.length <= 320 && part.section === 'Stew' && part.text.endsWith('.')), true);
  assert.equal(parts.map((part) => part.text).join(' '), Array(10).fill(sentence).join(' '));
  assert.equal(splitLongStep({ text: sentence, section: '' }).length, 1);
});

test('the same page always gets the same id; different recipes get different ones', () => {
  assert.equal(recipeId(SAMPLE), recipeId({ ...SAMPLE }));
  assert.notEqual(recipeId(SAMPLE), recipeId({ ...SAMPLE, title: 'Something else' }));
  assert.match(recipeId(SAMPLE), /^[a-z0-9]+$/);
});

test('steps linked by another engine are used as given', () => {
  const raw = { ...SAMPLE, steps: [{ text: 'Heat the oven.', section: '' }], parts: [[{ t: 'text', v: 'Heat the oven to ' }, { t: 'temp', deg: 425, unit: 'F' }]] };
  const recipe = buildRecipe(raw);
  assert.equal(stepText(recipe.steps[0].parts, recipe.ingredients), 'Heat the oven to 220°C');
});

test('sourceName', () => {
  assert.equal(sourceName('https://www.example.com/a/b'), 'example.com');
  assert.equal(sourceName(''), '');
});

test('a renamed card stays the same card', () => {
  const before = buildRecipe(SAMPLE);
  const renamed = renameRaw(SAMPLE, '  Friday   gnocchi ');
  assert.equal(renamed.title, 'Friday gnocchi');
  assert.equal(renamed.id, before.id);
  assert.equal(buildRecipe(renamed).id, before.id);
  assert.deepEqual(renamed.ingredients, SAMPLE.ingredients);
  assert.equal(renameRaw(SAMPLE, '   '), null);
  assert.equal(renameRaw(SAMPLE, 'x'.repeat(300)).title.length, 200);
});
