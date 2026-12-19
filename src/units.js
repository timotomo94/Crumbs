// Units: what a recipe measure means, and how to show it in metric or imperial.
// Pure functions, no DOM.

/**
 * dim: vol (base ml), mass (base g), len (base cm), count (things: cloves, cans).
 * system: which kitchen the unit belongs to. Spoons belong to both, so they are never converted.
 */
const UNITS = {
  tsp: { dim: 'vol', system: 'both', base: 5, label: 'tsp', names: ['tsp', 'tsps', 'teaspoon', 'teaspoons'] },
  tbsp: { dim: 'vol', system: 'both', base: 15, label: 'tbsp', names: ['tbsp', 'tbsps', 'tbs', 'tbl', 'tablespoon', 'tablespoons'] },
  cup: { dim: 'vol', system: 'imperial', base: 240, label: 'cup', plural: 'cups', names: ['cup', 'cups'] },
  floz: { dim: 'vol', system: 'imperial', base: 29.57, label: 'fl oz', names: ['fl oz', 'fl. oz', 'fluid ounce', 'fluid ounces'] },
  pint: { dim: 'vol', system: 'imperial', base: 473, label: 'pint', plural: 'pints', names: ['pint', 'pints', 'pt'] },
  quart: { dim: 'vol', system: 'imperial', base: 946, label: 'quart', plural: 'quarts', names: ['quart', 'quarts', 'qt', 'qts'] },
  gallon: { dim: 'vol', system: 'imperial', base: 3785, label: 'gallon', plural: 'gallons', names: ['gallon', 'gallons', 'gal'] },
  ml: { dim: 'vol', system: 'metric', base: 1, label: 'ml', names: ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'] },
  cl: { dim: 'vol', system: 'metric', base: 10, label: 'cl', names: ['cl', 'centiliter', 'centiliters', 'centilitre', 'centilitres'] },
  dl: { dim: 'vol', system: 'metric', base: 100, label: 'dl', names: ['dl', 'deciliter', 'deciliters', 'decilitre', 'decilitres'] },
  l: { dim: 'vol', system: 'metric', base: 1000, label: 'l', names: ['l', 'liter', 'liters', 'litre', 'litres'] },
  g: { dim: 'mass', system: 'metric', base: 1, label: 'g', names: ['g', 'gr', 'gram', 'grams', 'gramme', 'grammes'] },
  kg: { dim: 'mass', system: 'metric', base: 1000, label: 'kg', names: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'] },
  oz: { dim: 'mass', system: 'imperial', base: 28.35, label: 'oz', names: ['oz', 'ounce', 'ounces'] },
  lb: { dim: 'mass', system: 'imperial', base: 453.6, label: 'lb', names: ['lb', 'lbs', 'pound', 'pounds'] },
  inch: { dim: 'len', system: 'imperial', base: 2.54, label: 'inch', plural: 'inches', names: ['inch', 'inches'] },
  cm: { dim: 'len', system: 'metric', base: 1, label: 'cm', names: ['cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres'] },
  mm: { dim: 'len', system: 'metric', base: 0.1, label: 'mm', names: ['mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres'] },
};

/** Things you count. Each is [singular, plural, ...other spellings]. */
const COUNT_UNITS = [
  ['clove', 'cloves'], ['can', 'cans'], ['tin', 'tins'], ['block', 'blocks'], ['bunch', 'bunches'],
  ['pinch', 'pinches'], ['dash', 'dashes'], ['slice', 'slices'], ['stick', 'sticks'], ['sprig', 'sprigs'],
  ['head', 'heads'], ['stalk', 'stalks'], ['piece', 'pieces'], ['package', 'packages', 'pkg', 'packet', 'packets', 'pack', 'packs'],
  ['jar', 'jars'], ['handful', 'handfuls'], ['bag', 'bags'], ['box', 'boxes'], ['bottle', 'bottles'],
  ['container', 'containers'], ['carton', 'cartons'], ['drop', 'drops'], ['knob', 'knobs'], ['ear', 'ears'],
  ['sheet', 'sheets'], ['strip', 'strips'], ['splash', 'splashes'], ['drizzle', 'drizzles'], ['rib', 'ribs'],
  ['scoop', 'scoops'], ['square', 'squares'], ['bulb', 'bulbs'], ['loaf', 'loaves'],
];
for (const [singular, plural, ...others] of COUNT_UNITS) {
  UNITS[singular] = { dim: 'count', system: 'both', label: singular, plural, names: [singular, plural, ...others] };
}

const UNIT_BY_NAME = new Map();
for (const [key, unit] of Object.entries(UNITS)) for (const name of unit.names) UNIT_BY_NAME.set(name, key);

/** Unit names as one regex alternation, longest first, so "tablespoons" wins over "tablespoon" and "t". */
const UNIT_NAMES = [...UNIT_BY_NAME.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.\s]+/g, '\\.?\\s*'));
const UNIT_AT_START = new RegExp(`^(${UNIT_NAMES.join('|')})\\b\\.?`, 'i');

