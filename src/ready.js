// What to get out and get going before cooking: the tools the steps name, the oven temperature,
// ingredients that must be ready beforehand, and long waits.
//
// Like the matching engine, this reads the recipe's own words and adds nothing it cannot find
// there. Pure functions, no DOM.

const ADJECTIVE = 'extra[- ]large|large|big|medium(?:-sized)?|small|deep|wide|shallow|non-?stick|cast[- ]iron|oven-?(?:safe|proof)|rimmed|heavy(?:-bottomed)?|lidded|high-(?:speed|powered)|fine(?:-mesh)?';
const COUNT = { two: 2, three: 3, four: 4, 2: 2, 3: 3, 4: 4 };

/**
 * [name shown, words that mean it, family]. Earlier rows win where two could match the same words.
 * A family groups vessels a later "the pan" or "the pot" can stand for.
 */
const TOOLS = [
  ['pressure cooker', 'instant pot|pressure cooker|multi-?cooker'],
  ['slow cooker', 'slow cooker|crock-?pot'],
  ['rice cooker', 'rice cooker'],
  ['air fryer', 'air[- ]fryer'],
  ['Dutch oven', 'dutch oven|casserole pot', 'pot'],
  ['grill pan', 'grill pan|griddle pan|griddle', 'pan'],
  ['frying pan', 'skillet|frying pan|fry pan|frypan', 'pan'],
  ['sauté pan', 'saut[ée] pan', 'pan'],
  ['saucepan', 'sauce ?pan', 'pot'],
  ['wok', 'wok', 'pan'],
  ['roasting tin', 'roasting (?:pan|tin|tray|dish)', 'pan'],
  ['loaf tin', 'loaf (?:pan|tin)', 'pan'],
  ['muffin tin', '(?:muffin|cupcake) (?:pan|tin|tray)', 'pan'],
  ['cake tin', '(?:cake|springform) (?:pan|tin)|springform', 'pan'],
  ['pie dish', '(?:pie|tart|quiche) (?:dish|plate|pan|tin)', 'pan'],
  ['baking sheet', 'sheet pan|baking sheet|cookie sheet|sheet tray|(?:baking |oven )?tray', 'pan'],
  ['baking dish', '(?:baking|casserole|oven|gratin) dish|baking pan|casserole', 'pan'],
  ['pot', '(?:stock|soup) ?pot|pot', 'pot'],
  ['pan', 'pan', 'pan'],
  ['bowl', '(?:mixing )?bowl'],
  ['immersion blender', '(?:immersion|stick|hand) blender'],
  ['food processor', 'food processor'],
  ['blender', 'blender'],
  ['stand mixer', 'stand mixer'],
  ['hand mixer', '(?:hand|electric) (?:mixer|whisk|beaters?)'],
  ['whisk', 'whisk(?:ed|ing)?'],
  ['grater', '(?:box |cheese )?grater|microplane|zester'],
  ['colander', 'colander'],
  ['sieve', '(?:fine[- ]mesh )?(?:sieve|strainer)'],
  ['steamer', 'steamer(?: basket)?|steaming basket'],
  ['wire rack', '(?:wire|cooling) rack'],
  ['rolling pin', 'rolling pin'],
  ['potato masher', '(?:potato )?masher'],
  ['mortar and pestle', 'mortar and pestle|pestle and mortar|mortar'],
  ['tongs', 'tongs'],
  ['slotted spoon', 'slotted spoon'],
  ['pastry brush', 'pastry brush'],
  ['piping bag', 'piping bag'],
  ['thermometer', 'thermometer'],
  ['tofu press', 'tofu press'],
  ['salad spinner', 'salad spinner'],
  ['skewers', 'skewers?'],
  ['toothpicks', 'toothpicks?|cocktail sticks?'],
  ['ramekins', 'ramekins?'],
  ['lid', 'lid'],
  ['baking paper', 'parchment(?: paper)?|baking paper|greaseproof paper'],
  ['foil', '(?:alumini?um |tin )?foil'],
  ['cling film', 'plastic wrap|cling ?film|cling wrap'],
  ['paper towels', 'paper towels?|kitchen paper|kitchen roll'],
  ['tea towel', '(?:clean )?(?:tea|kitchen|dish) ?towel'],
  ['microwave', 'microwave'],
].map(([name, pattern, family], order) => ({
  name,
  family,
  order,
  re: new RegExp(`(?<![\\w-])(?:(two|three|four|[2-4])\\s+)?((?:(?:${ADJECTIVE}),?\\s+(?:and\\s+)?){0,3})(?:${pattern})(s|es)?(?![\\w-])`, 'gi'),
}));

