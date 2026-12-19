// The recipe book and the settings, kept in this browser (localStorage). Nothing leaves the device.
// Takes the storage as an argument so the tests can pass their own.

const BOOK_KEY = 'crumbs.book.v1';
const SETTINGS_KEY = 'crumbs.settings.v1';

const read = (storage, key, fallback) => {
  try {
    return JSON.parse(storage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (storage, key, value) => {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage full or switched off
  }
};

/** A recipe book over a Storage-like object. Recipes are stored raw, as read from the page. */
export function openBook(storage) {
  const all = () => read(storage, BOOK_KEY, []).filter((raw) => raw && raw.id && Array.isArray(raw.ingredients) && Array.isArray(raw.steps));
  return {
    /** Saved recipes, A to Z. */
    list: () => all().sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })),
    get: (id) => all().find((raw) => raw.id === id) ?? null,
    has: (id) => all().some((raw) => raw.id === id),
    /** Add a recipe, or replace the one with the same id. Returns false when it could not be stored. */
    save: (raw) => write(storage, BOOK_KEY, [...all().filter((other) => other.id !== raw.id), { ...raw, savedAt: raw.savedAt ?? Date.now() }]),
    remove: (id) => write(storage, BOOK_KEY, all().filter((raw) => raw.id !== id)),
  };
}

const DEFAULTS = { system: 'metric' };

export function openSettings(storage) {
  const get = () => {
    const saved = read(storage, SETTINGS_KEY, {});
    return { system: saved.system === 'imperial' ? 'imperial' : DEFAULTS.system };
  };
  return { get, set: (changes) => write(storage, SETTINGS_KEY, { ...get(), ...changes }) };
}
