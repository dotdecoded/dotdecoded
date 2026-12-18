// The 404 page (404.html, written by build-pages.mjs; GitHub Pages serves it with status 404 for any missing path).
// Reads the missing address, guesses what the visitor wanted (notfound-guess.js) and lists "Did you mean" links.
// Never redirects. Loads only the guessed state's pages.json, or, for a city with no state, the city names under
// the first letters of its words (/us/city-names/<letter>.json, written by build-pages.mjs).
import { track } from './core.js';
import { placePages } from './paths.js';
import { parseMissing, suggest } from './notfound-guess.js';

const box = document.getElementById('nf-did');
const data = (() => { try { return JSON.parse(document.getElementById('nf-data').textContent); } catch { return {}; } })();
// What we send: the address as typed, emails and long digit runs (not a USDOT or MC number) masked.
const missing = (location.pathname + location.search).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]').replace(/\d{9,}/g, '[n]').slice(0, 100);
const pathEl = document.getElementById('nf-path');
if (pathEl) try { pathEl.textContent = decodeURI(location.pathname).slice(0, 120); } catch { pathEl.textContent = location.pathname.slice(0, 120); }

async function run() {
  const g = parseMissing(location.pathname, location.search);
  const st = g.st && g.st !== 'US' ? g.st : null;
  const ctx = { us: data.us || [], fixed: data.fixed || [], pages: st ? await placePages(st) : null };
  let list = suggest(g, ctx);
  let near = false;
  // A city with no state and nothing better: the cities with a post under the first letter of each word (one to
  // three small files): only for an address under /city/, or one to three plain words not under /carrier/, /company/, /search/.
  const first = g.segs[0]?.[0];
  const cityish = first === 'city' || first === 'cities' || (!['carrier', 'carriers', 'company', 'companies', 'search'].includes(first)
    && g.rest.length <= 3 && g.rest.every((w) => /^[a-z]{3,}$/.test(w)));
  if (!st && cityish && g.rest.length && !list.some((s) => s.score >= 75)) {
    const letters = [...new Set(g.rest.map((w) => w[0]))].filter((l) => /^[a-z0-9]$/.test(l)).slice(0, 3);
    const files = await Promise.all(letters.map((l) => fetch(`/us/city-names/${l}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))));
    ctx.near = {};
    for (const f of files) for (const [c, sts] of Object.entries(f)) for (const s of sts) (ctx.near[s] ||= []).push(c);
    list = suggest(g, ctx);
    near = files.length > 0;
  }
  const q = document.getElementById('nf-q');
  if (q && !q.value) q.value = g.dot ? g.dot : g.mc ? `MC ${g.mc}` : list.some((s) => s.kind === 'search') ? g.rest.join(' ').slice(0, 60) : '';
  track('not_found_view', { missing_path: missing, guess_st: g.st || undefined, guess_kind: list[0]?.kind || 'none', suggestions: list.length, city_names: near || undefined });
  if (!list.length || !box) return;
  const ol = box.querySelector('ol');
  for (const s of list) {
    const li = document.createElement('li'), a = document.createElement('a'), why = document.createElement('span');
    a.href = s.href;
    a.textContent = s.label;
    a.dataset.kind = s.kind;
    if (s.kind === 'company' || s.kind === 'search') a.rel = 'nofollow';
    why.className = 'why';
    why.textContent = s.why;
    if (s.why) a.append(why);
    li.append(a);
    ol.append(li);
  }
  box.hidden = false;
  box.addEventListener('click', (e) => {
    const a = e.target.closest?.('a');
    if (!a) return;
    const u = new URL(a.href, location.href);
    track('not_found_click', { position: [...ol.querySelectorAll('a')].indexOf(a) + 1, link_kind: a.dataset.kind, link_path: (u.pathname + u.search).slice(0, 100), missing_path: missing });
  });
}
run();
