// App controller: the box (import + saved cards), the recipe card, and the cooking cards.
// Recipe text only ever reaches the page as text nodes, never as HTML.
import { ImportError, findUrl, importFromText, importFromUrl, pageSources } from './import.js';
import { amountText, ingredientLine } from './ingredient.js';
import { showIosInstallHint } from './install.js';
import { nativeBridge } from './native.js';
import { buildRecipe, recipeId, renameRaw, sourceName } from './recipe.js';
import { SAMPLE } from './sample.js';
import { decodeShare, shareLink } from './share.js';
import { renderParts, stepAmounts } from './steps.js';
import { openBook, openSettings } from './store.js';
import { convertTemperature, formatFraction, formatMinutes } from './units.js';

const $ = (selector) => document.querySelector(selector);
const config = window.CRUMBS_CONFIG ?? {};
const bridge = nativeBridge(window); // the Android app, when Crumbs runs inside it
const book = openBook(localStorage);
const settings = openSettings(localStorage);
const DRAFT_KEY = 'crumbs.draft';

/** How much each open recipe is scaled, by id. Forgotten when the app closes. */
const scales = new Map();
let current = null; // the recipe on screen, built
let wakeLock = null;

// ---------- small DOM helpers ----------

/** An element: h('p', { class: 'note' }, 'text', child). */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((child) => child != null && child !== false));
  return el;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

let toastTimer = 0;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

function show(view) {
  for (const id of ['home', 'card', 'cook']) $(`#view-${id}`).hidden = id !== view;
  if (view !== 'cook') releaseWakeLock();
}

// ---------- recipes on hand ----------

const readDraft = () => {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT_KEY));
  } catch {
    return null;
  }
};

/** Keep a recipe that is not in the box yet, so a reload or the back button still finds it. */
function holdDraft(raw) {
  const withId = { ...raw, id: raw.id ?? recipeId(raw) };
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(withId));
  } catch { /* private mode: the card still shows, it just won't survive a reload */ }
  return withId;
}

function findRaw(id) {
  const draft = readDraft();
  return book.get(id) ?? (draft?.id === id ? draft : null);
}

const view = () => ({ system: settings.get().system, scale: scales.get(current?.id) ?? 1 });

/** Keeps a number and its unit on one line ("400 g" never breaks between the two). */
const glue = (text) => text.replace(/([\d½¼¾]) (?=[a-z])/gi, '$1\u00a0');

/** Pieces of a step as DOM: quantities in the red of the ribbon. */
function stepNodes(step, recipe) {
  return renderParts(step.parts, recipe.ingredients, view()).map((piece) => (
    piece.kind === 'amount' || piece.kind === 'measure' ? h('span', { class: 'amount' }, glue(piece.text)) : piece.text
  ));
}

function ingredientItem(ingredient, options) {
  const line = ingredientLine(ingredient, options);
  return h('li', {},
    line.amount && h('span', { class: 'amount' }, `${glue(line.amount)} `),
    line.name,
    line.note && h('span', { class: 'soft' }, `, ${line.note}`));
}

/** What to get out and get going before step 1, as labelled lists. Empty when the recipe names nothing. */
function readyNodes(recipe, options) {
  if (!recipe.ready) return [];
  const { tools, oven, heat, water, ahead, waits } = recipe.ready;
  const red = (text) => h('span', { class: 'amount' }, glue(text));
  const shown = oven?.deg != null && convertTemperature(oven.deg, oven.unit, options.system);
  const degrees = shown && red(`${shown.deg}°${shown.unit}`);
  const going = [
    degrees && (oven.step <= 1 ? h('li', {}, 'Heat the oven to ', degrees, '.') : h('li', {}, 'Oven at ', degrees, ` from step ${oven.step + 1}.`)),
    oven && oven.deg == null && h('li', {}, `The oven is used in step ${oven.step + 1}.`),
    ...heat.map((name) => h('li', {}, `Preheat the ${name}.`)),
    water != null && h('li', {}, `Put water on to boil for step ${water + 1}.`),
  ].filter(Boolean);
  const list = (label, items) => (items.length ? [h('span', { class: 'printed' }, label), h('ul', { class: 'ingredients' }, items)] : []);
  return [
    ...list('Get going', going),
    ...list('Tools', tools.map((tool) => h('li', {}, tool))),
    ...list('Ready beforehand', ahead.map((i) => ingredientItem(recipe.ingredients[i], options))),
    ...list('Allow time', waits.map((wait) => h('li', {},
      wait.overnight ? red('Overnight') : red(formatMinutes(wait.minutes)), ` ${wait.what} in step ${wait.step + 1}`))),
  ];
}

