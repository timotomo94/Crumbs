import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlToText, isBotCheck, parseDuration, recipeFromHtml, recipeFromPage, recipeFromText } from '../src/extract.js';

// A page in the shape recipe plugins produce: a story, then the recipe as JSON-LD inside @graph.
const PAGE = `<!doctype html><html><head><title>Crispy Tofu | Some Blog</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
 {"@type":"WebSite","name":"Some Blog"},
 {"@type":["Recipe","NewsArticle"],"name":"Crispy Baked Tofu &amp; Rice","author":{"@type":"Person","name":"A. Cook"},
  "recipeYield":["4","4 servings"],"prepTime":"PT10M","cookTime":"PT25M","totalTime":"PT35M",
  "recipeIngredient":["1 (14-ounce) block extra-firm tofu","1 tablespoon soy sauce","1&frac12; cups rice"],
  "recipeInstructions":[
   {"@type":"HowToSection","name":"Tofu","itemListElement":[
     {"@type":"HowToStep","text":"Preheat the oven to 400&deg;F."},
     {"@type":"HowToStep","name":"Toss","text":"<p>Toss the tofu with the soy sauce.</p>"}]},
   {"@type":"HowToStep","text":"Step 3: Cook the rice."}]}]}</script>
</head><body><h1>Crispy Tofu</h1><p>When I was a child, my grandmother...</p></body></html>`;

test('the recipe is read from the page data, without the story around it', () => {
  const raw = recipeFromHtml(PAGE, 'https://example.com/crispy-tofu/');
  assert.equal(raw.title, 'Crispy Baked Tofu & Rice');
  assert.equal(raw.author, 'A. Cook');
  assert.equal(raw.servings, 4);
  assert.deepEqual([raw.prep, raw.cook, raw.total], [10, 25, 35]);
  assert.deepEqual(raw.ingredients, ['1 (14-ounce) block extra-firm tofu', '1 tablespoon soy sauce', '1½ cups rice']);
  assert.deepEqual(raw.steps, [
    { text: 'Preheat the oven to 400°F.', section: 'Tofu' },
    { text: 'Toss the tofu with the soy sauce.', section: 'Tofu' },
    { text: 'Cook the rice.', section: '' },
  ]);
  assert.equal(raw.url, 'https://example.com/crispy-tofu/');
});

test('instructions given as one block of text are split into steps', () => {
  const html = `<script type="application/ld+json">{"@type":"Recipe","name":"Toast","recipeIngredient":["2 slices bread"],
    "recipeInstructions":"Toast the bread.\\nButter it."}</script>`;
  assert.deepEqual(recipeFromHtml(html).steps.map((step) => step.text), ['Toast the bread.', 'Butter it.']);
});

test('pages without a recipe, or with broken data, give null', () => {
  assert.equal(recipeFromHtml('<html><body>Hello</body></html>'), null);
  assert.equal(recipeFromHtml('<script type="application/ld+json">{not json</script>'), null);
  assert.equal(recipeFromHtml('<script type="application/ld+json">{"@type":"Recipe","name":"Empty"}</script>'), null);
});

test('parseDuration', () => {
  assert.equal(parseDuration('PT1H30M'), 90);
  assert.equal(parseDuration('PT45M'), 45);
  assert.equal(parseDuration('P0DT0H20M'), 20);
  assert.equal(parseDuration('20 minutes'), null);
});

const COPIED = `Some Blog
Crispy Tofu
Jump to Recipe
I love tofu. Ingredients matter, so buy good tofu.
Crispy Tofu
Prep Time: 10 mins   Cook Time: 25 mins   Servings: 4
Ingredients
1x 2x 3x
1 block extra-firm tofu
1 tablespoon soy sauce
For serving:
Rice
Instructions
1. Preheat the oven to 400F.
2. Toss the tofu with the soy sauce and bake.
Notes
Keeps for 3 days.
Leave a comment`;

test('copied page text: the lines between the headings are the recipe', () => {
  const raw = recipeFromText(COPIED, '', 'Crispy Tofu');
  assert.equal(raw.title, 'Crispy Tofu');
  assert.deepEqual(raw.ingredients, ['1 block extra-firm tofu', '1 tablespoon soy sauce', 'Rice']);
  assert.deepEqual(raw.steps.map((step) => step.text), ['Preheat the oven to 400F.', 'Toss the tofu with the soy sauce and bake.']);
  assert.deepEqual([raw.servings, raw.prep, raw.cook], [4, 10, 25]);
});

const READER_TEXT = `Title: Chickpea Stew

URL Source: https://example.com/stew

Markdown Content:
A long story about stew.

#### Spice mix

*   ▢  2 Tbsp garam masala
*   ▢  1/2 tsp cumin

#### Everything else

*   ▢  1 yellow onion
*   ▢  1 15oz. can chickpeas

[Print](https://example.com/print)

*   Dice the onion and cook it in a large pot until soft and golden.

*   Add the spices and the chickpeas and simmer for 15 minutes.

Nutrition: 300 kcal`;

test("a reader's text without headings: the recipe is found by its shape", () => {
  const raw = recipeFromText(READER_TEXT, 'https://example.com/stew');
  assert.equal(raw.title, 'Chickpea Stew');
  assert.deepEqual(raw.ingredients, ['2 Tbsp garam masala', '1/2 tsp cumin', '1 yellow onion', '1 15oz. can chickpeas']);
  assert.equal(raw.steps.length, 2);
});

test('text without a recipe gives null', () => {
  assert.equal(recipeFromText('Hello there.\nNothing to cook here.'), null);
});

test('recipeFromPage falls back from page data to page text', () => {
  const html = '<html><head><title>Toast | Blog</title></head><body><h2>Ingredients</h2><ul><li>2 slices bread</li><li>1 tbsp butter</li></ul><h2>Method</h2><ol><li>Toast the bread until golden.</li><li>Spread the butter on it.</li></ol></body></html>';
  const raw = recipeFromPage(html, 'https://example.com/toast');
  assert.equal(raw.title, 'Toast');
  assert.deepEqual(raw.ingredients, ['2 slices bread', '1 tbsp butter']);
  assert.equal(raw.steps.length, 2);
  assert.equal(recipeFromPage(PAGE).title, 'Crispy Baked Tofu & Rice');
});

test('htmlToText drops scripts and keeps one block per line', () => {
  assert.equal(htmlToText('<p>One</p><script>var x = "<p>no</p>";</script><p>Two &amp; three</p>').replace(/\s+/g, ' ').trim(), 'One Two & three');
});

test('a bot check page is recognised', () => {
  assert.equal(isBotCheck('<html><head><title>Just a moment...</title></head></html>'), true);
  assert.equal(isBotCheck(PAGE), false);
});