/** Tools nobody names but the words imply: [name, in a step, in an ingredient line, not needed when one of these is named]. */
const IMPLIED = [
  ['grater', /\b(?:grate|zest)\b/i, /\b(?:grated|zest(?:ed)?)\b/i, ['grater', 'food processor']],
  // An instruction ("…, then blend until smooth"), not "let the flavours blend" or "the spice blend".
  ['blender', /(?:^|[.!?;,(]\s*(?:then\s+|and\s+(?:then\s+)?)?|\band\s+(?:then\s+)?)(?:blend|blitz)\b/i, null, ['blender', 'immersion blender', 'food processor']],
  ['colander', /\bdrain\b(?! (?:on|off|any|excess|the tofu)\b)/i, /\b(?:drained|rinsed)\b/i, ['colander', 'sieve']],
  ['sieve', /\bsift\b/i, /\bsifted\b/i, ['sieve']],
  ['rolling pin', /\broll(?:ed|ing)?(?: (?:it|the \w+))? out\b/i, null, ['rolling pin']],
];

const SERVING = /\b(?:serv|divid|among|between|ladl|individual)\w*\W+(?:\w+\W+){0,3}$/i;

/** Sentences about keeping leftovers, and bracketed alternatives, name things the cooking does not need. */
const ASIDE = /\b(?:stor(?:e|ed|ing)|leftovers?|reheat\w*|up to \w+ (?:days?|weeks?|months?))\b/i;
const cookingText = (text) => text.replace(/\((?:alternatively|or)\b[^)]*\)/gi, ' ').split(/(?<=[.!?])\s+/).filter((sentence) => !ASIDE.test(sentence)).join(' ');

const adjectives = (text) => (text.toLowerCase().match(/[a-z]+(?:[- ](?:large|iron|sized|bottomed|speed|powered|mesh|safe|proof|stick))?/g) ?? [])
  .filter((word) => word !== 'and')
  .map((word) => word.replace(/^big$/, 'large').replace(/^medium-sized$/, 'medium').replace(/^non-?stick$/, 'nonstick').replace(/^cast[- ]iron$/, 'cast-iron').replace(/^oven-?(?:safe|proof)$/, 'ovenproof').replace(/^fine(?:-mesh)?$/, 'fine').replace(/^high-(?:speed|powered)$/, 'high-speed'));

const isSubset = (small, large) => small.every((word) => large.includes(word));
const plural = (name) => (/s$/.test(name) ? name : /(?:sh|ch|x)$/.test(name) ? `${name}es` : `${name}s`);

