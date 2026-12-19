import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountText, ingredientLine, parseIngredient } from '../src/ingredient.js';

const line = (text, options) => {
  const { amount, name, note } = ingredientLine(parseIngredient(text), options);
  return [amount, name, note];
};

test('amount, name and preparation are told apart', () => {
  assert.deepEqual(line('2 tablespoons soy sauce or tamari'), ['2 tbsp', 'soy sauce or tamari', '']);
  assert.deepEqual(line('3 cloves garlic, minced'), ['3 cloves', 'garlic', 'minced']);
  assert.deepEqual(line('1 large yellow onion, diced'), ['1 large', 'yellow onion', 'diced']);
  assert.deepEqual(line('2 tomatoes'), ['2', 'tomatoes', '']);
  assert.deepEqual(line('Salt and pepper, to taste'), ['', 'Salt and pepper', 'to taste']);
  assert.deepEqual(line('Fresh cilantro for garnish'), ['', 'Fresh cilantro', 'for garnish']);
  assert.deepEqual(line('▢ 1 tbsp neutral oil (such as avocado oil)'), ['1 tbsp', 'neutral oil', 'such as avocado oil']);
});

test('a package with its size keeps both, and the size is converted', () => {
  assert.deepEqual(line('1 (14-ounce) block extra-firm tofu, drained and pressed'), ['1 block (400 g)', 'extra-firm tofu', 'drained and pressed']);
  assert.deepEqual(line('2 15-ounce cans chickpeas, drained'), ['2 cans (425 g)', 'chickpeas', 'drained']);
  assert.deepEqual(line('One 15-ounce can chickpeas'), ['1 can (425 g)', 'chickpeas', '']);
  assert.deepEqual(line('400g tin chopped tomatoes'), ['1 tin (400 g)', 'chopped tomatoes', '']);
  assert.equal(line('1 (14-ounce) block tofu', { system: 'imperial' })[0], '1 block (14 oz)');
});

test('a can of something poured is sized by volume', () => {
  assert.equal(line('1 can (13.5 oz) full-fat coconut milk')[0], '1 can (400 ml)');
});

test('metric is the default and imperial is as written', () => {
  assert.equal(line('1 1/2 lbs butternut squash, peeled and cubed')[0], '675 g');
  assert.equal(line('1 1/2 lbs butternut squash, peeled and cubed', { system: 'imperial' })[0], '1½ lb');
  assert.equal(line('4 cups baby spinach')[0], '120 g');
  assert.equal(line('250 ml water', { system: 'imperial' })[0], '1 cup');
  assert.equal(line('500 g flour')[0], '500 g');
});

test("the author's own conversion is preferred over ours", () => {
  const ingredient = parseIngredient('1 cup (250 ml) vegetable broth');
  assert.equal(amountText(ingredient, { system: 'metric' }), '250 ml');
  assert.equal(amountText(ingredient, { system: 'imperial' }), '1 cup');
});

test('two measures joined by plus are both kept', () => {
  assert.equal(line('1 tablespoon + 1 teaspoon cornstarch')[0], '1 tbsp + 1 tsp');
  assert.equal(line('1 cup plus 2 tablespoons all-purpose flour', { system: 'imperial' })[0], '1 cup + 2 tbsp');
});

test('scaling multiplies the amount but not the package size', () => {
  const tofu = parseIngredient('1 (14-ounce) block extra-firm tofu');
  assert.equal(amountText(tofu, { scale: 2 }), '2 blocks (400 g)');
  assert.equal(amountText(parseIngredient('1/2 teaspoon salt'), { scale: 3 }), '1½ tsp');
  assert.equal(amountText(parseIngredient('500 g flour'), { scale: 2 }), '1 kg');
});

test('half of a can is given by its contents', () => {
  const milk = parseIngredient('1 (13.5-ounce) can coconut milk');
  assert.equal(amountText(milk, { fraction: 0.5 }), '200 ml');
});

test('juice of a fruit, nested brackets, prices and footnote stars', () => {
  assert.deepEqual(line('Juice of 1 lime'), ['juice of 1', 'lime', '']);
  assert.deepEqual(line('2 Tbsp ground cumin ((divided))'), ['2 tbsp', 'ground cumin', 'divided']);
  assert.deepEqual(line('1/4 tsp cayenne* ($0.02)'), ['¼ tsp', 'cayenne', '']);
  assert.deepEqual(line('1/2 tsp each sea salt and black pepper'), ['½ tsp', 'sea salt and black pepper', '']);
});

test('a counting word with nothing after it is the ingredient itself', () => {
  assert.deepEqual(line('3 cloves'), ['3', 'cloves', '']);
});
