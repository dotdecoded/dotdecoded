// The 404 page's guesses (notfound.js): read a missing address and work out what the visitor wanted.
// Pure module, no DOM and no network, so scripts/tests/notfound.test.mjs runs it in Node.
// parseMissing() finds a state (code or name, any case, hyphens, spaces, small typos), the city words, a USDOT or MC
// number and topic words (towing, crashes, CDL schools, ...); suggest() turns that, the state's pages.json and the
// page's own list of national posts and fixed pages into "Did you mean" links, best first.
import { STATE_NAMES } from './states.js';
import { statePagePath, cityPagePath, cityCargoPagePath, rankingPagePath, STATES_HUB } from './paths.js';

/** Edit distance (insert, delete, substitute, swap two neighbours: "georiga" is 1 from "georgia"), stopping early above max. */
export function editDistance(a, b, max = 9) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let pp = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (pp && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], pp[j - 2] + 1);
      if (cur[j] < low) low = cur[j];
    }
    if (low > max) return max + 1;
    pp = prev; prev = cur;
  }
  return prev[b.length];
}

const decode = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
const wordsOf = (s) => decode(String(s || '')).toLowerCase().replace(/\.(s?html?|php|aspx?|jsp)$/, '').split(/[^a-z0-9]+/).filter(Boolean);

// State names as word lists, e.g. NY ['new', 'york'], VI ['u', 's', 'virgin', 'islands'] (also without 'u s').
const NAMES = Object.entries(STATE_NAMES).flatMap(([st, n]) => {
  const w = wordsOf(n);
  return w[0] === 'u' ? [[st, w], [st, w.slice(2)]] : [[st, w]];
}).sort((a, b) => b[1].length - a[1].length);

// Topic words to the list slugs they mean (state lists and national /us/ posts).
const TOPICS = {
  towing: ['towing-companies'], tow: ['towing-companies'], wrecker: ['towing-companies'], wreckers: ['towing-companies'],
  crash: ['truck-crashes'], crashes: ['truck-crashes'], accident: ['truck-crashes'], accidents: ['truck-crashes'], wreck: ['truck-crashes'], wrecks: ['truck-crashes'], collisions: ['truck-crashes'],
  cdl: ['cdl-schools'], school: ['cdl-schools'], schools: ['cdl-schools'], driving: ['cdl-schools'],
  training: ['company-cdl-training', 'cdl-schools'],
  revoked: ['revoked-this-week'], revocation: ['revoked-this-week'], inactive: ['revoked-this-week'], authority: ['revoked-this-week'],
  new: ['new-this-week'], newest: ['new-this-week'], startups: ['new-this-week'],
  safest: ['safest'], safe: ['safest'], best: ['safest'], biggest: ['biggest'], largest: ['biggest'], improved: ['most-improved'],
  hazmat: ['hazmat-safest', 'cargo-hazmat'], hazardous: ['hazmat-safest', 'cargo-hazmat'],
  bus: ['bus-safest', 'cargo-passengers'], buses: ['bus-safest', 'cargo-passengers'], passenger: ['cargo-passengers', 'bus-safest'], passengers: ['cargo-passengers', 'bus-safest'], motorcoach: ['bus-safest'],
  intrastate: ['intrastate-safest', 'intrastate'], miles: ['miles-per-truck'],
  inspection: ['inspection-calendar'], inspections: ['inspection-calendar'], calendar: ['inspection-calendar'], roadcheck: ['inspection-calendar'],
  blitz: ['inspection-calendar'], cvsa: ['inspection-calendar'], safedrive: ['inspection-calendar'],
};
// Cargo words to the cargo slug of city x cargo posts and cargo lists ('cargo-<x>').
const CARGO = { flatbed: 'flatbed', reefer: 'reefer', refrigerated: 'reefer', log: 'log', logs: 'log', logging: 'log', movers: 'movers', moving: 'movers',
  hazmat: 'hazmat', grain: 'grain', bulk: 'dry-bulk', garbage: 'garbage', trash: 'garbage', produce: 'produce', intermodal: 'intermodal', beverages: 'beverages',
  passengers: 'passengers', livestock: 'livestock', cattle: 'livestock', oilfield: 'oilfield', haulers: 'car-haulers', auto: 'car-haulers' };
