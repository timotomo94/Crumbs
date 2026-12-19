// Finds the recipe in a web page and leaves everything else behind.
//
// Nearly every recipe site embeds its recipe as schema.org data (JSON-LD) for search engines:
// just the title, times, ingredients and steps. That is read first. Pages without it are read
// as plain text, looking for an "Ingredients" and an "Instructions" heading (see recipeFromText),
// which is also what handles text the user pastes in.
//
// The result is a "raw recipe", the form that is saved and shared:
//   { v: 1, url, title, author, servings, prep, cook, total, ingredients: [text], steps: [{ text, section }] }
// Pure functions, no DOM.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', times: '×', eacute: 'é', egrave: 'è', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä' };

export function decodeEntities(text) {
  return String(text ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z][a-z0-9]+);/gi, (whole, name) => ENTITIES[name.toLowerCase()] ?? whole);
}

/** One line of clean text from a string that may hold tags and entities. */
export function cleanText(value) {
  return decodeEntities(decodeEntities(String(value ?? '').replace(/<[^>]*>/g, ' '))).replace(/\s+/g, ' ').trim();
}

/** A page as text, one block per line. Also takes Markdown (as page readers return it). */
export function htmlToText(html) {
  return decodeEntities(String(html ?? '')
    .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/ul|\/ol|\/header|\/footer|\/label|\/button)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<(h[1-6])\b[^>]*>/gi, '\n# ')
    .replace(/<(?:p|div)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' '))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[ \t\u00a0]+/g, ' ');
}

/** Minutes in an ISO 8601 duration ("PT1H30M"), or null. */
export function parseDuration(value) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:\d+(?:\.\d+)?S)?)?$/i.exec(String(value ?? '').trim());
  if (!m) return null;
  const minutes = (Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0);
  return minutes > 0 ? Math.round(minutes) : null;
}

const isType = (node, type) => [node?.['@type']].flat().some((t) => typeof t === 'string' && t.toLowerCase() === type.toLowerCase());
const list = (value) => (value == null ? [] : Array.isArray(value) ? value : [value]);

/** Every schema.org Recipe object in a page's JSON-LD. */
export function recipeNodes(html) {
  const found = [];
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) { node.forEach((item) => walk(item, depth + 1)); return; }
    if (isType(node, 'Recipe')) found.push(node);
    for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'hasPart', 'itemListElement', 'item']) walk(node[key], depth + 1);
  };
  const scripts = String(html ?? '').matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi);
  for (const [, body] of scripts) {
    const json = body.replace(/^\s*(?:<!\[CDATA\[|\/\/<!\[CDATA\[)/, '').replace(/(?:\]\]>|\/\/\]\]>)\s*$/, '').trim();
    for (const attempt of [json, json.replace(/[\u0000-\u001f]+/g, ' ')]) {
      try {
        walk(JSON.parse(attempt), 0);
        break;
      } catch { /* malformed block: try the cleaned-up form, then move on */ }
    }
  }
  return found;
}

/** Steps from schema.org recipeInstructions in any of its shapes: text, steps, or sections of steps. */
function instructionSteps(value, section = '') {
  const steps = [];
  for (const item of list(value)) {
    if (typeof item === 'string') {
      const pieces = item.split(/<\/(?:li|p)>|<br\s*\/?>|\r?\n+/i).map(cleanText).filter(Boolean);
      steps.push(...pieces.map((text) => ({ text, section })));
    } else if (item && typeof item === 'object') {
      if (isType(item, 'HowToSection') || (item.itemListElement && !item.text)) {
        steps.push(...instructionSteps(item.itemListElement, cleanText(item.name) || section));
      } else {
        const text = cleanText(item.text ?? item.name ?? item.description);
        if (text) steps.push({ text, section });
      }
    }
  }
  return steps.map((step) => ({ ...step, text: step.text.replace(/^(?:step\s*)?\d+\s*[.:)]\s+/i, '') })).filter((step) => step.text);
}

const firstNumber = (value) => {
  for (const item of list(value)) {
    const m = /\d+(?:\.\d+)?/.exec(String(item));
    if (m && Number(m[0]) > 0) return Number(m[0]);
  }
  return null;
};

const personName = (value) => cleanText(list(value).map((v) => (typeof v === 'string' ? v : v?.name)).filter(Boolean)[0] ?? '');