/** The tools the steps (and, for implied ones, the ingredient lines) call for, in the order they come up. */
export function toolsFor(ingredientLines, steps) {
  const stepTexts = steps.map(cookingText);
  const found = []; // { tool, adj, count, at }
  stepTexts.forEach((text, step) => {
    const taken = [];
    for (const tool of TOOLS) {
      tool.re.lastIndex = 0;
      for (let m; (m = tool.re.exec(text));) {
        const s = m.index;
        const e = s + m[0].length;
        if (taken.some((span) => s < span.e && e > span.s)) continue;
        // "A pot of yogurt" is something bought, and the bowls a dish is served in are not cooking tools.
        if (tool.name === 'pot' && !m[2] && /^\s+of\s+(?!salted|water|boiling)/i.test(text.slice(e))) continue;
        if (tool.name === 'bowl' && !m[1] && !m[2] && SERVING.test(text.slice(0, s))) continue;
        taken.push({ s, e });
        found.push({ tool, adj: adjectives(m[2] ?? ''), count: COUNT[(m[1] ?? '').toLowerCase()] ?? 1, at: step * 10000 + s });
      }
    }
  });
  found.sort((a, b) => a.at - b.at);

  // One entry per distinct thing: "a large skillet … the skillet" is one pan, "large bowl … small bowl" is two.
  const kept = [];
  for (const mention of found) {
    const same = kept.find((k) => k.tool === mention.tool && (isSubset(mention.adj, k.adj) || isSubset(k.adj, mention.adj)));
    if (same) {
      if (mention.adj.length > same.adj.length) same.adj = mention.adj;
      same.count = Math.max(same.count, mention.count);
    } else {
      kept.push({ ...mention });
    }
  }
  // "the pan" after "a large skillet" is that skillet, not one more pan.
  const specific = (k) => k.tool.name !== k.tool.family;
  const list = kept.filter((k) => !(k.tool.family && !specific(k)
    && kept.some((other) => other !== k && other.tool.family === k.tool.family && specific(other) && isSubset(k.adj, other.adj))));

  const names = list.map((k) => {
    const name = [...k.adj, k.tool.name].join(' ');
    return k.count > 1 ? `${k.count} ${[...k.adj, plural(k.tool.name)].join(' ')}` : name;
  });
  const has = (name) => list.some((k) => k.tool.name === name);
  for (const [name, inStep, inIngredient, unlessNamed] of IMPLIED) {
    if (unlessNamed.some(has) || names.includes(name)) continue;
    if (stepTexts.some((text) => inStep.test(text)) || (inIngredient && ingredientLines.some((line) => inIngredient.test(line)))) names.push(name);
  }
  return names;
}

const OVEN = /(?<!dutch )\boven\b|\bbak(?:e|ing)\b(?! (?:powder|soda|sheet|tray|dish|paper|pan|tin))|\broast(?:ing)?\b(?! (?:pan|tin|tray|dish))/i;
const OTHER_HEAT = /\b(?:pre-?heat|heat up|fire up|light)\s+(?:the |your |an? )?(grill|broiler|barbecue|bbq|air[- ]fryer|waffle iron|waffle maker|griddle|panini press|sandwich press)\b/i;
const BOILING_WATER = /\bbring\b[^.;]*\bwater\b[^.;]*\bboil|\b(?:pot|pan|saucepan) of (?:[\w-]+ )?(?:boiling |salted )*water\b|\bboiling (?:salted )?water\b|\bboil (?:the |a |some )?(?:kettle|water)\b/i;

/** Ingredient lines that describe something to do well before cooking starts. */
const AHEAD = /\bsoaked\b|\broom[- ]temp(?:erature)?\b|\bsoftened\b|\bthawed\b|\bdefrosted\b|(?<![\w-])cooked\b(?! through)|\bday[- ]old\b|\bleftover\b|\btofu\b.*\bpressed\b|\bpressed\b.*\btofu\b|\bchilled overnight\b/i;

const WAITS = [
  ['marinating', /\bmarinat/i],
  ['soaking', /\bsoak/i],
  ['rising', /\b(?:rise|rising|proof|prove)\b/i],
  ['freezing', /\b(?:freeze|freezer)\b/i],
  ['chilling', /\b(?:chill|refrigerat\w*|fridge)\b/i],
  ['pressing', /\bpress(?:ed|ing)?\b/i],
  ['setting', /\b(?:to|until|has) set\b|\bset (?:in|up|completely|fully)\b/i],
  ['cooling', /\bcool(?:ing)?\b/i],
  ['resting', /\brest(?:ing)?\b(?! of\b)|\bset aside\b|\b(?:stand|sit)\b|\bsteep\b|\binfuse\b/i],
];
const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, twelve: 12 };
const DURATION = /(?<![\w.\/])(half an?|\d+\s+\d\/\d|\d\/\d|\d+(?:\.\d+)?½?|½|an?|one|two|three|four|five|six|eight|twelve)(?:\s*(?:-|–|to|or)\s*(?:\d+(?:\.\d+)?|\w+))?[\s-]*(hours?|hrs?|h|minutes?|mins?)\b/gi;

