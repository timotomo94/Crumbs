// Gets a recipe page for the app. A web page may not read other sites directly, so a go-between
// fetches it: your own Cloudflare Worker if one is configured (see worker/), then a free public
// page reader. Each result is searched for a recipe; the first one found wins. If nobody can
// get the page (some sites turn away anything automated), the app asks for pasted text instead.
import { isBotCheck, isUsable, recipeFromPage, recipeFromText } from './extract.js';

const TIMEOUT_MS = 25000;

/** The ways to get a page, in the order they are tried. Each has a name and a request(url). */
export function pageSources(config = {}) {
  const sources = [];
  const worker = (config.fetchWorkerUrl ?? '').trim();
  if (worker) {
    sources.push({ name: 'your Worker', request: (url) => [`${worker}${worker.includes('?') ? '&' : '?'}url=${encodeURIComponent(url)}`, {}] });
  }
  if (config.publicReader !== false) {
    // Jina Reader: a public service that loads a page and returns it. Asked for the page's HTML
    // first (which carries the recipe data), then for its text.
    sources.push({ name: 'the public reader', request: (url) => [`https://r.jina.ai/${url}`, { headers: { 'X-Return-Format': 'html' } }] });
    sources.push({ name: 'the public reader (text)', request: (url) => [`https://r.jina.ai/${url}`, {}] });
  }
  return sources;
}

/** A web address from what the user typed or shared, or null. Shared text often wraps the link in words. */
export function findUrl(input) {
  const text = String(input ?? '').trim();
  const match = /https?:\/\/[^\s<>"']+/i.exec(text);
  const candidate = match ? match[0].replace(/[),.;!?]+$/, '') : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text) ? `https://${text}` : null;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export class ImportError extends Error {
  /** reason: 'blocked' (a site turned us away), 'no-recipe' (page read, no recipe in it), 'offline' */
  constructor(reason, attempts) {
    super(`Could not import: ${reason}`);
    this.reason = reason;
    this.attempts = attempts;
  }
}

/**
 * The recipe at a web address, as { raw, via }.
 * Throws ImportError when no source could deliver one.
 */
export async function importFromUrl(url, { config = {}, fetchImpl = fetch, sources = pageSources(config) } = {}) {
  const attempts = [];
  for (const source of sources) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const [address, options] = source.request(url);
      const response = await fetchImpl(address, { ...options, signal: controller.signal });
      const body = await response.text();
      const raw = recipeFromPage(body, url);
      if (isUsable(raw)) return { raw, via: source.name };
      attempts.push({ source: source.name, result: isBotCheck(body) || [401, 403, 429, 451, 503].includes(response.status) ? 'blocked' : 'no-recipe' });
    } catch (err) {
      attempts.push({ source: source.name, result: 'failed', detail: String(err?.message ?? err) });
    } finally {
      clearTimeout(timer);
    }
  }
  const reason = attempts.some((a) => a.result === 'blocked') ? 'blocked'
    : attempts.some((a) => a.result === 'no-recipe') ? 'no-recipe' : 'offline';
  throw new ImportError(reason, attempts);
}

/** A recipe from pasted text (or pasted page source). Returns the raw recipe or null. */
export function importFromText(text, { url = '', title = '' } = {}) {
  const raw = /<\w+[^>]*>/.test(text) ? recipeFromPage(text, url) : recipeFromText(text, url, title);
  if (raw && title) raw.title = title;
  return raw;
}
