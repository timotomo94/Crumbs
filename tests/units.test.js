import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertMeasure, convertTemperature, formatFraction, formatMeasure, formatMinutes, gramsPerCup, quantityAtStart, unitAtStart } from '../src/units.js';

const shown = (qty, unit, system, name) => formatMeasure(convertMeasure({ qty, qtyMax: null, unit }, system, name));

test('quantityAtStart reads fractions, mixed numbers, ranges and number words', () => {
  assert.equal(quantityAtStart('1 1/2 cups').qty, 1.5);
  assert.equal(quantityAtStart('1½ cups').qty, 1.5);
  assert.equal(quantityAtStart('½ tsp').qty, 0.5);
  assert.equal(quantityAtStart('1-1/2 cups').qty, 1.5);
  assert.deepEqual(quantityAtStart('2-3 tbsp'), { qty: 2, qtyMax: 3, length: 3 });
  assert.deepEqual(quantityAtStart('1 to 2 cloves'), { qty: 1, qtyMax: 2, length: 6 });
  assert.equal(quantityAtStart('14-ounce').qty, 14);
  assert.equal(quantityAtStart('400g').qty, 400);
  assert.equal(quantityAtStart('a pinch'), null);
  assert.equal(quantityAtStart('a pinch', { words: true }).qty, 1);
  assert.equal(quantityAtStart('half an onion', { words: true }).qty, 0.5);
  assert.equal(quantityAtStart('salt'), null);
});

test('unitAtStart knows unit names and does not mistake words for units', () => {
  assert.equal(unitAtStart('tablespoons soy sauce').unit, 'tbsp');
  assert.equal(unitAtStart('T soy sauce').unit, 'tbsp');
  assert.equal(unitAtStart('t. salt').unit, 'tsp');
  assert.equal(unitAtStart('fl. oz. milk').unit, 'floz');
  assert.equal(unitAtStart('cloves garlic').unit, 'clove');
  assert.equal(unitAtStart('g salt').unit, 'g');
  assert.equal(unitAtStart('garlic'), null);
  assert.equal(unitAtStart('canned tomatoes'), null);
  assert.equal(unitAtStart('in the pan'), null);
  assert.equal(unitAtStart('in. thick').unit, 'inch');
});

test('imperial weights become round metric ones', () => {
  assert.equal(shown(14, 'oz', 'metric'), '400 g');
  assert.equal(shown(15, 'oz', 'metric'), '425 g');
  assert.equal(shown(1, 'lb', 'metric'), '450 g');
  assert.equal(shown(2.5, 'lb', 'metric'), '1.15 kg');
  assert.equal(shown(1, 'inch', 'metric'), '2.5 cm');
});

test('cups become millilitres for liquids and grams for things you weigh', () => {
  assert.equal(shown(1, 'cup', 'metric', 'coconut milk'), '240 ml');
  assert.equal(shown(5, 'cup', 'metric', 'vegetable broth'), '1.2 l');
  assert.equal(shown(1, 'cup', 'metric', 'all-purpose flour'), '125 g');
  assert.equal(shown(0.5, 'cup', 'metric', 'creamy peanut butter'), '125 g');
  assert.equal(gramsPerCup('olive oil'), null);
  assert.equal(gramsPerCup('butternut squash') > 0, true);
});

test('spoons and counts are the same in both systems', () => {
  assert.equal(shown(2, 'tbsp', 'metric'), '2 tbsp');
  assert.equal(shown(2, 'tbsp', 'imperial'), '2 tbsp');
  assert.equal(shown(3, 'clove', 'imperial'), '3 cloves');
});

test('metric amounts become imperial ones a cook can measure', () => {
  assert.equal(shown(400, 'g', 'imperial'), '14 oz');
  assert.equal(shown(450, 'g', 'imperial'), '1 lb');
  assert.equal(shown(1, 'kg', 'imperial'), '2¼ lb');
  assert.equal(shown(250, 'ml', 'imperial'), '1 cup');
  assert.equal(shown(10, 'ml', 'imperial'), '2 tsp');
  assert.equal(shown(30, 'ml', 'imperial'), '2 tbsp');
});

test('a measure already in the wanted system is left alone, except 1000 g reads as 1 kg', () => {
  assert.equal(shown(300, 'ml', 'metric'), '300 ml');
  assert.equal(shown(1000, 'g', 'metric'), '1 kg');
  assert.equal(shown(1.5, 'cup', 'imperial'), '1½ cups');
});

test('formatFraction writes cook fractions; formatMeasure handles ranges and plurals', () => {
  assert.deepEqual([0.5, 1.5, 0.333, 0.667, 2.25, 0.97, 3].map(formatFraction), ['½', '1½', '1/3', '2/3', '2¼', '1', '3']);
  assert.equal(formatMeasure({ qty: 1, qtyMax: 2, unit: 'tbsp' }), '1–2 tbsp');
  assert.equal(formatMeasure({ qty: 2, qtyMax: null, unit: 'can' }), '2 cans');
  assert.equal(formatMeasure({ qty: 0.5, qtyMax: null, unit: 'cup' }), '½ cup');
  assert.equal(formatMeasure({ qty: 3, qtyMax: null, unit: null }), '3');
});

test('oven temperatures use the usual pairs', () => {
  assert.deepEqual(convertTemperature(400, 'F', 'metric'), { deg: 200, unit: 'C' });
  assert.deepEqual(convertTemperature(350, 'F', 'metric'), { deg: 180, unit: 'C' });
  assert.deepEqual(convertTemperature(180, 'C', 'imperial'), { deg: 350, unit: 'F' });
  assert.deepEqual(convertTemperature(200, 'C', 'metric'), { deg: 200, unit: 'C' });
  assert.deepEqual(convertTemperature(165, 'F', 'metric'), { deg: 75, unit: 'C' });
});

test('formatMinutes', () => {
  assert.equal(formatMinutes(25), '25 min');
  assert.equal(formatMinutes(70), '1 h 10 min');
  assert.equal(formatMinutes(120), '2 h');
  assert.equal(formatMinutes(null), '');
});