/** "1 1/2", "1½", "half an", "two" as a number. */
function amountOf(text) {
  const t = text.toLowerCase();
  if (t.startsWith('half')) return 0.5;
  if (t in NUMBER_WORDS) return NUMBER_WORDS[t];
  const mixed = t.match(/^(?:(\d+)\s+)?(\d)\/(\d)$/);
  if (mixed) return Number(mixed[1] ?? 0) + Number(mixed[2]) / Number(mixed[3]);
  return t.endsWith('½') ? Number(t.slice(0, -1) || 0) + 0.5 : Number(t);
}
const LONG_WAIT = 30; // minutes; shorter waits are part of cooking

/** The longest wait a sentence asks for, in minutes (the shorter end of "2 to 3 hours"). */
function waitIn(sentence) {
  let longest = 0;
  for (const m of sentence.matchAll(DURATION)) {
    const amount = amountOf(m[1]);
    longest = Math.max(longest, /^h/i.test(m[2]) ? amount * 60 : amount);
  }
  return longest;
}

/**
 * Everything worth knowing before the first step.
 *   tools   ["large frying pan", "2 baking sheets", "grater"]
 *   oven    { deg, unit, step } when a step gives the oven temperature, { deg: null, step } when the oven is
 *           used without one, otherwise null. `step` counts from 0.
 *   heat    ["grill"]: other things a step says to preheat
 *   water   the step (from 0) that needs boiling water, or null
 *   ahead   indexes of ingredients that must be ready beforehand ("soaked overnight", "softened")
 *   waits   [{ step, what, minutes, overnight }]: waits of half an hour or more
 * `steps` are linked steps ({ text, parts }); `ingredientLines` are the lines as written.
 */
export function getReady(ingredientLines, steps) {
  const texts = steps.map((step) => step.text);
  const tools = toolsFor(ingredientLines, texts);

  let oven = null;
  const heat = [];
  let water = null;
  const waits = [];
  steps.forEach((step, n) => {
    if (OVEN.test(step.text)) {
      const temp = (step.parts ?? []).find((part) => part.t === 'temp');
      if (temp && oven?.deg == null) oven = { deg: temp.deg, unit: temp.unit, step: oven?.step ?? n };
      else if (!oven) oven = { deg: null, unit: null, step: n };
    }
    const other = step.text.match(OTHER_HEAT);
    if (other) {
      const name = other[1].toLowerCase().replace('bbq', 'barbecue').replace('air-fryer', 'air fryer');
      if (!heat.includes(name)) heat.push(name);
    }
    if (water == null && BOILING_WATER.test(step.text)) water = n;

    for (const sentence of step.text.split(/(?<=[.!?])\s+/)) {
      const kind = WAITS.find(([, re]) => re.test(sentence));
      if (!kind) continue;
      const overnight = /\bovernight\b/i.test(sentence);
      const minutes = waitIn(sentence);
      if (!overnight && minutes < LONG_WAIT) continue;
      if (/\b(?:simmer|bake|roast|boil|fry|cook)\b/i.test(sentence) && !overnight && kind[0] !== 'marinating' && kind[0] !== 'chilling') continue;
      waits.push({ step: n, what: kind[0], minutes: minutes >= LONG_WAIT ? minutes : null, overnight });
    }
  });

  const ahead = ingredientLines.map((line, i) => (AHEAD.test(line) ? i : -1)).filter((i) => i >= 0);
  return { tools, oven, heat, water, ahead, waits };
}

/** True when there is anything to show. */
export const hasReady = (ready) => Boolean(ready.tools.length || ready.oven || ready.heat.length || ready.water != null || ready.ahead.length || ready.waits.length);
