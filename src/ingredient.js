// One ingredient line ("1 (14-ounce) block extra-firm tofu, pressed") taken apart into
// amount, name and note, and put back together in metric or imperial. Pure functions, no DOM.
import { convertMeasure, formatMeasure, isConvertible, isCountUnit, isLiquid, quantityAtStart, unitAtStart, unitInfo } from './units.js';

const SIZE_WORDS = /^(heaping|heaped|scant|generous|level|rounded|packed|large|small|medium|big)\s+/i;
/** Trailing remarks that are not part of the ingredient's name. */
const TRAILING_NOTE = /\s+(for (?:serving|garnish|garnishing|topping|frying|greasing|drizzling|dusting|sprinkling|the pan)|to (?:taste|serve|garnish|decorate|finish)|as needed|if needed|if desired|plus (?:a |some )?(?:little |bit )?(?:more|extra).*|divided|optional)$/i;

const tidy = (text) => text.replace(/\s+/g, ' ').replace(/\s+([,.;])/g, '$1').trim();

/** A measure a string starts with ("14-ounce", "240 ml"): { qty, qtyMax, unit, length } or null. */
function measureAtStart(text) {
  const quantity = quantityAtStart(text);
  if (!quantity) return null;
  const gap = /^\s*-?\s*/.exec(text.slice(quantity.length))[0].length;
  const unit = unitAtStart(text.slice(quantity.length + gap));
  if (!unit) return null;
  return { qty: quantity.qty, qtyMax: quantity.qtyMax, unit: unit.unit, length: quantity.length + gap + unit.length };
}

/**
 * Parse one ingredient line.
 * Returns {
 *   raw,       the line as written
 *   measures,  [{ qty, qtyMax, unit }]; more than one for "1 cup plus 2 tablespoons"; empty for "salt, to taste"
 *   size,      { qty, unit } of one package when the amount counts packages ("1 (14-ounce) block")
 *   alt,       the author's own conversion ("1 cup (240 ml)") or null
 *   mod,       "large", "heaping", ...
 *   of,        "juice" or "zest" for "juice of 1 lime"
 *   name, note
 * }
 */
export function parseIngredient(line) {
  const raw = tidy(String(line ?? '').replace(/^[\s▢☐□•·*–—-]+/, ''));
  let rest = raw;
  const out = { raw, measures: [], size: null, alt: null, mod: '', of: '', name: '', note: '' };
  const notes = [];

  const juice = /^(juice|zest)(?: and (?:juice|zest))? (?:of|from) /i.exec(rest);
  if (juice) {
    out.of = juice[1].toLowerCase();
    rest = rest.slice(juice[0].length);
  }

  const vague = /^(?:a few|a couple(?: of)?|some|several)\b/i.test(rest);
  const quantity = vague ? null : quantityAtStart(rest, { words: true });
  if (quantity) {
    let after = rest.slice(quantity.length);
    let measure = { qty: quantity.qty, qtyMax: quantity.qtyMax, unit: null };

    // "1 (14-ounce) block", "2 15-oz cans": a package size, then the package.
    const open = /^\s*\(?\s*/.exec(after)[0];
    const packed = measureAtStart(after.slice(open.length));
    if (packed && isConvertible(packed.unit)) {
      const close = /^\s*\)?[\s-]*/.exec(after.slice(open.length + packed.length))[0];
      const container = unitAtStart(after.slice(open.length + packed.length + close.length));
      if (container && isCountUnit(container.unit)) {
        out.size = { qty: packed.qty, qtyMax: packed.qtyMax, unit: packed.unit };
        measure.unit = container.unit;
        after = after.slice(open.length + packed.length + close.length + container.length);
      }
    }

    if (!measure.unit) {
      after = after.replace(/^\s*-?\s*/, '');
      const size = SIZE_WORDS.exec(after);
      if (size) {
        out.mod = size[1].toLowerCase();
        after = after.slice(size[0].length);
      }
      const unit = unitAtStart(after);
      if (unit) {
        measure.unit = unit.unit;
        after = after.slice(unit.length);
      }
      // "400 g tin chopped tomatoes": the measure is the size of one package.
      const container = isConvertible(measure.unit) && /^\s+(can|tin|jar|block|package|pack|packet|bag|box|bottle|carton|container)\s+(?:of\s+)?/i.exec(after);
      if (container) {
        out.size = { ...measure };
        measure = { qty: 1, qtyMax: null, unit: unitAtStart(container[1]).unit };
        after = after.slice(container[0].length);
      }
    }
    out.measures.push(measure);

    // "1 cup plus 2 tablespoons", "1 tbsp + 1 tsp"
    for (;;) {
      const plus = /^\s*(?:\+|plus|and)\s*/i.exec(after);
      const more = plus && measureAtStart(after.slice(plus[0].length));
      if (!more || !['vol', 'mass'].includes(unitInfo(more.unit)?.dim)) break;
      out.measures.push({ qty: more.qty, qtyMax: more.qtyMax, unit: more.unit });
      after = after.slice(plus[0].length + more.length);
    }
    rest = after.replace(/^\.?\s*(?:(?:piece|pieces|knob)\s+)?(?:each\s+)?(?:of\s+)?/i, '');
  }

  // Parentheses: a conversion or package size if they hold a measure, otherwise a note.
  const readBrackets = (_, inside) => {
    const text = inside.trim().replace(/^(?:about|approx\.?|approximately|roughly|around|~)\s*/i, '');
    const measure = measureAtStart(text);
    const main = out.measures[0];
    if (measure && isConvertible(measure.unit) && main && measure.length >= text.replace(/\s*(?:each|total)$/i, '').length) {
      const found = { qty: measure.qty, qtyMax: measure.qtyMax, unit: measure.unit };
      if (!main.unit || isCountUnit(main.unit)) {
        if (!out.size) { out.size = found; return ' '; }
      } else if (isConvertible(main.unit) && unitInfo(main.unit).system !== unitInfo(found.unit).system) {
        if (!out.alt) { out.alt = found; return ' '; }
      }
    }
    if (inside.trim() && !/^[$€£]\s?[\d.,]+$/.test(inside.trim())) notes.push(inside.trim()); // not prices
    return ' ';
  };
  // Innermost first, so "((divided))" and brackets inside brackets come out whole.
  for (let previous; previous !== rest;) {
    previous = rest;
    rest = rest.replace(/\(([^()]*)\)/g, readBrackets);
  }

  // The name ends at the first comma or dash; what follows is preparation.
  rest = tidy(rest.replace(/\*+/g, ''));
  const cut = /\s*(?:,|;|\s[–—-]\s)\s*/.exec(rest);
  if (cut) {
    notes.unshift(rest.slice(cut.index + cut[0].length));
    rest = rest.slice(0, cut.index);
  }
  for (let m; (m = TRAILING_NOTE.exec(rest));) {
    notes.unshift(m[1]);
    rest = rest.slice(0, m.index);
  }
  out.name = tidy(rest.replace(/[.:]+$/, ''));
  out.note = tidy(notes.filter(Boolean).join(', ').replace(/[.]+$/, ''));

  // "3 cloves" with nothing after it: the cloves are the ingredient, not the unit.
  const first = out.measures[0];
  if (!out.name && first?.unit && isCountUnit(first.unit)) {
    const info = unitInfo(first.unit);
    out.name = first.qty > 1 ? info.plural : info.label;
    first.unit = null;
  }
  if (!out.name) out.name = raw;
  // A can of something poured is sized in fluid ounces, even when the label just says "oz".
  if (out.size?.unit === 'oz' && isLiquid(out.name)) out.size.unit = 'floz';
  return out;
}