// ---------- 1. the box ----------

function renderHome() {
  show('home');
  document.title = 'Crumbs';
  const recipes = book.list();
  $('#box-count').textContent = recipes.length ? `${recipes.length} ${recipes.length === 1 ? 'card' : 'cards'}` : '';
  $('#box-empty').hidden = recipes.length > 0;
  const listEl = $('#box-list');
  listEl.replaceChildren();
  let letter = '';
  let slot = 0;
  for (const raw of recipes) {
    const initial = (raw.title.trim()[0] ?? '#').toUpperCase();
    const tab = /[A-Z]/.test(initial) ? initial : '#';
    if (tab !== letter) {
      letter = tab;
      listEl.append(h('div', { class: 'guide', style: `--slot: ${slot++ % 4}` }, h('span', {}, tab)));
    }
    const meta = [sourceName(raw.url) || raw.author, formatMinutes(raw.total || (raw.prep || 0) + (raw.cook || 0))].filter(Boolean).join(' · ');
    listEl.append(h('a', { class: 'filed', href: `#/card/${raw.id}` }, h('strong', {}, raw.title), h('span', { class: 'printed' }, meta)));
  }
}

function setStatus(message, { busy = false } = {}) {
  const el = $('#import-status');
  el.hidden = !message;
  el.textContent = message ?? '';
  el.classList.toggle('busy', busy);
}

function openPastePanel(why) {
  $('#paste-panel').hidden = false;
  $('#paste-toggle').setAttribute('aria-expanded', 'true');
  if (why) $('#paste-why').textContent = why;
}

/** Show a freshly read recipe as a card that is not filed yet. */
function openImported(raw) {
  const held = holdDraft(raw);
  setStatus('');
  $('#import-form').reset();
  $('#paste-panel').hidden = true;
  $('#paste-toggle').setAttribute('aria-expanded', 'false');
  location.hash = `#/card/${held.id}`;
}

const COPY_HOW = 'Open the recipe page, copy everything from “Ingredients” to the last step, and paste it here.';

async function importLink(input) {
  const url = findUrl(input);
  if (!url) {
    setStatus('That doesn’t look like a web link. Paste the address of a recipe page.');
    return;
  }
  const site = sourceName(url);
  $('#import-go').disabled = true;
  setStatus(`Reading ${site}`, { busy: true });
  try {
    const { raw } = await importFromUrl(url, { config, sources: pageSources(config, { bridge }) });
    openImported(raw);
  } catch (err) {
    if (!(err instanceof ImportError)) throw err;
    const messages = {
      blocked: `${site} turned the reader away (it checks for automated visitors). You can still make the card from the page’s text.`,
      'no-recipe': `The page was read, but no recipe was found in it. You can make the card from the page’s text instead.`,
      cancelled: 'Stopped reading the page. You can still make the card from the page’s text.',
      offline: 'The page could not be fetched. Check your connection and try again, or make the card from the page’s text.',
    };
    setStatus(messages[err.reason]);
    openPastePanel(COPY_HOW);
    $('#paste-text').dataset.url = url;
  } finally {
    $('#import-go').disabled = false;
  }
}

function importPasted() {
  const text = $('#paste-text').value;
  if (text.trim().length < 40) {
    setStatus('Paste the recipe text first: the ingredients and the steps.');
    return;
  }
  // Someone may paste a link into the big field; treat it as one.
  if (findUrl(text) && text.trim().split(/\s+/).length === 1) { importLink(text); return; }
  const raw = importFromText(text, { url: $('#paste-text').dataset.url ?? findUrl($('#import-url').value) ?? '', title: $('#paste-title').value.trim() });
  if (!raw) {
    setStatus('Couldn’t find the recipe in that text. It needs a line that says “Ingredients” and, after the list, one that says “Instructions”, “Method” or “Directions”.');
    return;
  }
  openImported(raw);
}