export const unitInfo = (key) => UNITS[key] ?? null;
export const isCountUnit = (key) => UNITS[key]?.dim === 'count';
/** True for units that turn into something else when the system changes (cups, grams), false for spoons and counts. */
export const isConvertible = (key) => ['metric', 'imperial'].includes(UNITS[key]?.system);

/**
 * The unit a string starts with: { unit, length } or null.
 * "T" and "t" are tablespoon and teaspoon, "c" is cup; they only count straight after a number,
 * which is where the caller looks.
 */
export function unitAtStart(text) {
  const short = /^(T|t|c|C)\b\.?(?=\s|$)/.exec(text);
  if (short) return { unit: short[1] === 'T' ? 'tbsp' : short[1] === 't' ? 'tsp' : 'cup', length: short[0].length };
  if (/^["″](?=[\s,.;)-]|$)/.test(text)) return { unit: 'inch', length: 1 };
  if (/^in\.?(?=\s*(?:[,;)]|$|thick|wide|long|deep|piece|pieces|cube|cubes|chunk|chunks|dice|slice|slices))/i.test(text)) {
    return { unit: 'inch', length: /^in\.?/i.exec(text)[0].length };
  }
  const m = UNIT_AT_START.exec(text);
  if (!m) return null;
  const key = UNIT_BY_NAME.get(m[1].toLowerCase().replace(/\./g, '').replace(/\s+/g, ' '));
  return key ? { unit: key, length: m[0].length } : null;
}

// ---------- numbers ----------

const VULGAR = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅕': 0.2, '⅖': 0.4, '⅗': 0.6, '⅘': 0.8, '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, half: 0.5 };
const VULGAR_CLASS = `[${Object.keys(VULGAR).join('')}]`;
/** One number: "1 1/2", "1½", "1/2", "½", "1.5", "1,5", "12". */
export const NUMBER = `(?:\\d+\\s+\\d+\\s?/\\s?\\d+|\\d+\\s?/\\s?\\d+|\\d+(?:[.,]\\d+)?\\s?${VULGAR_CLASS}|\\d+(?:[.,]\\d{1,2})?(?!\\d)|${VULGAR_CLASS})`;
const NUMBER_AT_START = new RegExp(`^${NUMBER}`);
/** A second number that makes it a range: "1-2", "1 to 2", "1 – 2". */
const RANGE_AT_START = new RegExp(`^\\s?(?:-|–|—|to|or)\\s?(${NUMBER})`, 'i');

