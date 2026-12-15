// "Save this company": DOT numbers kept in this browser only (localStorage), no account.
// Every storage call is wrapped: private mode, blocked storage or a full quota must never break a page.

const KEY = 'dd-saved';
const MAX = 200;

/** True if localStorage can be read and written here. */
export function storageWorks() {
  try {
    const k = '__dd_test';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

/** Saved DOT numbers, most recently saved first. Bad or foreign data is dropped. */
export function getSaved() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(v)) return [];
    return [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX);
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    return true;
  } catch {
    return false;
  }
}

export const isSaved = (dot) => getSaved().includes(Number(dot));

/** Add or remove; returns the new saved state. */
export function toggleSaved(dot) {
  dot = Number(dot);
  const list = getSaved();
  const on = list.includes(dot);
  write(on ? list.filter((d) => d !== dot) : [dot, ...list]);
  return isSaved(dot);
}

export function removeSaved(dot) {
  write(getSaved().filter((d) => d !== Number(dot)));
}

export function clearSaved() {
  try { localStorage.removeItem(KEY); } catch { /* nothing to do */ }
}