// ---------- 2. the recipe card ----------

function setScale(recipe, scale) {
  scales.set(recipe.id, Math.min(Math.max(scale, 0.25), 20));
  renderCard(recipe);
}

/** "Serves − 4 +" when the recipe says how many it serves, otherwise "Makes − 1× +". */
function scaleControl(recipe) {
  const scale = scales.get(recipe.id) ?? 1;
  const base = recipe.servings;
  const step = base ? 1 / base : 0.5;
  const value = base ? formatFraction(base * scale) : `${formatFraction(scale)}×`;
  return h('span', { class: 'printed' }, base ? 'Serves' : 'Makes',
    h('span', { class: 'stepper' },
      h('button', { type: 'button', 'aria-label': 'Less', onclick: () => setScale(recipe, scale - step) }, '−'),
      h('output', { 'aria-live': 'polite' }, value),
      h('button', { type: 'button', 'aria-label': 'More', onclick: () => setScale(recipe, scale + step) }, '+')));
}

/** Give the card another name, in the box or (for a card not saved yet) in the draft. */
function rename(recipe, title) {
  const raw = renameRaw({ ...recipe.raw, id: recipe.id }, title);
  if (!raw || raw.title === recipe.title) { renderCard(recipe); return; }
  if (book.has(recipe.id)) {
    if (!book.save(raw)) { toast('Couldn’t save the name: this browser’s storage is full or switched off.'); return; }
  } else {
    holdDraft(raw);
  }
  renderCard(buildRecipe(raw));
}

/** The card's name with a pencil beside it, or the field to type a new one. */
function titleRow(recipe, renaming) {
  if (!renaming) {
    return h('div', { class: 'title-row' },
      h('h1', {}, recipe.title),
      h('button', { class: 'rename-go', type: 'button', 'aria-label': 'Rename this card', onclick: () => renderCard(recipe, { renaming: true }) }, icon('edit')));
  }
  const input = h('input', { class: 'rename-input', id: 'rename-input', type: 'text', value: recipe.title, maxlength: '200', autocomplete: 'off', enterkeyhint: 'done' });
  return h('form', { class: 'rename', onsubmit: (event) => { event.preventDefault(); rename(recipe, input.value); },
    onkeydown: (event) => { if (event.key === 'Escape') renderCard(recipe); } },
    h('label', { class: 'printed', for: 'rename-input' }, 'Name of this card'),
    input,
    h('button', { class: 'link', type: 'submit' }, 'Save name'),
    h('button', { class: 'link', type: 'button', onclick: () => renderCard(recipe) }, 'Cancel'));
}

function renderCard(recipe, { renaming = false } = {}) {
  current = recipe;
  show('card');
  document.title = `${recipe.title} · Crumbs`;
  const options = view();
  for (const input of document.querySelectorAll('#card-units input')) input.checked = input.value === options.system;
  const saved = book.has(recipe.id);

  const facts = h('div', { class: 'facts' },
    scaleControl(recipe),
    recipe.prep && h('span', { class: 'printed' }, 'Prep', h('b', {}, formatMinutes(recipe.prep))),
    recipe.cook && h('span', { class: 'printed' }, 'Cook', h('b', {}, formatMinutes(recipe.cook))),
    // The total as the page gives it (it can include resting or chilling), or prep and cook added up.
    // Left out only when it would repeat the one time shown beside it.
    recipe.total && !(Boolean(recipe.prep) !== Boolean(recipe.cook) && recipe.total === (recipe.prep || recipe.cook))
      && h('span', { class: 'printed' }, 'Total', h('b', {}, formatMinutes(recipe.total))),
    recipe.source
      ? h('span', { class: 'printed' }, 'From', h('a', { href: recipe.url, target: '_blank', rel: 'noopener noreferrer' }, recipe.source, icon('out')))
      : recipe.author && h('span', { class: 'printed' }, 'From', h('b', {}, recipe.author)));

  const card = h('article', { class: 'card recipe' },
    h('div', { class: 'card-head' }, titleRow(recipe, renaming), facts),
    h('div', { class: 'ruled' },
      h('span', { class: 'printed' }, 'Ingredients'),
      h('ul', { class: 'ingredients' }, recipe.ingredients.map((ingredient) => ingredientItem(ingredient, options))),
      readyNodes(recipe, options),
      h('span', { class: 'printed' }, `Method · ${recipe.steps.length} ${recipe.steps.length === 1 ? 'step' : 'steps'}`),
      h('ol', { class: 'method' }, recipe.steps.map((step, n) => h('li', {}, h('span', { class: 'n' }, `${n + 1}`), h('span', {}, stepNodes(step, recipe)))))));

  $('#card-main').replaceChildren(...[!saved && h('p', { class: 'unsaved' }, 'Not in your box yet.'), card].filter(Boolean));
  $('#card-dock').replaceChildren(
    h('a', { class: 'button on-box', href: `#/cook/${recipe.id}/1` }, h('span', { class: 'when-wide' }, 'Start cooking'), h('span', { class: 'when-narrow' }, 'Cook'), icon('right')),
    saved
      ? h('button', { class: 'button ghost narrow', type: 'button', onclick: () => removeFromBox(recipe) }, 'Remove')
      : h('button', { class: 'button ghost narrow', type: 'button', onclick: () => saveToBox(recipe) }, 'Save'),
    h('button', { class: 'button ghost narrow', type: 'button', 'aria-label': 'Share this card', onclick: () => share(recipe) }, icon('share')));
  if (renaming) { $('#rename-input').focus(); $('#rename-input').select(); }
}

