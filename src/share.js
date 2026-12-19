// A recipe packed into a link. The whole recipe travels in the part of the address after "#",
// which browsers never send to a server, so sharing needs no backend and still works when the
// original page changes or can't be fetched. Works in browsers and in Node (for the tests).

const LIMITS = { text: 600, title: 200, ingredients: 120, steps: 120 };

/** The fields worth sending, under short names to keep the link short. */
function pack(raw) {
  return {
    t: raw.title,
    u: raw.url || undefined,
    a: raw.author || undefined,
    y: raw.servings || undefined,
    p: raw.prep || undefined,
    c: raw.cook || undefined,
    o: raw.total || undefined,
    i: raw.ingredients,
    s: raw.steps.map((step) => (step.section ? [step.text, step.section] : step.text)),
  };
}

const text = (value, max) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max) : '');
const number = (value) => (Number.isFinite(value) && value > 0 && value < 100000 ? value : null);

/** A raw recipe from link data. The data comes from a stranger's link, so every field is checked. */
function unpack(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.i) || !Array.isArray(data.s)) throw new Error('Not a recipe');
  let url = '';
  try {
    const parsed = new URL(text(data.u, 2000));
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') url = parsed.href;
  } catch { /* no source link */ }
  const raw = {
    v: 1,
    url,
    title: text(data.t, LIMITS.title),
    author: text(data.a, LIMITS.title),
    servings: number(data.y),
    prep: number(data.p),
    cook: number(data.c),
    total: number(data.o),
    ingredients: data.i.slice(0, LIMITS.ingredients).map((line) => text(line, LIMITS.text)).filter(Boolean),
    steps: data.s.slice(0, LIMITS.steps).map((step) => (Array.isArray(step)
      ? { text: text(step[0], LIMITS.text * 3), section: text(step[1], LIMITS.title) }
      : { text: text(step, LIMITS.text * 3), section: '' })).filter((step) => step.text),
  };
  if (!raw.ingredients.length || !raw.steps.length) throw new Error('Not a recipe');
  return raw;
}

const toBase64Url = (bytes) => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (value) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function pipe(bytes, stream) {
  const writer = stream.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

/**
 * The recipe as link data: "1.<compressed>" where the browser can compress, "0.<plain>" otherwise.
 * Both forms can be read everywhere decodeShare can decompress.
 */
export async function encodeShare(raw) {
  const bytes = new TextEncoder().encode(JSON.stringify(pack(raw)));
  if (typeof CompressionStream === 'function') {
    try {
      return `1.${toBase64Url(await pipe(bytes, new CompressionStream('deflate-raw')))}`;
    } catch { /* fall through to the plain form */ }
  }
  return `0.${toBase64Url(bytes)}`;
}

/** The raw recipe in link data made by encodeShare. Throws when it isn't one. */
export async function decodeShare(value) {
  const [kind, payload] = String(value ?? '').split('.', 2);
  if (!payload || payload.length > 60000) throw new Error('Not a recipe link');
  let bytes = fromBase64Url(payload);
  if (kind === '1') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  else if (kind !== '0') throw new Error('Not a recipe link');
  return unpack(JSON.parse(new TextDecoder().decode(bytes)));
}

/** The link to send: the app's address with the recipe after "#r=". */
export const shareLink = async (raw, appUrl) => `${appUrl.split('#')[0]}#r=${await encodeShare(raw)}`;
