// Crumbs page fetcher: a Cloudflare Worker that fetches one recipe page for the Crumbs app.
//
// A web page may not read other websites, so the app asks this Worker to fetch the page and
// hand it back. It is not an open proxy: it only answers the sites listed in ALLOWED_ORIGINS,
// only fetches public web pages, and says honestly who it is. Sites that turn automated
// visitors away will turn this away too; the app then falls back to the public reader or to
// pasted text.
//
// Setup is in worker/README.md.

const DEFAULT_ORIGINS = 'https://timotomo94.github.io';
const MAX_BYTES = 3_000_000;
const USER_AGENT = 'CrumbsRecipeReader/1.0 (fetches one recipe page at a reader\'s request; +https://github.com/timotomo94/Crumbs)';

export default {
  async fetch(request, env) {
    const allowed = (env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS).split(',').map((origin) => origin.trim()).filter(Boolean);
    const origin = request.headers.get('Origin') ?? '';
    const cors = { 'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0], Vary: 'Origin' };
    const reply = (status, body, type = 'text/plain; charset=utf-8') => new Response(body, { status, headers: { ...cors, 'Content-Type': type, 'Cache-Control': 'no-store' } });

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } });
    }
    if (request.method !== 'GET') return reply(405, 'GET only');
    if (!allowed.includes(origin)) return reply(403, 'This fetcher only answers the Crumbs app.');

    let target;
    try {
      target = new URL(new URL(request.url).searchParams.get('url'));
    } catch {
      return reply(400, 'Add ?url=<address of a recipe page>');
    }
    // Public web pages only: no other protocols, no bare IP addresses or local names.
    const host = target.hostname;
    if (!['https:', 'http:'].includes(target.protocol) || !host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') || /(?:^|\.)(?:localhost|local|internal)$/i.test(host)) {
      return reply(400, 'Only public web pages can be fetched.');
    }

    let page;
    try {
      page = await fetch(target.href, { headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' }, redirect: 'follow' });
    } catch {
      return reply(502, 'The page could not be reached.');
    }
    if (!/html|text\/plain/i.test(page.headers.get('Content-Type') ?? '')) return reply(415, 'That address is not a web page.');
    const body = await page.text();
    if (body.length > MAX_BYTES) return reply(413, 'That page is too large.');
    // The site's own status is passed on, so the app can tell "turned away" from "not found".
    return reply(page.status, body, 'text/html; charset=utf-8');
  },
};
