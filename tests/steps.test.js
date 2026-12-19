import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIngredient } from '../src/ingredient.js';
import { linkSteps, stem, stepAmounts, stepText } from '../src/steps.js';

/** The steps of a small recipe as text, plus what was left unplaced. */
function written(ingredientLines, stepTexts, options) {
  const ingredients = ingredientLines.map(parseIngredient);
  const { steps, unplaced } = linkSteps(ingredients, stepTexts.map((text) => ({ text })));
  return { ingredients, steps, text: steps.map((step) => stepText(step.parts, ingredients, options)), unplaced: unplaced.map((i) => ingredients[i].name) };
}

test('stem brings singular and plural together', () => {
  assert.deepEqual(['tomatoes', 'tomato', 'berries', 'leaves', 'chickpeas', 'hummus', 'couscous', 'radishes'].map(stem),
    ['tomato', 'tomato', 'berry', 'leaf', 'chickpea', 'hummus', 'couscous', 'radish']);
});

test('the quantity is written where a step names the ingredient', () => {
  const { text } = written(['2 tomatoes', '2 tablespoons soy sauce', '1 (14-ounce) block extra-firm tofu, pressed'],
    ['Chop the tomatoes.', 'Add tofu and the soy sauce.']);
  assert.deepEqual(text, ['Chop 2 tomatoes.', 'Add 1 block (400 g) tofu and 2 tbsp soy sauce.']);
});

test('describing words stay between the quantity and the name', () => {
  const { text } = written(['1 (14-ounce) block tofu'], ['Cut the pressed tofu into cubes.']);
  assert.deepEqual(text, ['Cut 1 block (400 g) pressed tofu into cubes.']);
});

test('the quantity is given once: later mentions stay as they are', () => {
  const { text } = written(['1 (14-ounce) block tofu', '1 tablespoon cornstarch'],
    ['Cube the tofu.', 'Toss the tofu with the cornstarch.', 'Bake the tofu until crisp.']);
  assert.deepEqual(text, ['Cube 1 block (400 g) tofu.', 'Toss the tofu with 1 tbsp cornstarch.', 'Bake the tofu until crisp.']);
});

test('units follow the chosen system, and temperatures and lengths in the text are converted', () => {
  const lines = ['1 1/2 lbs butternut squash', '1 cup vegetable broth'];
  const steps = ['Heat the oven to 400°F (200°C). Cut the squash into 1-inch cubes and add the broth.'];
  assert.deepEqual(written(lines, steps).text, ['Heat the oven to 200°C. Cut 675 g squash into 2.5 cm cubes and add 240 ml broth.']);
  assert.deepEqual(written(lines, steps, { system: 'imperial' }).text, ['Heat the oven to 400°F. Cut 1½ lb squash into 1 inch cubes and add 1 cup broth.']);
});

test('a divided ingredient: half, then the rest', () => {
  const { text } = written(['1 (13.5-ounce) can coconut milk', '1 cup vegetable broth'],
    ['Pour in half of the coconut milk and 1/2 cup of the broth.', 'Add the remaining coconut milk and the rest of the broth.']);
  assert.deepEqual(text, [
    'Pour in half of the coconut milk (200 ml) and 120 ml of the broth.',
    'Add the remaining coconut milk (200 ml) and the rest of the broth (120 ml).',
  ]);
});

test('an amount the step states itself is kept, converted and scaled, not doubled up', () => {
  const lines = ['3 tablespoons olive oil, divided', '2 cloves garlic'];
  const steps = ['Heat 2 tablespoons of the olive oil.', 'Mince 2 cloves of garlic, then drizzle with the remaining olive oil.'];
  assert.deepEqual(written(lines, steps).text, ['Heat 2 tbsp of the olive oil.', 'Mince 2 cloves of garlic, then drizzle with the remaining olive oil (1 tbsp).']);
  assert.equal(written(lines, steps, { scale: 2 }).text[0], 'Heat 4 tbsp of the olive oil.');
});

test('a counted ingredient agrees with its number, also after scaling', () => {
  const lines = ['1 large yellow onion, diced', '4 cloves garlic'];
  const steps = ['Add the onions and the garlic cloves.'];
  assert.deepEqual(written(lines, steps).text, ['Add 1 large onion and 4 garlic cloves.']);
  assert.deepEqual(written(lines, steps, { scale: 2 }).text, ['Add 2 large onions and 8 garlic cloves.']);
});

test('"the sauce" is not the soy sauce, and "tofu mixture" is not the tofu', () => {
  const { text, unplaced } = written(['2 tablespoons soy sauce', '1 block tofu'], ['Pour the sauce over the tofu mixture.']);
  assert.deepEqual(text, ['Pour the sauce over the tofu mixture.']);
  assert.deepEqual(unplaced, ['soy sauce', 'tofu']);
});

test('the longer name wins, and alternatives each count', () => {
  const { text } = written(['1 tablespoon coconut oil', '1 can coconut milk', '2 tablespoons soy sauce or tamari', '1/2 cup fresh cilantro'],
    ['Melt the coconut oil, add the coconut milk and the tamari.', 'Top with coriander.']);
  assert.deepEqual(text, ['Melt 1 tbsp coconut oil, add 1 can coconut milk and 2 tbsp tamari.', 'Top with 15 g coriander.']);
});

test('juice named in a step gets the fruit it comes from', () => {
  const { text } = written(['Juice of 1 lime', '1 lemon'], ['Squeeze in the lime juice and the lemon juice.']);
  assert.deepEqual(text, ['Squeeze in the lime juice (from 1 lime) and the lemon juice (from 1 lemon).']);
});

test('ingredients no step names are reported, and steps that point at them are marked', () => {
  const { steps, unplaced } = written(['1 teaspoon ground cumin', '1 teaspoon paprika', '1 onion'], ['Dice the onion.', 'Stir in the spices.']);
  assert.deepEqual(unplaced, ['ground cumin', 'paprika']);
  assert.deepEqual(steps.map((step) => step.pointsAtOthers), [false, true]);
});

test('stepAmounts lists what a step brings in', () => {
  const { steps } = written(['2 tomatoes', '1 can coconut milk'], ['Chop the tomatoes and add half the coconut milk.']);
  assert.deepEqual(stepAmounts(steps[0].parts), [{ i: 0, f: 1 }, { i: 1, f: 0.5 }]);
});

test('pan sizes, times and step numbers are not treated as amounts', () => {
  const { text } = written(['1 cup flour'], ['Line a 9x13-inch pan. Bake for 20-25 minutes at 350 degrees.']);
  assert.deepEqual(text, ['Line a 9x13-inch pan. Bake for 20-25 minutes at 180°C.']);
});
