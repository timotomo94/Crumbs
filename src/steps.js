// Writes the quantities into the method, so "chop the tomatoes" reads "chop 2 tomatoes".
//
// This is the matching engine: it finds where each step names an ingredient and puts that
// ingredient's amount there. It works on names only, so it can miss a step that says
// "the spices"; those ingredients are reported as unplaced instead of being dropped.
//
// Steps are stored as parts that do not depend on the unit system, and are turned into text
// for metric or imperial when shown. Another engine (an AI rewrite, say) can produce the same
// parts and everything else keeps working. Part types:
//   { t: 'text', v }                    plain words
//   { t: 'ing', i, v, one, many, w }    the words that name ingredient i; one/many are the last word
//                                       (w letters long) in singular and plural, for counted things
//   { t: 'amt', i, f, paren, bare }     the amount of ingredient i (f = fraction of it), written before
//                                       its name, or after it in brackets when paren is set
//   { t: 'q', qty, qtyMax, unit, scale } a measure the step states itself ("1 cup of the broth")
//   { t: 'temp', deg, unit }            a temperature
// Pure functions, no DOM.
import { amountText } from './ingredient.js';
import { NUMBER, convertMeasure, convertTemperature, formatMeasure, isCountUnit, quantityAtStart, unitAtStart, unitInfo } from './units.js';

// ---------- names ----------

