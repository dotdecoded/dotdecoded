// "Recent lookups" on this device: a tiny store that pages can write to without loading the autocomplete.
// Stores company name, city and state code only, under one localStorage key.

const RECENT_KEY = 'dotdecoded:recent';
const RECENT_MAX = 6;

/** Last few companies looked up on this device: [{ dot, name, city, st? }], newest first. */
export function recentLookups() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => x && Number.isInteger(x.dot) && typeof x.name === 'string').slice(0, RECENT_MAX) : [];
  } catch { return []; }
}
/** Accepts a suggestion item or a full carrier record. Stores company name, city and state code only. */
export function rememberLookup(c) {
  if (!c || !Number.isInteger(Number(c.dot))) return;
  try {
    const entry = { dot: Number(c.dot), name: c.dba || c.name || '', city: c.city || '', ...(c.st ? { st: c.st } : {}) };
    const list = [entry, ...recentLookups().filter((x) => x.dot !== entry.dot)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* private mode or storage full: recents are optional */ }
}
export function clearRecentLookups() {
  try { localStorage.removeItem(RECENT_KEY); } catch { /* ignore */ }
}