/** A measure scaled, then shown in the wanted system. */
function shown(measure, { system, scale, name }) {
  const scaled = { ...measure, qty: measure.qty * scale, qtyMax: measure.qtyMax != null ? measure.qtyMax * scale : null };
  return convertMeasure(scaled, system, name);
}

/**
 * The amount of an ingredient as text: "400 g", "2 tbsp", "1 block (400 g)", "2 large", "" when it has none.
 *   system:   'metric' | 'imperial'
 *   scale:    recipe multiplier (2 = double)
 *   fraction: part of the ingredient meant (0.5 = half of it)
 *   bare:     leave out the counting unit and package size ("3" for "3 cloves"), for text that already names them
 */
export function amountText(ingredient, { system = 'metric', scale = 1, fraction = 1, bare = false } = {}) {
  const { measures, size, alt, mod, name } = ingredient;
  if (!measures.length) return '';
  const factor = scale * fraction;
  const main = measures[0];
  // Half of "1 can (400 ml)" is 200 ml, not half a can.
  if (fraction !== 1 && size && isCountUnit(main.unit) && main.qtyMax == null) {
    return formatMeasure(shown({ ...size, qty: size.qty * main.qty }, { system, scale: factor, name }));
  }
  // Prefer the author's own conversion over ours.
  const useAlt = alt && measures.length === 1 && isConvertible(main.unit)
    && unitInfo(main.unit).system !== system && unitInfo(alt.unit).system === system;
  const list = useAlt ? [alt] : measures;
  const texts = list.map((measure, index) => {
    const converted = shown(measure, { system, scale: factor, name });
    const keepMod = index === 0 && mod && converted.unit === measure.unit && !useAlt;
    const number = formatMeasure(converted, { bare: true });
    const unit = bare && isCountUnit(converted.unit) ? '' : formatMeasure(converted).slice(number.length).trim();
    return [number, keepMod ? mod : '', unit].filter(Boolean).join(' ');
  });
  let text = texts.join(' + ');
  if (size && !bare) text += ` (${formatMeasure(shown(size, { system, scale: 1, name }))})`;
  return text;
}

/** An ingredient as one line for the list: { amount, name, note }. */
export function ingredientLine(ingredient, options) {
  const amount = amountText(ingredient, options);
  const of = ingredient.of ? `${ingredient.of} of ` : '';
  return { amount: amount ? `${of}${amount}` : '', name: !amount && of ? `${of}${ingredient.name}` : ingredient.name, note: ingredient.note };
}