/** A raw recipe from one schema.org Recipe object. */
function fromNode(node, url) {
  return {
    v: 1,
    url,
    title: cleanText(node.name ?? node.headline),
    author: personName(node.author),
    servings: firstNumber(node.recipeYield ?? node.yield),
    prep: parseDuration(node.prepTime),
    cook: parseDuration(node.cookTime),
    total: parseDuration(node.totalTime),
    ingredients: list(node.recipeIngredient ?? node.ingredients).map(cleanText).filter(Boolean),
    steps: instructionSteps(node.recipeInstructions),
  };
}

export const isUsable = (raw) => Boolean(raw && raw.ingredients.length && raw.steps.length);

/** The recipe embedded in a page as structured data, or null. */
export function recipeFromHtml(html, url = '') {
  const candidates = recipeNodes(html).map((node) => fromNode(node, url)).filter(isUsable);
  if (!candidates.length) return null;
  const best = candidates.sort((a, b) => b.ingredients.length + b.steps.length - (a.ingredients.length + a.steps.length))[0];
  if (!best.title) best.title = cleanText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]).split(/\s[|–—-]\s/)[0];
  return best;
}

// ---------- plain text ----------

const INGREDIENTS_HEADING = /^(?:ingredients?(?: list)?|what you(?:'|’)?ll need|you(?:'|’)?ll need|you will need)\s*:?$/i;
const STEPS_HEADING = /^(?:instructions?|directions?|method|preparation|steps|procedure|how to make(?: it| this)?(?: recipe)?)\s*:?$/i;
const END_HEADING = /^(?:(?:recipe )?notes?|nutrition(?:al)?(?: facts| information| info)?|(?:expert |recipe )?tips?(?: (?:and|&) tricks)?|video|equipment|did you (?:make|try)|leave a (?:comment|reply|review)|tried this|keywords?|storage|faqs?|more .{0,40}recipes|you may also|related|reader interactions|\d*\s*comments?|share this|categories|tags|substitutions?|variations?)\b.{0,40}$/i;
/** Buttons and labels a recipe card carries between its lines. */
const CLUTTER = /^(?:us customary(?:\s*[–/|-]\s*metric)?|us|uk|metric|imperial|nutrition|video|[123½]x|1x 2x 3x|cook mode|prevent your screen from going (?:dark|to sleep)|scale|units?|print|pin|rate|save|share|jump to (?:recipe|video)|▢|\d+)$/i;
const tidyLine = (line) => line.replace(/^[\s>#]+/, '').replace(/^(?:[*+•·▢☐□-]\s+)+/, '').replace(/(\*\*|__)(.*?)\1/g, '$2').replace(/\s+/g, ' ').trim();

const LIST_ITEM = /^\s*(?:[*+•·▢☐□-]|\d+[.)])\s+/;
const STARTS_WITH_AMOUNT = /^(?:\d|[½¼¾⅓⅔⅛]|an?\s|one\s|two\s|three\s|half\s|pinch|salt\b|juice of)/i;

/** Where the ingredients and the steps are, going by "Ingredients" and "Instructions" headings. */
function byHeadings(lines) {
  // The recipe card usually comes last, after the story, so take the last pair of headings.
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!INGREDIENTS_HEADING.test(lines[i].text)) continue;
    const next = lines.findIndex((line, k) => k > i + 1 && STEPS_HEADING.test(line.text));
    if (next > 0 && next - i < 120) return { ingredients: [i + 1, next], steps: next + 1 };
  }
  return null;
}

/**
 * The same, going by shape, for text whose headings were lost: a run of list items that mostly
 * start with an amount is the ingredients, and the next run of long list items is the steps.
 */
function byShape(lines) {
  const runs = [];
  let run = null;
  lines.forEach((line, i) => {
    if (line.item) {
      if (!run) { run = { from: i, to: i + 1, items: [] }; runs.push(run); }
      run.items.push(line.text);
      run.to = i + 1;
    } else if (run && !(line.text.length < 60 && (line.heading || /:$/.test(line.text)))) {
      run = null; // a paragraph ends the run; a short sub-heading ("For the sauce") does not
    }
  });
  const share = (r) => r.items.filter((text) => STARTS_WITH_AMOUNT.test(text) && text.length < 140).length / r.items.length;
  const average = (r) => r.items.reduce((sum, text) => sum + text.length, 0) / r.items.length;
  for (let n = 0; n < runs.length - 1; n++) {
    if (runs[n].items.length >= 3 && share(runs[n]) >= 0.6 && average(runs[n + 1]) > 45) {
      return { ingredients: [runs[n].from, runs[n].to], steps: runs[n + 1].from, stepsEnd: runs[n + 1].to };
    }
  }
  return null;
}