function saveToBox(recipe) {
  if (!book.save({ ...recipe.raw, id: recipe.id })) {
    toast('Couldn’t save: this browser’s storage is full or switched off.');
    return;
  }
  toast('Filed in your box.');
  renderCard(recipe);
}

function removeFromBox(recipe) {
  if (!window.confirm(`Take “${recipe.title}” out of your box?`)) return;
  holdDraft({ ...recipe.raw, id: recipe.id }); // still on screen, and can be saved again
  book.remove(recipe.id);
  toast('Taken out of your box.');
  renderCard(recipe);
}

async function share(recipe) {
  const link = await shareLink(recipe.raw, location.href);
  const data = { title: recipe.title, text: `${recipe.title}, as a Crumbs card`, url: link };
  if (!navigator.share && typeof bridge?.share === 'function') { // the Android app has its own share sheet
    bridge.share(recipe.title, link);
    return;
  }
  if (navigator.share) {
    try {
      await navigator.share(data);
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // closed the share sheet
    }
  }
  try {
    await navigator.clipboard.writeText(link);
    toast('Link copied. Whoever opens it gets this card.');
  } catch {
    window.prompt('Copy this link to share the card:', link);
  }
}

// ---------- 3. cooking ----------

async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch { /* not allowed right now (battery saver, hidden tab): cooking still works */ }
  // Inside the Android app the page has no wake lock of its own; the app keeps the screen on instead.
  if (!wakeLock && typeof bridge?.keepAwake === 'function') {
    bridge.keepAwake(true);
    wakeLock = { release: async () => bridge.keepAwake(false) };
  }
}
function releaseWakeLock() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

/** Cards before step 1: one, when the recipe names tools or something to get going. */
const leadCards = (recipe) => (recipe.ready ? 1 : 0);
const cardCount = (recipe) => leadCards(recipe) + recipe.steps.length;

/** Card one: tools, oven, and anything that needs time. */
function readyCard(recipe) {
  return h('section', { class: 'slide', 'aria-label': `Card 1 of ${cardCount(recipe)}` },
    h('article', { class: 'card step long ready' },
      h('div', { class: 'card-head' }, h('span', { class: 'printed n' }, 'Before you start')),
      h('div', { class: 'body', tabindex: '0' }, h('div', { class: 'ruled' }, readyNodes(recipe, view())))));
}