// Words that name a part of the site, not a place.
const NOISE = new Set(['city', 'cities', 'state', 'states', 'us', 'usa', 'america', 'national', 'trucking', 'truck', 'trucks', 'companies', 'company', 'carrier', 'carriers',
  'fleet', 'fleets', 'list', 'lists', 'ranking', 'rankings', 'page', 'pages', 'index', 'html', 'htm', 'php', 'www', 'the', 'in', 'of', 'and', 'for', 'top', 'blog', 'post',
  'cargo', 'this', 'week', 'live', 'dot', 'usdot', 'mc', 'number', 'q', 'st', 'r', 'search', 'view', 'amp', 'utm', 'source', 'medium', 'campaign', 'fbclid', 'gclid']);
// Same word written two ways in city names (w-sacramento, st-louis, fort-collins).
const SHORT = { saint: 'st', fort: 'ft', mount: 'mt', west: 'w', east: 'e', north: 'n', south: 's', port: 'pt', point: 'pt', lake: 'lk', heights: 'hts' };
const norm = (slug) => slug.split('-').map((w) => SHORT[w] || w).join('-');

/** State codes that are also words: a state only as a whole path part, or at the end of a part under /city/ ("bangor-me"). */
const CODE_WORDS = new Set(['in', 'or', 'me', 'hi', 'ok', 'oh', 'de', 'la', 'al', 'co', 'ma', 'pa', 'id', 'mo', 'ms']);

/**
 * What a missing address names: { st, stHow, dot, mc, topics, cargo, segs: [[word]], cityWords: [[word]], rest: [word] }.
 * st is a code from STATE_NAMES or 'US' for a national address; cityWords are the words left in each path part once
 * the state, topic and site words are gone (a city name, a company name or nothing).
 */