/** Singular form, roughly: enough for "tomatoes" and "tomato" to meet. */
export function stem(word) {
  const w = word.toLowerCase();
  if (w === 'leaves') return 'leaf';
  if (w === 'halves') return 'half';
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(?:oes|ches|shes|sses|xes|zes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

const WORD = /[A-Za-zÀ-ÖØ-öø-ÿ]+/g;
const words = (text) => (text.toLowerCase().match(WORD) ?? []).map(stem);

/** Words in an ingredient name that say nothing about what it is. */
const FILLER = new Set(['of', 'the', 'a', 'an', 'for', 'to', 'in', 'with', 'such', 'as', 'your', 'choice', 'favorite', 'favourite', 'like', 'use', 'used', 'about', 'any', 'kind', 'type', 'style']);
/** Last words that never stand for the ingredient on their own: "the sauce" is not the soy sauce. */
const NOT_ALONE = new Set(['sauce', 'mixture', 'mix', 'dressing', 'marinade', 'batter', 'dough', 'filling', 'glaze', 'seasoning', 'spice', 'topping', 'garnish', 'liquid', 'ingredient', 'paste', 'powder', 'soda', 'cube', 'piece', 'slice', 'leaf', 'clove', 'seed', 'flake', 'half', 'chunk', 'blend', 'cut', 'roast', 'rub', 'wrap', 'roll', 'dip', 'spread', 'drizzle', 'pinch', 'dash']);
/** Last words that name a part or cut: "garlic cloves" is also just "garlic". */
const FORM = new Set(['leaf', 'clove', 'floret', 'stalk', 'sprig', 'fillet', 'breast', 'thigh', 'kernel', 'wedge', 'bulb', 'root', 'pod', 'stick', 'head', 'extract', 'cube', 'chunk', 'piece', 'slice', 'half', 'rib', 'spear']);
/** A word straight after a name that makes it something else: "tofu mixture", "garlic powder". */
const SOMETHING_ELSE = new Set(['mixture', 'mix', 'marinade', 'slurry', 'batter', 'dough', 'liquid', 'water', 'sauce', 'paste', 'powder', 'oil', 'milk', 'cream', 'butter', 'flour', 'broth', 'stock', 'dressing', 'glaze', 'filling', 'crust', 'layer', 'sugar', 'syrup', 'vinegar', 'seasoning', 'flake', 'seed', 'noodle', 'cheese', 'spice', 'blend']);
/** Words that only describe: on the left of "or" they need the other side's noun ("vegetable or canola oil"). */
const MODIFIER = new Set(['vegetable', 'veggie', 'olive', 'sesame', 'coconut', 'canola', 'avocado', 'sunflower', 'peanut', 'almond', 'oat', 'soy', 'rice', 'corn', 'lemon', 'lime', 'orange', 'red', 'green', 'white', 'yellow', 'black', 'brown', 'sweet', 'light', 'dark', 'baby', 'bell', 'fresh', 'dried', 'large', 'small', 'whole', 'smoked', 'hot', 'mild']);
/** Different names for the same thing, already in singular. */
const SAME_THING = [
  ['scallion', 'green onion', 'spring onion'], ['cilantro', 'coriander'], ['chickpea', 'garbanzo bean', 'garbanzo'],
  ['zucchini', 'courgette'], ['eggplant', 'aubergine'], ['cornstarch', 'corn starch', 'cornflour'],
  ['bell pepper', 'capsicum'], ['arugula', 'rocket'], ['powdered sugar', 'icing sugar', 'confectioner sugar'],
  ['baking soda', 'bicarbonate of soda'], ['all purpose flour', 'plain flour'], ['heavy cream', 'double cream', 'whipping cream'],
  ['stock', 'broth'], ['shrimp', 'prawn'], ['tomato paste', 'tomato puree'], ['red pepper flake', 'chili flake', 'chilli flake'],
  ['maple syrup', 'maple'], ['nutritional yeast', 'nooch'], ['ground beef', 'minced beef', 'beef mince'],
].map((group) => group.map((name) => name.split(' ')));

/** The separate things one ingredient line can be called: "soy sauce or tamari" is two names. */
function aliases(name) {
  const clean = name.toLowerCase().replace(/[()]/g, ' ');
  const options = clean.split(/\s+(?:or|and\/or)\s+|\s*\/\s*/).map((part) => part.trim()).filter(Boolean);
  const head = options.length > 1 ? words(options.at(-1)).at(-1) : null;
  const out = [];
  options.forEach((option, index) => {
    const tokens = words(option);
    const isLast = index === options.length - 1;
    if (!isLast && tokens.length === 1 && head && words(options.at(-1)).length > 1) {
      out.push(`${option} ${head}`);
      if (MODIFIER.has(tokens[0])) return;
    }
    out.push(option);
  });
  return out.flatMap((alias) => alias.split(/\s+(?:and|&)\s+/)).map((alias) => words(alias).filter((w) => !FILLER.has(w))).filter((tokens) => tokens.length);
}

/** Position of one word list inside another, or -1. */
function indexOfWords(tokens, part) {
  for (let i = 0; i + part.length <= tokens.length; i++) if (part.every((w, k) => tokens[i + k] === w)) return i;
  return -1;
}

/**
 * Every phrase a step might use for each ingredient, as Map(phrase -> [{ i, rank }]).
 * "extra-firm tofu" can be called "extra firm tofu", "firm tofu" or "tofu". Longer phrases rank higher.
 */
function phraseIndex(ingredients) {
  const index = new Map();
  let longest = 1;
  const add = (i, tokens, kind, whole) => {
    for (let k = 0; k < tokens.length; k++) {
      const length = tokens.length - k;
      const last = tokens.at(-1);
      if (length === 1 && (last.length < 3 || (whole > 1 && NOT_ALONE.has(last)))) continue;
      const phrase = tokens.slice(k).join(' ');
      const rank = length * 100 + (kind === 'same' ? 0 : k === 0 ? 20 : 10) + Math.round((length / whole) * 9);
      const entries = index.get(phrase) ?? [];
      const known = entries.find((entry) => entry.i === i);
      if (known) known.rank = Math.max(known.rank, rank);
      else entries.push({ i, rank });
      index.set(phrase, entries);
      longest = Math.max(longest, length);
    }
  };
  ingredients.forEach((ingredient, i) => {
    for (const tokens of aliases(ingredient.name)) {
      add(i, tokens, 'name', tokens.length);
      let short = tokens;
      while (short.length > 1 && FORM.has(short.at(-1))) {
        short = short.slice(0, -1);
        add(i, short, 'name', short.length);
      }
      for (const group of SAME_THING) {
        for (const member of group) {
          const at = indexOfWords(short, member);
          if (at < 0) continue;
          for (const other of group) {
            if (other !== member) add(i, [...short.slice(0, at), ...other, ...short.slice(at + member.length)], 'same', short.length);
          }
        }
      }
    }
  });
  return { index, longest };
}

// ---------- reading a step ----------

const DEGREE = '(?:°|º|˚|\\s?degrees?\\b)';
const TEMPERATURE = new RegExp(
  `(\\d{2,3})(?:${DEGREE}\\s?(F|C|Fahrenheit|Celsius)?\\b|\\s?(F|C)\\b(?<=\\d{3}\\s?[FC]))`
  + `(?:\\s?[/(,]\\s?(?:or\\s)?\\d{2,3}(?:${DEGREE})?\\s?(?:F|C|Fahrenheit|Celsius)?\\b\\)?)?`, 'gi');
const NUMBER_ANYWHERE = new RegExp(`(?<![\\w/.,½¼¾⅓⅔⅛-])(?:${NUMBER})`, 'g');
const COUNT_WORDS = '(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|another|each)';
const DESCRIBING = '(?:[a-z-]+ed|[a-z-]+ly|fresh|dry|firm|large|small|medium|big|hot|cold|warm|ripe|whole|raw|baby|ground|little|bit|few|couple|generous|good|heaping|scant)';
const COUNT_UNIT_WORD = '(?:cloves?|cans?|tins?|blocks?|bunch(?:es)?|pinch(?:es)?|dash(?:es)?|slices?|sticks?|sprigs?|heads?|stalks?|pieces?|packages?|packets?|packs?|jars?|handfuls?|bags?|box(?:es)?|bottles?|containers?|cartons?|drops?|knobs?|ears?|sheets?|strips?|splash(?:es)?|drizzles?|ribs?|scoops?|squares?|bulbs?|loaf|loaves)';
/** "2 ", "a pinch of ", "two large ": the step already says how many. */
const STATED_COUNT = new RegExp(`(?:^|[\\s(])(?:${NUMBER}|${COUNT_WORDS})\\s+(?:${DESCRIBING}\\s+){0,2}(?:${COUNT_UNIT_WORD}\\s+)?(?:of\\s+)?(?:the\\s+)?(?:${DESCRIBING}\\s+){0,3}$`, 'i');
/** "the can of ", "your block of ": names the package the amount is counted in. */
const PACKAGE_OF = new RegExp(`(?:(?<![\\w-])(?:the|your)\\s+)?(${COUNT_UNIT_WORD})\\s+of\\s+(?:the\\s+)?$`, 'i');
/** The words in front of a name: a determiner we may replace, then describing words we keep. */
const BEFORE_NAME = new RegExp(
  '(?:(?<![\\w-])(all of the|all the|the other half of the|the remaining half of the|half of the|half the|half of|half'
  + '|the remaining|remaining|the rest of the|rest of the|the reserved|reserved|some of the|a little of the|most of the|more of the'
  + `|the|your|both|some|more|extra|additional)\\s+)?((?:${DESCRIBING}\\s+){0,3})$`, 'i');
const HALF = new Set(['half of the', 'half the', 'half of', 'half']);
const REST = new Set(['the other half of the', 'the remaining half of the', 'the remaining', 'remaining', 'the rest of the', 'rest of the', 'the reserved', 'reserved']);
const SOME = new Set(['some of the', 'a little of the', 'most of the', 'more of the', 'some', 'more', 'extra', 'additional']);
const KEEP_WORDS = new Set(['all of the', 'all the', 'both']);
/** A step that points at ingredients without naming them. */
const POINTS_AT_OTHERS = /\b(?:ingredients|spices|seasonings|everything else)\b/i;

const overlaps = (spans, s, e) => spans.some((span) => s < span.e && e > span.s);

/** Temperatures and measures a step states itself. */
function statedSpans(text) {
  const spans = [];
  for (const m of text.matchAll(TEMPERATURE)) {
    const deg = Number(m[1]);
    const letter = (m[2] ?? m[3] ?? (deg >= 250 ? 'F' : 'C'))[0].toUpperCase();
    spans.push({ s: m.index, e: m.index + m[0].length, part: { t: 'temp', deg, unit: letter } });
  }
  NUMBER_ANYWHERE.lastIndex = 0;
  for (let m; (m = NUMBER_ANYWHERE.exec(text));) {
    const s = m.index;
    const quantity = quantityAtStart(text.slice(s));
    if (!quantity) continue;
    NUMBER_ANYWHERE.lastIndex = s + quantity.length;
    const gap = /^\s*-?\s*/.exec(text.slice(s + quantity.length))[0].length;
    const unit = unitAtStart(text.slice(s + quantity.length + gap));
    const dim = unit && unitInfo(unit.unit).dim;
    if (!unit || dim === 'count') continue;
    let e = s + quantity.length + gap + unit.length;
    // Pan sizes ("9x13-inch") stay as written.
    if (/(?:[x×]|\bby)[\s-]?$/i.test(text.slice(0, s)) || overlaps(spans, s, e)) continue;
    // "1 cup (240 ml)" or "200 g / 7 oz": the same amount twice. Keep the first, convert as needed.
    const twin = new RegExp(`^\\s?(?:\\(\\s?(?:about\\s)?|/\\s?)(?:${NUMBER})\\s?-?\\s?[a-z. ]{1,14}?\\)?(?=[\\s,.;:)]|$)`, 'i').exec(text.slice(e));
    if (twin) {
      const inner = twin[0].replace(/^[\s(/]+(?:about\s)?/i, '');
      const q2 = quantityAtStart(inner);
      const u2 = q2 && unitAtStart(inner.slice(q2.length).replace(/^\s*-?\s*/, ''));
      if (u2 && unitInfo(u2.unit).dim === dim && u2.unit !== unit.unit) e += twin[0].length;
    }
    spans.push({ s, e, part: { t: 'q', qty: quantity.qty, qtyMax: quantity.qtyMax, unit: unit.unit, scale: dim !== 'len' } });
    NUMBER_ANYWHERE.lastIndex = e;
  }
  return spans.sort((a, b) => a.s - b.s);
}

/** Singular and plural of the last word of a name, as { one, many }, or {} when unsure. */
function numberForms(word) {
  if (/[^s]s$/i.test(word) && stem(word) !== word.toLowerCase()) {
    const one = /ies$/i.test(word) ? `${word.slice(0, -3)}y` : /(?:oes|ches|shes|sses|xes|zes)$/i.test(word) ? word.slice(0, -2) : word.slice(0, -1);
    return { one, many: word };
  }
  if (/(?:s|sh|ch|x|z|o)$/i.test(word)) return /(?:ss|us|is|u|oo)$/i.test(word) ? {} : { one: word, many: `${word}es` };
  if (/[^aeiou]y$/i.test(word)) return { one: word, many: `${word.slice(0, -1)}ies` };
  if (/(?:ic|fu|ta|ce|ach|ale|ini|oli|ur|er|ad|lk|il)$/i.test(word)) return {}; // garlic, tofu, pasta, rice: not counted
  return { one: word, many: `${word}s` };
}

/** Base amount (ml or g) of an ingredient's first measure, with its dimension, or null. */
function baseAmount(ingredient) {
  const main = ingredient.measures[0];
  const info = main && unitInfo(main.unit);
  if (!info || !['vol', 'mass'].includes(info.dim) || ingredient.measures.length > 1) return null;
  return { dim: info.dim, amount: main.qty * info.base };
}

/**
 * Link the steps of a recipe to its ingredients.
 *   ingredients: parsed ingredients (see ingredient.js)
 *   steps: [{ text, section }]
 * Returns { steps: [{ text, section, parts, pointsAtOthers }], unplaced: [ingredient indexes no step names] }.
 */
export function linkSteps(ingredients, steps) {
  const { index, longest } = phraseIndex(ingredients);
  const state = ingredients.map(() => ({ introduced: false, usedFraction: 0, usedBase: 0, partial: false, named: false }));

  const pick = (entries) => {
    const top = Math.max(...entries.map((entry) => entry.rank));
    const best = entries.filter((entry) => entry.rank === top).sort((a, b) => a.i - b.i);
    return (best.find((entry) => !state[entry.i].introduced) ?? best[0]).i;
  };

  const linked = steps.map((step) => {
    const text = step.text;
    const spans = statedSpans(text);
    const tokens = [...text.matchAll(WORD)]
      .map((m) => ({ w: stem(m[0]), s: m.index, e: m.index + m[0].length }))
      .filter((token) => !overlaps(spans, token.s, token.e));
    const joined = (a, b) => /^[\s-]+$/.test(text.slice(a.e, b.s));
    const edits = []; // { at, remove, part } inserted amounts

    for (let t = 0; t < tokens.length; t++) {
      let found = null;
      for (let length = Math.min(longest, tokens.length - t); length >= 1 && !found; length--) {
        const run = tokens.slice(t, t + length);
        if (run.some((token, k) => k > 0 && !joined(run[k - 1], token))) continue;
        const entries = index.get(run.map((token) => token.w).join(' '));
        if (entries) found = { length, i: pick(entries) };
      }
      if (!found) continue;
      const first = tokens[t];
      const last = tokens[t + found.length - 1];
      const next = tokens[t + found.length];
      const nextJoined = Boolean(next) && joined(last, next);
      const ingredient = ingredients[found.i];
      t += found.length - 1;
      let end = last.e;
      let from = Boolean(ingredient.of);
      if (nextJoined && (next.w === 'juice' || next.w === 'zest') && !/juice|zest/i.test(ingredient.name)) {
        // "the lemon juice" when the list has "1 lemon": the amount is the fruit it comes from.
        end = next.e;
        from = true;
        t += 1;
      } else if (nextJoined && SOMETHING_ELSE.has(next.w)) {
        continue;
      }
      const start = first.s;
      const st = state[found.i];
      st.named = true;
      const mention = { t: 'ing', i: found.i, v: text.slice(start, end) };
      spans.push({ s: start, e: end, part: mention });

      const previous = spans.filter((span) => span.e <= start).sort((a, b) => b.e - a.e)[0];
      const before = text.slice(previous?.e ?? 0, start);
      const has = ingredient.measures.length > 0;
      const total = baseAmount(ingredient);

      // "1 tablespoon of the oil": the step states the amount itself.
      if (previous?.part.t === 'q' && new RegExp(`^\\s*(?:of\\s+)?(?:the\\s+)?(?:${DESCRIBING}\\s+){0,3}$`, 'i').test(before)) {
        const info = unitInfo(previous.part.unit);
        if (total && info.dim === total.dim && !previous.part.qtyMax) st.usedBase += previous.part.qty * info.base;
        else st.partial = true;
        st.introduced = true;
        continue;
      }
      if (STATED_COUNT.test(before)) {
        st.introduced = true;
        st.partial = true;
        continue;
      }
      if (!has) {
        st.introduced = true;
        continue;
      }

      const lead = BEFORE_NAME.exec(before);
      const determiner = lead[1]?.toLowerCase() ?? '';
      const describingAt = start - lead[2].length;
      const unitWord = unitInfo(ingredient.measures[0].unit);
      const namesUnit = unitWord && isCountUnit(ingredient.measures[0].unit)
        && ((nextJoined && end === last.e && next.w === stem(unitWord.label)) || words(text.slice(start, end)).includes(stem(unitWord.label)));
      // "half of the cumin (1 tbsp)": the author already added the amount in brackets.
      const alreadyThere = new RegExp(`^\\s*\\(\\s*(?:about\\s)?(?:${NUMBER})`, 'i').test(text.slice(end));
      const after = (f) => { if (!alreadyThere) edits.push({ at: end, remove: 0, part: { t: 'amt', i: found.i, f, paren: true, from } }); };

      if (HALF.has(determiner)) {
        st.introduced = true;
        st.usedFraction += 0.5;
        after(0.5);
      } else if (REST.has(determiner)) {
        if (st.usedFraction > 0 && st.usedFraction < 1 && !st.partial) {
          after(1 - st.usedFraction);
          st.usedFraction = 1;
        } else if (total && st.usedBase > 0 && st.usedBase < total.amount && !st.partial) {
          after((total.amount - st.usedBase) / total.amount);
          st.usedBase = total.amount;
        } else if (!st.introduced) {
          after(1);
        }
        st.introduced = true;
      } else if (SOME.has(determiner)) {
        st.introduced = true;
        st.partial = true;
      } else if (!st.introduced) {
        st.introduced = true;
        st.usedFraction = 1;
        const packaged = PACKAGE_OF.exec(before);
        if (from || KEEP_WORDS.has(determiner)) {
          after(1);
        } else if (packaged && unitWord && stem(packaged[1].toLowerCase()) === stem(unitWord.label)) {
          // "Drain the can of chickpeas" becomes "Drain 1 can (425 g) chickpeas".
          edits.push({ at: start - packaged[0].length, remove: packaged[0].length, part: { t: 'amt', i: found.i, f: 1 } });
        } else {
          const replace = determiner === 'the' || determiner === 'your';
          const at = replace ? describingAt - (before.length - lead.index - lead[2].length) : describingAt;
          edits.push({ at, remove: describingAt - at, part: { t: 'amt', i: found.i, f: 1, ...(namesUnit ? { bare: true } : {}) } });
          // "1 onion" but "2 onions": a counted ingredient's name follows its number.
          if (!ingredient.measures[0].unit && end === last.e) Object.assign(mention, numberForms(text.slice(last.s, last.e)), { w: last.e - last.s });
        }
      }
    }

    // Put it together in reading order.
    spans.sort((a, b) => a.s - b.s);
    const cuts = [
      ...spans.map((span) => ({ s: span.s, e: span.e, part: span.part })),
      ...edits.map((edit) => ({ s: edit.at, e: edit.at + edit.remove, part: edit.part })),
    ].sort((a, b) => a.s - b.s || a.e - b.e);
    const parts = [];
    let at = 0;
    for (const cut of cuts) {
      if (cut.s < at) continue; // an edit that would overlap something already placed
      if (cut.s > at) parts.push({ t: 'text', v: text.slice(at, cut.s) });
      parts.push(cut.part);
      at = cut.e;
    }
    if (at < text.length) parts.push({ t: 'text', v: text.slice(at) });
    return { text, section: step.section ?? '', parts, pointsAtOthers: POINTS_AT_OTHERS.test(text) };
  });

  const unplaced = state.flatMap((st, i) => (st.named ? [] : [i]));
  return { steps: linked, unplaced };
}

// ---------- showing a step ----------

/**
 * A step's parts as pieces of text for one unit system:
 * [{ text, kind }] with kind 'text', 'amount' (an ingredient's quantity), 'name' (an ingredient) or 'measure'.
 */
export function renderParts(parts, ingredients, { system = 'metric', scale = 1 } = {}) {
  return parts.map((part) => {
    switch (part.t) {
      case 'ing': {
        if (!part.many) return { text: part.v, kind: 'name', i: part.i };
        const main = ingredients[part.i].measures[0];
        const many = (main.qtyMax ?? main.qty) * scale > 1;
        return { text: part.v.slice(0, part.v.length - part.w) + (many ? part.many : part.one), kind: 'name', i: part.i };
      }
      case 'amt': {
        const ingredient = ingredients[part.i];
        const amount = amountText(ingredient, { system, scale, fraction: part.f ?? 1, bare: part.bare });
        if (!amount) return { text: '', kind: 'text' };
        if (!part.paren) return { text: `${amount} `, kind: 'amount', i: part.i };
        const source = part.from ? `from ${amount}${ingredient.measures[0].unit ? '' : ` ${ingredient.name}`}` : amount;
        return { text: ` (${source})`, kind: 'amount', i: part.i };
      }
      case 'q': {
        const scaled = { qty: part.qty * (part.scale ? scale : 1), qtyMax: part.qtyMax != null ? part.qtyMax * (part.scale ? scale : 1) : null, unit: part.unit };
        return { text: formatMeasure(convertMeasure(scaled, system)), kind: 'measure' };
      }
      case 'temp': {
        const shown = convertTemperature(part.deg, part.unit, system);
        return { text: `${shown.deg}°${shown.unit}`, kind: 'measure' };
      }
      default: return { text: part.v, kind: 'text' };
    }
  }).filter((piece) => piece.text);
}

/** A step as plain text. */
export const stepText = (parts, ingredients, options) => renderParts(parts, ingredients, options).map((piece) => piece.text).join('');

/** The ingredients a step brings in, with the fraction used: [{ i, f }]. One entry per ingredient. */
export function stepAmounts(parts) {
  const seen = new Map();
  for (const part of parts) if (part.t === 'amt') seen.set(part.i, (seen.get(part.i) ?? 0) + (part.f ?? 1));
  return [...seen].map(([i, f]) => ({ i, f }));
}