function stepCard(recipe, step, n) {
  const options = view();
  const length = step.text.length;
  const amounts = stepAmounts(step.parts);
  // Ingredients no step names are shown where a step points at them ("add the spices"),
  // or on the first card when none does, so they are never silently dropped.
  const anyPoints = recipe.steps.some((s) => s.pointsAtOthers);
  const showUnplaced = recipe.unplaced.length > 0 && (step.pointsAtOthers || (!anyPoints && n === 0));
  const footer = (amounts.length > 0 || showUnplaced) && h('div', { class: 'for-step' },
    amounts.length > 0 && h('span', { class: 'printed' }, 'For this card'),
    amounts.length > 0 && h('ul', {}, amounts.map(({ i, f }) => {
      const ingredient = recipe.ingredients[i];
      const amount = amountText(ingredient, { ...options, fraction: f });
      return h('li', {}, h('span', { class: 'amount' }, `${ingredient.of ? `${ingredient.of} of ` : ''}${glue(amount)} `), ingredient.name);
    })),
    showUnplaced && h('span', { class: 'printed', style: amounts.length ? 'margin-top: 10px' : null }, 'On the list, not named in a step'),
    showUnplaced && h('ul', {}, recipe.unplaced.map((i) => ingredientItem(recipe.ingredients[i], options))));

  return h('section', { class: 'slide', 'aria-label': `Card ${n + 1 + leadCards(recipe)} of ${cardCount(recipe)}` },
    h('article', { class: `card step ${length <= 130 ? 'short' : length <= 250 ? 'medium' : 'long'}` },
      h('div', { class: 'card-head' },
        h('span', { class: 'printed n' }, `Step ${n + 1}`),
        step.section && h('span', { class: 'printed' }, step.section)),
      h('div', { class: 'body', tabindex: '0' }, ...[h('div', { class: 'ruled' }, h('p', {}, stepNodes(step, recipe))), footer].filter(Boolean))));
}

function doneCard(recipe) {
  return h('section', { class: 'slide', 'aria-label': 'Done' },
    h('article', { class: 'card step short done' },
      h('div', { class: 'card-head' }, h('span', { class: 'printed n' }, 'Done')),
      h('div', { class: 'body' }, h('div', { class: 'ruled' }, h('p', {}, 'That’s the last card. Enjoy.'))),
      h('div', { class: 'card-foot' },
        h('a', { class: 'button', href: `#/card/${recipe.id}` }, 'Back to the recipe'),
        !book.has(recipe.id) && h('button', { class: 'button', type: 'button', onclick: () => { saveToBox(recipe); location.hash = `#/card/${recipe.id}`; } }, 'Save to my box'))));
}

const deckIndex = () => Math.round($('#deck').scrollLeft / Math.max($('#deck').clientWidth, 1));

function updateCookBar(recipe) {
  const index = deckIndex();
  const total = cardCount(recipe);
  $('#cook-counter').textContent = index < total ? `Card ${index + 1} of ${total}` : 'Done';
  $('#cook-prev').disabled = index === 0;
  $('#cook-next').disabled = index >= total;
  const hash = `#/cook/${recipe.id}/${index + 1}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

function turnTo(index, { smooth = true } = {}) {
  const deck = $('#deck');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  deck.scrollTo({ left: index * deck.clientWidth, behavior: smooth && !reduce ? 'smooth' : 'instant' });
}

function renderCook(recipe, number) {
  const sameDeck = current?.id === recipe.id && !$('#view-cook').hidden;
  current = recipe;
  show('cook');
  document.title = `${recipe.title} · Crumbs`;
  $('#cook-close').href = `#/card/${recipe.id}`;
  if (!sameDeck || $('#deck').childElementCount !== cardCount(recipe) + 1) {
    $('#deck').replaceChildren(...[recipe.ready && readyCard(recipe), ...recipe.steps.map((step, n) => stepCard(recipe, step, n)), doneCard(recipe)].filter(Boolean));
  }
  turnTo(Math.min(Math.max(number - 1, 0), cardCount(recipe)), { smooth: false });
  updateCookBar(recipe);
  if (!wakeLock) keepAwake();
}

function openIngredientSheet() {
  if (!current) return;
  $('#sheet-list').replaceChildren(...current.ingredients.map((ingredient) => ingredientItem(ingredient, view())));
  $('#ingredients-sheet').showModal();
}

// ---------- routes ----------

function openById(id, then) {
  const raw = findRaw(id);
  if (!raw) {
    history.replaceState(null, '', '#/');
    renderHome();
    toast('That card isn’t in this box.');
    return;
  }
  then(current?.id === id ? current : buildRecipe(raw));
}