/** Value of one number as written. */
export function numberValue(text) {
  const t = text.trim();
  let m;
  if ((m = /^(\d+)\s+(\d+)\s?\/\s?(\d+)$/.exec(t))) return +m[1] + m[2] / m[3];
  if ((m = /^(\d+)\s?\/\s?(\d+)$/.exec(t))) return m[1] / m[2];
  if ((m = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s?(${VULGAR_CLASS})$`).exec(t))) return parseFloat(m[1].replace(',', '.')) + VULGAR[m[2]];
  if (VULGAR[t] != null) return VULGAR[t];
  return parseFloat(t.replace(',', '.'));
}

/**
 * The quantity a string starts with: { qty, qtyMax, length } or null.
 * qtyMax is set for a range ("1-2 tablespoons"). Number words count only when `words` is true.
 */
export function quantityAtStart(text, { words = false } = {}) {
  let m = NUMBER_AT_START.exec(text);
  let qty;
  let length;
  if (m) {
    qty = numberValue(m[0]);
    length = m[0].length;
    // "1-1/2 cups" is one and a half, not a range.
    const mixed = /^-(\d+)\/(\d+)/.exec(text.slice(length));
    if (mixed && Number.isInteger(qty) && mixed[1] / mixed[2] < 1) {
      qty += mixed[1] / mixed[2];
      length += mixed[0].length;
    }
  } else if (words && (m = /^(an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half)\b(?:\s+(?:of\s+)?an?\b)?/i.exec(text))) {
    qty = WORDS[m[1].toLowerCase()];
    length = m[0].length;
  } else {
    return null;
  }
  if (!Number.isFinite(qty)) return null;
  const range = RANGE_AT_START.exec(text.slice(length));
  if (range) {
    const max = numberValue(range[1]);
    if (Number.isFinite(max) && max > qty) return { qty, qtyMax: max, length: length + range[0].length };
  }
  return { qty, qtyMax: null, length };
}

// ---------- conversion ----------

/**
 * Grams in one cup, for things you would weigh in a metric kitchen. First match wins,
 * so the specific names come first. Liquids are left out on purpose: they stay millilitres.
 */
const DENSITIES = [
  [/powdered sugar|icing sugar|confectioner/, 120],
  [/coconut sugar/, 160],
  [/sugar/, 200],
  [/almond flour|almond meal|oat flour/, 100],
  [/coconut flour/, 120],
  [/flour/, 125],
  [/corn ?starch|cornflour|arrowroot|tapioca/, 120],
  [/cocoa|cacao powder/, 85],
  [/oats/, 90],
  [/nutritional yeast/, 60],
  [/panko|bread ?crumbs/, 60],
  [/cooked\b.*\b(?:rice|quinoa)/, 160],
  [/rice(?! (?:vinegar|wine|milk|noodle|paper))/, 190],
  [/quinoa/, 170],
  [/lentils/, 190],
  [/couscous|bulgur/, 170],
  [/dried (?:chickpeas|beans)/, 190],
  [/chickpeas|beans(?! sprouts)/, 165],
  [/peanut butter|almond butter|cashew butter|nut butter|tahini/, 250],
  [/butter(?!nut|milk)/, 225],
  [/cashews|almonds|walnuts|pecans|peanuts|hazelnuts|pistachios|\bnuts\b/, 140],
  [/chocolate chips|chocolate chunks/, 170],
  [/raisins|dried cranberries|sultanas/, 150],
  [/shredded coconut|desiccated coconut|coconut flakes/, 85],
  [/parmesan/, 90],
  [/cheddar|mozzarella|shredded cheese|grated cheese|feta/, 110],
  [/yogh?urt/, 245],
  [/spinach|kale|arugula|rocket|lettuce|basil|cilantro|coriander leaves|parsley|mint/, 30],
  [/peas|corn kernels|sweetcorn|edamame/, 150],
  [/berries|cherries|grapes/, 150],
  [/squash|pumpkin|sweet potato|potato/, 140],
  [/onion|shallot/, 150],
  [/carrot|celery|bell pepper|zucchini|courgette|cucumber/, 130],
  [/tomato(?:es)?(?! (?:paste|sauce|puree|purée|juice))/, 180],
  [/mushrooms|broccoli|cauliflower|cabbage/, 90],
];

/** True for things that are poured: they are measured by volume in both systems. */
export const isLiquid = (name) => /\b(?:milk|water|broth|stock|juice|oil|vinegar|syrup|honey|sauce|cream|wine|puree|purée|paste)\b/i.test(name ?? '') && !/butter\b/i.test(name);

/** Grams per cup for an ingredient name, or null when it is better measured by volume. */
export function gramsPerCup(name) {
  const n = (name ?? '').toLowerCase();
  if (!n || isLiquid(n)) return null;
  for (const [pattern, grams] of DENSITIES) if (pattern.test(n)) return grams;
  return null;
}

const scaleMeasure = (m, factor, unit) => ({ qty: m.qty * factor, qtyMax: m.qtyMax != null ? m.qtyMax * factor : null, unit });

/**
 * A measure in the given system ('metric' or 'imperial'). Measures that already belong there,
 * spoons and counts come back unchanged. `name` is the ingredient, used to turn cups into grams.
 */
export function convertMeasure(measure, system, name = '') {
  const info = UNITS[measure.unit];
  if (!info || !isConvertible(measure.unit)) return measure;
  if (info.system === system) {
    // 1000 g reads better as 1 kg (after scaling a recipe up).
    if (measure.unit === 'g' && measure.qty >= 1000) return scaleMeasure(measure, 1 / 1000, 'kg');
    if (measure.unit === 'ml' && measure.qty >= 1000) return scaleMeasure(measure, 1 / 1000, 'l');
    return measure;
  }
  const base = measure.qty * info.base;
  if (system === 'metric') {
    if (info.dim === 'len') return scaleMeasure(measure, info.base, 'cm');
    if (info.dim === 'mass') return base >= 1000 ? scaleMeasure(measure, info.base / 1000, 'kg') : scaleMeasure(measure, info.base, 'g');
    const density = measure.unit === 'cup' && measure.qty >= 0.25 ? gramsPerCup(name) : null;
    if (density) return scaleMeasure(measure, density, 'g');
    return base >= 1000 ? scaleMeasure(measure, info.base / 1000, 'l') : scaleMeasure(measure, info.base, 'ml');
  }
  if (info.dim === 'len') return scaleMeasure(measure, info.base / 2.54, 'inch');
  if (info.dim === 'mass') {
    const pounds = base / 453.6;
    const nearQuarter = Math.abs(pounds * 4 - Math.round(pounds * 4)) / (pounds * 4) < 0.05;
    return pounds >= 0.95 && nearQuarter ? scaleMeasure(measure, info.base / 453.6, 'lb') : scaleMeasure(measure, info.base / 28.35, 'oz');
  }
  if (base < 14) return scaleMeasure(measure, info.base / 4.93, 'tsp');
  if (base < 55) return scaleMeasure(measure, info.base / 14.79, 'tbsp');
  return scaleMeasure(measure, info.base / 236.6, 'cup');
}

// ---------- formatting ----------

/** Fractions a home cook measures with. ½ ¼ ¾ are single typewriter keys; the rest are typed out. */
const FRACTIONS = [[1 / 8, '1/8'], [1 / 4, '¼'], [1 / 3, '1/3'], [3 / 8, '3/8'], [1 / 2, '½'], [5 / 8, '5/8'], [2 / 3, '2/3'], [3 / 4, '¾'], [7 / 8, '7/8']];

/** A number snapped to a cook's fraction: { value, text }, text like "1½", "2/3", "2 1/3", "12". */
function snapFraction(value) {
  if (value >= 20) return { value: Math.round(value), text: String(Math.round(value)) };
  if (value < 1 / 16) return { value, text: String(+value.toPrecision(1)) };
  let whole = Math.floor(value);
  const rest = value - whole;
  let best = null;
  let bestDistance = rest; // distance to "no fraction"
  for (const fraction of FRACTIONS) {
    if (Math.abs(rest - fraction[0]) < bestDistance) { bestDistance = Math.abs(rest - fraction[0]); best = fraction; }
  }
  if (1 - rest < bestDistance) { whole += 1; best = null; }
  if (!best) return { value: whole, text: String(whole) };
  const text = !whole ? best[1] : best[1].length === 1 ? `${whole}${best[1]}` : `${whole} ${best[1]}`;
  return { value: whole + best[0], text };
}

/** "1½", "2/3", "2 1/3", "12": a number the way it is written on a recipe card. */
export const formatFraction = (value) => snapFraction(value).text;

/** Grams and millilitres land on the roundest number within 1% (397 g is 400 g, 425 g stays), else the nearest 5. */
function roundMetric(value, unit) {
  if (unit === 'kg' || unit === 'l') return Math.round(value * 20) / 20;
  if (unit === 'cm' || unit === 'mm' || value < 10) return Math.round(value * 2) / 2 || +value.toPrecision(1);
  for (const step of [100, 50, 25, 10]) {
    const rounded = Math.round(value / step) * step;
    if (rounded && Math.abs(rounded - value) / value <= 0.01) return rounded;
  }
  return Math.round(value / 5) * 5;
}

/** Grams, millilitres, centimetres: rounded to what a scale or jug can show. */
export const formatMetric = (value, unit) => String(roundMetric(value, unit));

/** A number for a unit, rounded the way that unit is measured: { value, text }. */
function snapNumber(value, unit) {
  if (UNITS[unit]?.system === 'metric') {
    const rounded = roundMetric(value, unit);
    return { value: rounded, text: String(rounded) };
  }
  // Ounces on a kitchen scale: whole from 8 oz, halves from 2 oz, quarters below.
  if (unit === 'oz') {
    const step = value >= 8 ? 1 : value >= 2 ? 2 : 4;
    return snapFraction(Math.max(Math.round(value * step) / step, 1 / step));
  }
  return snapFraction(value);
}

/** "400 g", "1½ cups", "2–3 tbsp", "2" (no unit). `bare` leaves the unit out. */
export function formatMeasure(measure, { bare = false } = {}) {
  const { qty, qtyMax, unit } = measure;
  const low = snapNumber(qty, unit);
  const high = qtyMax != null ? snapNumber(qtyMax, unit) : null;
  const number = high && high.text !== low.text ? `${low.text}–${high.text}` : low.text;
  const info = UNITS[unit];
  if (!info || bare) return number;
  const many = (high ?? low).value > 1;
  return `${number} ${many && info.plural ? info.plural : info.label}`;
}

// ---------- temperature ----------

const OVEN_F_TO_C = { 250: 120, 275: 135, 300: 150, 325: 165, 350: 180, 375: 190, 400: 200, 425: 220, 450: 230, 475: 245, 500: 260 };
const OVEN_C_TO_F = { 120: 250, 140: 275, 150: 300, 160: 325, 165: 325, 170: 340, 175: 350, 180: 350, 190: 375, 200: 400, 210: 410, 220: 425, 230: 450, 240: 475, 250: 480 };

/** A temperature in the given system: { deg, unit } with unit 'C' or 'F'. Oven settings use the usual pairs (350°F is 180°C). */
export function convertTemperature(deg, unit, system) {
  const wanted = system === 'metric' ? 'C' : 'F';
  if (unit === wanted) return { deg, unit };
  if (wanted === 'C') return { deg: OVEN_F_TO_C[deg] ?? Math.round(((deg - 32) * 5) / 9 / 5) * 5, unit: 'C' };
  return { deg: OVEN_C_TO_F[deg] ?? Math.round((deg * 9 / 5 + 32) / 5) * 5, unit: 'F' };
}

/** "25 min", "1 h 10 min". */
export function formatMinutes(minutes) {
  if (!minutes) return '';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}
