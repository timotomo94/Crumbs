import test from 'node:test';
import assert from 'node:assert/strict';
import { getReady, hasReady, toolsFor } from '../src/ready.js';
import { buildRecipe } from '../src/recipe.js';
import { SAMPLE } from '../src/sample.js';

const tools = (...steps) => toolsFor([], steps);

test('names each tool once, with the size the recipe gives', () => {
  assert.deepEqual(tools('Heat the oil in a large skillet over medium heat.', 'Add the garlic to the skillet.', 'Take the pan off the heat.'), ['large frying pan']);
  assert.deepEqual(tools('Whisk the sauce in a small bowl.', 'Toss the tofu in a large bowl, then tip the sauce from the small bowl over it.'), ['whisk', 'small bowl', 'large bowl']);
  assert.deepEqual(tools('Line two rimmed baking sheets with parchment paper.'), ['2 rimmed baking sheets', 'baking paper']);
});

test('keeps different vessels apart', () => {
  assert.deepEqual(tools('Bring a large pot of salted water to a boil.', 'Meanwhile, melt the butter in a large nonstick frying pan.', 'Drain the pasta and add it to the pan.'), ['large pot', 'large nonstick frying pan', 'colander']);
  assert.deepEqual(tools('Brown the onions in a Dutch oven.', 'Return everything to the pot and cover with the lid.'), ['Dutch oven', 'lid']);
});

test('leaves out what is not a cooking tool', () => {
  assert.deepEqual(tools('Stir in the pot of yogurt.', 'Divide between bowls and serve.', 'Add the baking powder and the spice blend.'), []);
  assert.deepEqual(tools('Add the tomato sauce and allow the spices to blend.', 'Store leftovers in a jar. Reheat in the microwave.'), []);
  assert.deepEqual(tools('Crush the garlic in a mortar (alternatively, blend in a small food processor).'), ['mortar and pestle']);
});

test('adds tools the words imply', () => {
  assert.deepEqual(toolsFor(['1 cup grated cheddar', '1 can chickpeas, drained'], ['Mix everything.']), ['grater', 'colander']);
  assert.deepEqual(tools('Blend until smooth.'), ['blender']);
  assert.deepEqual(tools('Add everything to a food processor and blend until smooth.'), ['food processor']);
});

const ready = (ingredients, steps) => {
  const recipe = buildRecipe({ v: 1, title: 't', ingredients, steps: steps.map((text) => ({ text, section: '' })) });
  return getReady(ingredients, recipe.steps);
};

test('finds the oven temperature and the step that gives it', () => {
  assert.deepEqual(ready([], ['Chop the onion.', 'Preheat the oven to 400°F.']).oven, { deg: 400, unit: 'F', step: 1 });
  assert.deepEqual(ready([], ['Bake until golden.']).oven, { deg: null, unit: null, step: 0 });
  assert.equal(ready([], ['Brown the meat in a Dutch oven.', 'Add the baking powder.']).oven, null);
  assert.equal(ready([], ['Heat the oil to 350°F and fry the tofu.']).oven, null);
});

test('notices other things to get going', () => {
  const r = ready([], ['Preheat the grill.', 'Bring a large pot of salted water to a boil.']);
  assert.deepEqual(r.heat, ['grill']);
  assert.equal(r.water, 1);
});

test('lists ingredients that must be ready beforehand', () => {
  const r = ready(['1 cup cashews, soaked overnight', '1/2 cup butter, softened', '2 cups cooked rice', '1 cup uncooked quinoa', '2 cloves garlic, pressed', '1 block tofu, pressed'], ['Mix.']);
  assert.deepEqual(r.ahead, [0, 1, 2, 5]);
});

test('reports long waits, not cooking times', () => {
  const r = ready([], [
    'Marinate the tofu for at least 1 1/2 hours.',
    'Simmer for 45 minutes, then set aside.',
    'Let the dough rise for half an hour.',
    'Rest for 5 minutes.',
    'Chill overnight.',
    'Add the rest of the stock and stir for 30 minutes.',
  ]);
  assert.deepEqual(r.waits, [
    { step: 0, what: 'marinating', minutes: 90, overnight: false },
    { step: 2, what: 'rising', minutes: 30, overnight: false },
    { step: 4, what: 'chilling', minutes: null, overnight: true },
  ]);
});

test('the sample card', () => {
  const recipe = buildRecipe(SAMPLE);
  const r = getReady(SAMPLE.ingredients, recipe.steps);
  assert.deepEqual(r.tools, ['large baking sheet', 'colander']);
  assert.deepEqual(r.oven, { deg: 425, unit: 'F', step: 0 });
  assert.equal(hasReady(r), true);
  assert.equal(hasReady(getReady(['1 apple'], buildRecipe({ v: 1, title: 't', ingredients: ['1 apple'], steps: [{ text: 'Eat the apple.', section: '' }] }).steps)), false);
});