export function parseMissing(pathname = '/', search = '') {
  const q = new URLSearchParams(search);
  const segs = String(pathname).split('/').filter(Boolean).map(wordsOf).filter((w) => w.length);
  const out = { st: null, stHow: null, dot: null, mc: null, topics: [], cargo: null, segs, cityWords: [], rest: [] };
  // A USDOT or MC number: in the query, after the words dot/usdot/mc, or a bare 5 to 8 digit path part.
  const num = (v) => (String(v || '').replace(/\D/g, '').slice(0, 9) || null);
  out.dot = num(q.get('dot') || q.get('usdot'));
  out.mc = num(q.get('mc') || q.get('docket'));
  const flat = segs.flat();
  for (let i = 0; i < flat.length; i++) {
    const w = flat[i], m = /^(usdot|dot|mc|mx|ff)(\d{1,8})$/.exec(w);
    if (m) { if (m[1] === 'mc' || m[1] === 'mx' || m[1] === 'ff') out.mc ||= m[2]; else out.dot ||= m[2]; continue; }
    if (/^\d{1,8}$/.test(w)) {
      const prev = flat[i - 1];
      if (prev === 'mc' || prev === 'docket') out.mc ||= w;
      else if (prev === 'dot' || prev === 'usdot' || prev === 'carrier' || prev === 'company' || w.length >= 5) out.dot ||= w;
    }
  }
  // The state: the query, a whole path part that is a code, a name, a code at the end of a part ("smallville-ga"), a near name.
  const qst = (q.get('st') || q.get('state') || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (qst === 'US' || qst in STATE_NAMES) { out.st = qst; out.stHow = 'query'; }
  const used = new Set(); // "segIndex:wordIndex" taken by the state
  const take = (st, how, keys) => { if (!out.st) { out.st = st; out.stHow = how; } if (out.st === st) for (const k of keys) used.add(k); };
  if (!out.st || out.stHow === 'query') {
    segs.forEach((w, i) => { if (w.length === 1 && w[0].length === 2 && (w[0] === 'us' ? i < 2 : w[0].toUpperCase() in STATE_NAMES)) take(w[0].toUpperCase(), 'code', [`${i}:0`]); });
    segs.forEach((w, i) => {
      for (const [st, nw] of NAMES) for (let j = 0; j + nw.length <= w.length; j++) {
        if (nw.every((x, k) => w[j + k] === x)) take(st, 'name', nw.map((_, k) => `${i}:${j + k}`));
      }
    });
    const inCity = segs[0]?.[0] === 'city';
    segs.forEach((w, i) => { const last = w[w.length - 1]; if (w.length > 1 && last.length === 2 && last !== 'us' && last.toUpperCase() in STATE_NAMES && (inCity || !CODE_WORDS.has(last))) take(last.toUpperCase(), 'code', [`${i}:${w.length - 1}`]); });
    segs.forEach((w, i) => { if (w.length > 1 && w[0].length === 2 && !CODE_WORDS.has(w[0]) && w[0].toUpperCase() in STATE_NAMES) take(w[0].toUpperCase(), 'code', [`${i}:0`]); });
    // A near name: one part (or one word) within 1 or 2 edits of a name written as one word ("georiga", "newyork").
    if (!out.st) {
      let best = null;
      segs.forEach((w, i) => {
        const tries = [[w.join(''), w.map((_, k) => `${i}:${k}`)], ...w.map((x, k) => [x, [`${i}:${k}`]])];
        for (const [s, keys] of tries) {
          if (s.length < 5 || NOISE.has(s)) continue;
          for (const [st, nw] of NAMES) {
            const n = nw.join(''), d = editDistance(s, n, 2);
            if (d <= (n.length >= 8 ? 2 : 1) && (!best || d < best.d)) best = { st, d, keys };
          }
        }
      });
      if (best) take(best.st, 'near', best.keys);
    }
  }
  // Topic and cargo words, then what is left of each part (city or company words).
  // Topic and cargo words stay in cityWords (a city can be called "New Braunfels" or "Log Lane"; matching tries every
  // run of words), but not in rest, the words nothing else explains.
  const topics = new Set();
  const isTopic = (x) => !!(TOPICS[x] || CARGO[x]);
  const note = (x) => { if (TOPICS[x]) TOPICS[x].forEach((t) => topics.add(t)); if (CARGO[x] && !out.cargo) out.cargo = CARGO[x]; };
  segs.forEach((w, i) => {
    const left = [];
    w.forEach((x, k) => {
      if (used.has(`${i}:${k}`) || /^\d+$/.test(x) || NOISE.has(x) || x.length < 2) return;
      note(x);
      left.push(x);
    });
    if (left.length) out.cityWords.push(left);
  });
  for (const k of ['city', 'town', 'q', 'r', 'name']) {
    const w = wordsOf(q.get(k)).filter((x) => !NOISE.has(x));
    if (!w.length) continue;
    if (k === 'r') { const s = w.join('-'); if (TOPICS[s]) TOPICS[s].forEach((t) => topics.add(t)); else { w.forEach(note); topics.add(s); } } else { w.forEach(note); out.cityWords.push(w); }
  }
  if (out.cargo) topics.add(`cargo-${out.cargo}`);
  out.topics = [...topics];
  out.rest = out.cityWords.flat().filter((x) => !isTopic(x));
  return out;
}

/** City slugs closest to the city words: [{ slug, d }] best first (d 0 exact, about 1 per edit; prefixes count as near). */
export function matchCities(cityWords, slugs, max = 5) {
  // Candidates: each part's words (full weight), then every run of up to 4 words inside a part (0.3 more, so
  // "west-sacramento" prefers W Sacramento to Sacramento), then all words together.
  const cands = new Map();
  const put = (c, extra) => { if (!cands.has(c) || cands.get(c) > extra) cands.set(c, extra); };
  for (const w of cityWords) {
    put(w.join('-'), 0);
    for (let i = 0; i < w.length; i++) for (let j = i + 1; j <= Math.min(w.length, i + 4); j++) put(w.slice(i, j).join('-'), 0.3);
  }
  const all = cityWords.flat();
  if (all.length > 1) put(all.join('-'), 0);
  const hits = [];
  for (const slug of slugs) {
    let best = 99;
    const sn = norm(slug), sj = sn.replace(/-/g, ''), rj = slug.replace(/-/g, '');
    for (const [c, extra] of cands) {
      if (c.length < 3) continue;
      const cn = norm(c), cj = cn.replace(/-/g, '');
      if (cn === sn || cj === sj || c.replace(/-/g, '') === rj) { best = Math.min(best, extra); continue; }
      const lim = Math.max(1, Math.floor(Math.min(cj.length, sj.length) / 4));
      const d = Math.min(editDistance(cj, sj, lim), editDistance(c.replace(/-/g, ''), rj, lim));
      if (d <= lim) best = Math.min(best, d + extra);
      // "spring" for "springfield", "atlant" for "atlanta"; a longer typed name that starts with the city ("atlanta-ga-towing")
      if (cj.length >= 4 && sj.startsWith(cj)) best = Math.min(best, 1 + (sj.length - cj.length) / 10 + extra);
      else if (sj.length >= 5 && cj.startsWith(sj)) best = Math.min(best, 1.5 + extra);
    }
    if (best < 99) hits.push({ slug, d: best });
  }
  return hits.sort((a, b) => a.d - b.d || a.slug.length - b.slug.length).slice(0, max);
}

// Short labels for list slugs that have no title on the page (state lists).
const LIST_LABEL = { safest: 'Safest trucking companies', biggest: 'Biggest trucking companies', 'most-improved': 'Most improved fleets', 'hazmat-safest': 'Safest hazmat fleets',
  'bus-safest': 'Safest bus companies', 'intrastate-safest': 'Safest in-state fleets', intrastate: 'In-state fleets', 'miles-per-truck': 'Miles per truck',
  'safest-50-199': 'Safest fleets with 50 to 199 trucks', 'safest-200-plus': 'Safest fleets with 200+ trucks', 'new-this-week': 'New trucking companies this week',
  'revoked-this-week': 'Authority revoked or inactive this week', 'cdl-schools': 'CDL schools', 'truck-crashes': 'Truck crashes', 'company-cdl-training': 'Fleets with their own CDL training',
  'towing-companies': 'Towing companies', 'inspection-calendar': 'Roadside inspection calendar' };
const words = (slug) => slug.replace(/^cargo-/, '').replace(/-/g, ' ');
export const listLabel = (slug) => LIST_LABEL[slug] || `${words(slug)[0].toUpperCase()}${words(slug).slice(1)} carriers`;
const nice = (slug) => slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/**
 * "Did you mean" links, best first, at most max: [{ href, label, kind, why }].
 * g: parseMissing(); ctx: { pages: the guessed state's pages.json (or null), us: [[path, title]] national posts,
 * fixed: [[path, title]] fixed pages, near: { ST: [citySlugs] } cities with a post (for a city with no state) }.
 */
export function suggest(g, ctx = {}, max = 8) {
  const out = [], seen = new Set();
  const add = (score, href, label, kind, why = '') => { if (href && !seen.has(href)) { seen.add(href); out.push({ score, href, label, kind, why }); } };
  const st = g.st && g.st !== 'US' ? g.st : null, name = st && STATE_NAMES[st];
  if (g.dot) add(100, `/carrier/?dot=${g.dot}`, `Open the company with USDOT ${g.dot}`, 'company', 'Its FMCSA record in a pop-up');
  if (g.mc) add(99, `/carrier/?mc=${g.mc}`, `Open the company with MC ${g.mc}`, 'company', 'Its FMCSA record');
  const pages = st && ctx.pages;
  let cityHit = false;
  if (pages) {
    const hits = g.rest.length ? matchCities(g.cityWords, pages.cities || []) : [];
    for (const { slug, d } of hits) {
      const sc = 95 - d * 8;
      if (g.cargo && (pages.cityCargo || []).includes(`${slug}/${g.cargo}`)) add(sc + 1, cityCargoPagePath(st, slug, g.cargo), `${nice(slug)}, ${st}: ${words(`cargo-${g.cargo}`)} carriers`, 'city', d ? 'Closest city name' : 'City post');
      add(sc, cityPagePath(st, slug), `Trucking companies in ${nice(slug)}, ${st}`, 'city', d ? 'Closest city name' : 'City post');
      if (d < 1) cityHit = true;
    }
    for (const t of g.topics) if ((pages.lists || []).includes(t)) add(cityHit ? 88 : 92, rankingPagePath(st, t), `${listLabel(t)} in ${name}`, 'list', 'State post');
    add(g.rest.length && !cityHit ? 90 : 85, pages.hub ? statePagePath(st) : `/state/?st=${st}`, `Trucking companies in ${name}`, 'state',
      g.rest.length && !cityHit ? `No city post matches "${g.rest.join(' ')}" in ${name}; the state page lists every city we cover` : 'State page');
  } else if (st) add(85, `/state/?st=${st}`, `Trucking companies in ${name}`, 'state', 'State view');
  // A city with no state: every city with a post whose name starts with the same letter as one of the words.
  if (!st && g.rest.length && ctx.near) {
    const all = Object.entries(ctx.near).flatMap(([s, list]) => list.map((c) => `${s}/${c}`));
    const bySlug = new Map();
    for (const k of all) { const [s, c] = k.split('/'); (bySlug.get(c) || bySlug.set(c, []).get(c)).push(s); }
    for (const { slug, d } of matchCities(g.cityWords, [...bySlug.keys()], 4)) for (const s of bySlug.get(slug).slice(0, 3)) add(80 - d * 8, cityPagePath(s, slug), `Trucking companies in ${nice(slug)}, ${s}`, 'city', d ? 'Closest city name' : 'City post');
  }
  // National posts by topic, then the fixed pages and national posts whose address is close to the missing one.
  const us = ctx.us || [], fixed = ctx.fixed || [];
  for (const t of g.topics) { const hit = us.find(([p]) => p === rankingPagePath('US', t)); if (hit) add(st ? 70 : 88, hit[0], hit[1], 'us', st ? 'National post' : 'Post'); }
  const missing = g.segs.map((w) => w.join('-')).join('/');
  const flat = g.segs.flat().join('');
  for (const [p, label] of [...fixed, ...us]) {
    const k = p.split('/').filter(Boolean).join('/');
    if (!k) continue;
    const kj = k.replace(/[^a-z0-9]/g, ''), last = kj.length ? k.split('/').pop().replace(/[^a-z0-9]/g, '') : '';
    let d = editDistance(missing.replace(/[^a-z0-9]/g, ''), kj, 3);
    if (last.length >= 4) d = Math.min(d, editDistance(flat, last, 2) + 0.5);
    if (d <= 2.5 && flat.length >= 3) add(87 - d * 6, p, label, p.startsWith('/us/') || p.startsWith('/blog/') ? 'us' : 'page', d ? 'Closest address' : 'Page');
  }
  // Words we could not place (letters only, so random junk gets no search): search company names for them.
  if (!g.dot && !g.mc && !g.st && !out.some((o) => o.score >= 75) && g.rest.length && g.rest.join('').length >= 3 && g.rest.every((w) => /^[a-z]+$/.test(w))) {
    const term = g.rest.join(' ').slice(0, 60);
    add(40, `/search/?q=${encodeURIComponent(term)}`, `Search companies named "${term}"`, 'search', 'Company search');
  }
  if (g.st === 'US') add(60, STATES_HUB, 'Trucking companies by state', 'state', 'All states');
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}
