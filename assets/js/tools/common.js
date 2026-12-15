// Shared bits for the tool pages: saved inputs (this device only), today's date, "rules checked" stamps.
import { $$, track } from '../core.js';

// Analytics: one tool_calculate event per user calculation, 1 s after the last change (forms update live).
// The first render from saved inputs is not counted: only renders after the person touches the form.
let touched = false, calcTimer = 0;
for (const ev of ['input', 'change', 'click']) document.addEventListener(ev, (e) => { if (e.target.closest?.('#form')) touched = true; }, true);
export function trackCalc(tool, params) {
  if (!touched) return;
  clearTimeout(calcTimer);
  calcTimer = setTimeout(() => track('tool_calculate', { tool, ...params }), 1000);
}

export const RULES_CHECKED = 'December 15, 2026';

export function stampChecked() {
  $$('.checked').forEach((el) => { el.textContent = RULES_CHECKED; });
}

/** Today in the driver's own time zone, as { y, m, d }. */
export function today() {
  const n = new Date();
  return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() };
}

export function load(name) {
  try { return JSON.parse(localStorage.getItem(`dd-tool-${name}`) || '{}'); } catch { return {}; }
}
export function save(name, obj) {
  try { localStorage.setItem(`dd-tool-${name}`, JSON.stringify(obj)); } catch { /* private mode or full: ignore */ }
}

/** Restore saved values into inputs, save on change, call render on every keystroke. */
export function bindForm(name, ids, render) {
  const saved = load(name);
  const els = ids.map((id) => document.getElementById(id));
  els.forEach((el) => { if (saved[el.id] != null && el.value === '') el.value = saved[el.id]; });
  const run = () => { save(name, Object.fromEntries(els.map((el) => [el.id, el.value]))); render(); };
  els.forEach((el) => el.addEventListener('input', run));
  return { els, run };
}

export const tile = (label, value, note = '', cls = '') =>
  `<div class="tile ${cls}"><div class="label">${label}</div><div class="value">${value}</div>${note ? `<div class="note">${note}</div>` : ''}</div>`;
