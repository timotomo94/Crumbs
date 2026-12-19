// Turns a raw recipe (what was read from a page) into the recipe the app shows:
// ingredients taken apart, steps linked to them. Pure functions, no DOM.
import { parseIngredient } from './ingredient.js';
import { getReady, hasReady } from './ready.js';
import { linkSteps } from './steps.js';

const LONG_STEP = 380; // characters; more than this does not fit one card on a phone
const CARD_TEXT = 260;

/** A long paragraph as several steps, cut between sentences. */
export function splitLongStep(step) {
  if (step.text.length <= LONG_STEP) return [step];
  const sentences = step.text.match(/[^.!?]+(?:[.!?]+(?:["')\]]+)?|$)(?:\s+|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [step.text];
  const out = [];
  let current = '';
  for (const sentence of sentences) {
    // Keep "1. " and "e.g. " style fragments with what follows.
    if (current && current.length + sentence.length > CARD_TEXT && current.length > 60 && !/\b(?:\d+|e\.g|i\.e|approx|min|tbsp|tsp|oz|lb)\.$/i.test(current)) {
      out.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) out.push(current);
  return out.map((text) => ({ ...step, text }));
}

/** A short, stable id for a recipe, so importing the same page twice gives the same card. */
export function recipeId(raw) {
  const text = `${raw.url || ''}|${raw.title}|${raw.ingredients.join('|')}`;
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = (a * 33) ^ c;
    b = (b * 33) ^ c;
  }
  return ((a >>> 0) * 4096 + ((b >>> 0) & 4095)).toString(36);
}

/**
 * The same recipe under another name. The id is pinned first, because it is worked out from the
 * title: a renamed card must stay the card it was. Returns null when the name is empty.
 */
export function renameRaw(raw, title) {
  const name = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return name ? { ...raw, id: raw.id ?? recipeId(raw), title: name } : null;
}

/** The site a recipe came from, without "www.". */
export function sourceName(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * The recipe as the app shows it.
 * `raw.parts`, when present, holds steps already linked by another engine (see steps.js for the
 * part types); otherwise the matching engine links them here.
 */
export function buildRecipe(raw) {
  const ingredients = raw.ingredients.map(parseIngredient);
  const steps = raw.steps.flatMap(splitLongStep);
  const linked = Array.isArray(raw.parts) && raw.parts.length === raw.steps.length
    ? { steps: raw.steps.map((step, n) => ({ text: step.text, section: step.section ?? '', parts: raw.parts[n], pointsAtOthers: false })), unplaced: [] }
    : linkSteps(ingredients, steps);
  const ready = getReady(raw.ingredients, linked.steps);
  return {
    id: raw.id ?? recipeId(raw),
    raw,
    title: raw.title || 'Untitled recipe',
    url: raw.url || '',
    source: sourceName(raw.url),
    author: raw.author || '',
    servings: raw.servings || null,
    prep: raw.prep || null,
    cook: raw.cook || null,
    total: raw.total || ((raw.prep || 0) + (raw.cook || 0) || null),
    ingredients,
    steps: linked.steps,
    unplaced: linked.unplaced,
    ready: hasReady(ready) ? ready : null, // tools, oven and waits: the card before step 1
  };
}