/**
 * A recipe from plain text (a copied page, or a reader's Markdown): the lines under an
 * "Ingredients" heading and the lines under the "Instructions" heading that follows it.
 * Returns null when no recipe can be made out.
 */
export function recipeFromText(text, url = '', titleHint = '') {
  const lines = String(text ?? '').split(/\r?\n/)
    .map((line) => ({ text: tidyLine(line), item: LIST_ITEM.test(line), heading: /^\s*#+\s/.test(line) }))
    .filter((line) => line.text && !/^[*_\s-]+$/.test(line.text));
  const where = byHeadings(lines) ?? byShape(lines);
  if (!where) return null;
  const [from, to] = where.ingredients;

  const ingredients = [];
  for (const { text: line, heading } of lines.slice(from, to)) {
    if (END_HEADING.test(line)) { if (ingredients.length > 1) break; continue; }
    const sentence = line.length > 40 && /[.!]$/.test(line) && !/\d/.test(line);
    if (!CLUTTER.test(line) && !heading && !/:$/.test(line) && line.length <= 160 && !sentence) ingredients.push(line);
  }
  const steps = [];
  let section = '';
  for (const { text: line } of lines.slice(where.steps, where.stepsEnd)) {
    if (END_HEADING.test(line) || steps.length >= 60) break;
    if (CLUTTER.test(line)) continue;
    const textOnly = line.replace(/^(?:step\s*)?\d+\s*[.:)]\s*/i, '');
    if (/:$/.test(textOnly) && textOnly.length < 60) { section = textOnly.replace(/:$/, ''); continue; }
    if (textOnly.length >= 12) steps.push({ text: textOnly, section });
  }

  const head = lines.slice(0, from).map((line) => line.text);
  const labelled = (pattern) => {
    for (const line of head.slice(-40).reverse()) { const m = pattern.exec(line); if (m) return m; }
    return null;
  };
  const minutes = (m) => (m ? Math.round(Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1)) : null);
  const title = (titleHint || null)
    ?? head.map((line) => /^Title:\s*(.+)$/.exec(line)?.[1]).find(Boolean)
    ?? head.find((line) => line.length >= 4 && line.length <= 90 && !/^https?:|^(?:url source|markdown content|published time|skip to|menu|home|search|jump to)/i.test(line) && !CLUTTER.test(line))
    ?? '';
  const raw = {
    v: 1,
    url,
    title: title.split(/\s[|–—]\s/)[0].trim(),
    author: '',
    servings: Number(labelled(/\b(?:serves|servings?|yields?|makes)\s*:?\s*(\d+)/i)?.[1] ?? labelled(/\b(\d+)\s*servings\b/i)?.[1]) || null,
    prep: minutes(labelled(/\bprep(?:aration)?(?: time)?\s*:?\s*(\d+(?:\.\d+)?)\s*(h|m)/i)),
    cook: minutes(labelled(/\bcook(?:ing)?(?: time)?\s*:?\s*(\d+(?:\.\d+)?)\s*(h|m)/i)),
    total: minutes(labelled(/\btotal(?: time)?\s*:?\s*(\d+(?:\.\d+)?)\s*(h|m)/i)),
    ingredients,
    steps,
  };
  return isUsable(raw) ? raw : null;
}

/** True when a page is a bot check ("Just a moment...") instead of the site's content. */
export const isBotCheck = (body) => /challenges\.cloudflare\.com|<title>\s*(?:Just a moment|Attention Required|Access denied|Are you a robot)/i.test(String(body ?? '').slice(0, 6000));

/** The recipe in whatever a page fetch returned: structured data first, then the text. */
export function recipeFromPage(body, url = '') {
  const pageTitle = cleanText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1]);
  return recipeFromHtml(body, url) ?? recipeFromText(htmlToText(body), url, pageTitle);
}