async function openShared(data) {
  try {
    const held = holdDraft(await decodeShare(data));
    history.replaceState(null, '', `#/card/${held.id}`);
    renderCard(buildRecipe(held));
  } catch {
    history.replaceState(null, '', '#/');
    renderHome();
    toast('That link doesn’t hold a recipe card (it may have been cut short).');
  }
}

function route() {
  const hash = location.hash;
  if (hash.startsWith('#r=')) { openShared(hash.slice(3)); return; }
  const [, name, id, number] = hash.split('/');
  if (name === 'card' && id) openById(id, renderCard);
  else if (name === 'cook' && id) openById(id, (recipe) => renderCook(recipe, Number(number) || 1));
  else renderHome();
  if (name !== 'cook') window.scrollTo(0, 0);
}

/** "Share to Crumbs" from another app (Android): the link arrives in the address. */
function takeSharedLink() {
  const params = new URLSearchParams(location.search);
  const shared = findUrl(params.get('url')) ?? findUrl(params.get('text')) ?? findUrl(params.get('title'));
  if (!shared) return;
  history.replaceState(null, '', `${location.pathname}#/`);
  $('#import-url').value = shared;
  importLink(shared);
}

// ---------- events ----------

function init() {
  $('#import-form').addEventListener('submit', (event) => {
    event.preventDefault();
    importLink($('#import-url').value);
  });
  $('#paste-toggle').addEventListener('click', () => {
    const open = $('#paste-panel').hidden;
    $('#paste-panel').hidden = !open;
    $('#paste-toggle').setAttribute('aria-expanded', String(open));
    if (open) { $('#paste-why').textContent = COPY_HOW; $('#paste-text').focus(); }
  });
  $('#paste-go').addEventListener('click', importPasted);
  $('#sample-add').addEventListener('click', () => {
    const raw = { ...SAMPLE, id: recipeId(SAMPLE) };
    book.save(raw);
    location.hash = `#/card/${raw.id}`;
  });

  $('#card-units').addEventListener('change', (event) => {
    settings.set({ system: event.target.value });
    if (current) renderCard(current);
  });

  let scrollFrame = 0;
  $('#deck').addEventListener('scroll', () => {
    cancelAnimationFrame(scrollFrame);
    scrollFrame = requestAnimationFrame(() => current && updateCookBar(current));
  }, { passive: true });
  $('#cook-prev').addEventListener('click', () => turnTo(deckIndex() - 1));
  $('#cook-next').addEventListener('click', () => turnTo(deckIndex() + 1));
  $('#cook-list').addEventListener('click', openIngredientSheet);
  $('#sheet-close').addEventListener('click', () => $('#ingredients-sheet').close());
  $('#ingredients-sheet').addEventListener('click', (event) => { if (event.target === event.currentTarget) event.currentTarget.close(); });
  document.addEventListener('keydown', (event) => {
    if ($('#view-cook').hidden || $('#ingredients-sheet').open) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); turnTo(deckIndex() + 1); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); turnTo(deckIndex() - 1); }
  });
  window.addEventListener('resize', () => { if (!$('#view-cook').hidden && current) turnTo(Number(location.hash.split('/')[3] || 1) - 1, { smooth: false }); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !$('#view-cook').hidden) keepAwake();
  });

  window.addEventListener('hashchange', route);
  route();
  takeSharedLink();
  initInstall();
}

// ---------- installable app ----------

function initInstall() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker not registered', err));
  }
  // Chrome and Edge (Android, desktop) fire this when the app can be installed.
  // iOS has no such event: there it is Share -> Add to Home Screen.
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    $('#install').hidden = false;
  });
  $('#install').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $('#install').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('#install').hidden = true; });

  // iPhone and iPad: a hint instead of a button, until it is closed or the app runs from the home screen.
  const HINT_KEY = 'crumbs.iosHint';
  const remembered = (() => { try { return localStorage.getItem(HINT_KEY) === 'closed'; } catch { return false; } })();
  const installed = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  $('#ios-hint').hidden = !showIosInstallHint(navigator, { installed, dismissed: remembered });
  $('#ios-hint-close').addEventListener('click', () => {
    $('#ios-hint').hidden = true;
    try { localStorage.setItem(HINT_KEY, 'closed'); } catch { /* storage off: it will show again next time */ }
  });
}

init();
