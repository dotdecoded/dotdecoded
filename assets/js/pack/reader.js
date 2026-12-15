// SPIKE (not wired into the site): read carrier records and search rows from packed files with HTTP Range.
// Pack layout (built by the spike packer): <name>-<n>.bin = gzip blocks back to back;
// <name>.idx.json = top index (first key of each segment); <name>.idx.<n>.json = segment of up to 128 blocks.
// Same return shapes as core.js: getCarrier(dot) -> record | null; searchNames(q, limit) -> [[dot, name, dba, city, pu], ...].

let BASE = 'data/packs/';
export function configure({ base } = {}) { if (base) BASE = base.endsWith('/') ? base : `${base}/`; }

export class RangeUnsupported extends Error {}
export const stats = { requests: 0, bytes: 0, aborted: 0 };

const memo = new Map();
const once = (k, fn) => { if (!memo.has(k)) memo.set(k, fn().catch((e) => { memo.delete(k); throw e; })); return memo.get(k); };
const json = async (url) => { stats.requests++; const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); const t = await r.text(); stats.bytes += t.length; return JSON.parse(t); };

/** Fetch exactly [offset, offset + length) of a file. A server that ignores Range (200) is cut off at once. */
export async function fetchRange(url, offset, length) {
  const ctrl = new AbortController();
  stats.requests++;
  const res = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, signal: ctrl.signal });
  if (res.status !== 206) {
    ctrl.abort(); stats.aborted++;
    throw new RangeUnsupported(`${url}: server answered ${res.status} to a Range request; aborted instead of downloading the whole file`);
  }
  const cr = /^bytes (\d+)-(\d+)\//.exec(res.headers.get('Content-Range') || '');
  if (!cr || Number(cr[1]) !== offset || Number(cr[2]) !== offset + length - 1) {
    ctrl.abort(); stats.aborted++;
    throw new RangeUnsupported(`${url}: unexpected Content-Range ${res.headers.get('Content-Range')}`);
  }
  const buf = await res.arrayBuffer();
  stats.bytes += buf.byteLength;
  if (buf.byteLength !== length) throw new RangeUnsupported(`${url}: got ${buf.byteLength} bytes, expected ${length}`);
  return buf;
}

/** gzip -> text. DecompressionStream: Chrome/Edge 80+, Safari 16.4+, Firefox 113+. */
let inflateImpl = null;
export function setInflate(fn) { inflateImpl = fn; } // fallback hook, e.g. fflate's gunzipSync, loaded only if needed
export async function inflate(buf) {
  if (typeof DecompressionStream === 'function') {
    return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  if (inflateImpl) return inflateImpl(buf);
  throw new Error('This browser cannot unpack the data (no DecompressionStream). Please update your browser.');
}

// ---------------------------------------------------------------- index
const top = (name) => once(`top:${name}`, () => json(`${BASE}${name}.idx.json`));
const segment = (name, n) => once(`seg:${name}:${n}`, async () => {
  const s = await json(`${BASE}${name}.idx.${n}.json`);
  const t = await top(name);
  // decode: absolute first keys, pack and offset per block
  let k = 0, off = s.o;
  const blocks = s.k.map((kk, j) => {
    k = t.numeric ? (j ? k + kk : kk) : kk;
    const pack = typeof s.p === 'number' ? s.p : s.p[j];
    const o = s.po ? s.po[j] : off;
    off = o + s.l[j];
    return { key: k, pack, offset: o, length: s.l[j] };
  });
  return blocks;
});
/**
 * Index of the last element with arr[i] <= key (strict: arr[i] < key), or -1.
 * Carrier keys are unique, so the block holding `key` is the last one starting at or before it.
 * Search keys repeat (hundreds of "atlanta" entries can span several blocks), so the first block that can
 * hold `key` is the last one starting strictly before it.
 */
function floor(arr, key, get = (x) => x, strict = false) {
  let lo = 0, hi = arr.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; const v = get(arr[mid]); if (strict ? v < key : v <= key) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}

/** All blocks that can hold keys in [lo, hi], in order, capped at max. */
async function blocksFor(name, lo, hi, max = Infinity) {
  const t = await top(name);
  const strict = !t.numeric;
  let n = Math.max(0, floor(t.seg, lo, undefined, strict));
  const out = [];
  for (; n < t.seg.length && out.length < max; n++) {
    if (out.length && t.seg[n] > hi) break;
    const blocks = await segment(name, n);
    const start = out.length ? 0 : Math.max(0, floor(blocks, lo, (b) => b.key, strict));
    for (let j = start; j < blocks.length && out.length < max; j++) {
      if (out.length && blocks[j].key > hi) return out;
      out.push(blocks[j]);
    }
  }
  return out;
}

const blockCache = new Map(); // tiny LRU of decoded blocks
async function readBlocks(name, blocks) {
  const t = await top(name);
  const want = blocks.filter((b) => !blockCache.has(`${name}:${b.pack}:${b.offset}`));
  // coalesce neighbours in the same pack into one Range request
  const runs = [];
  for (const b of want) {
    const last = runs[runs.length - 1];
    if (last && last.pack === b.pack && last.end === b.offset) { last.blocks.push(b); last.end += b.length; }
    else runs.push({ pack: b.pack, start: b.offset, end: b.offset + b.length, blocks: [b] });
  }
  await Promise.all(runs.map(async (r) => {
    const buf = await fetchRange(`${BASE}${t.packs[r.pack]}`, r.start, r.end - r.start);
    await Promise.all(r.blocks.map(async (b) => {
      const text = await inflate(buf.slice(b.offset - r.start, b.offset - r.start + b.length));
      blockCache.set(`${name}:${b.pack}:${b.offset}`, JSON.parse(text));
      if (blockCache.size > 48) blockCache.delete(blockCache.keys().next().value);
    }));
  }));
  return blocks.map((b) => blockCache.get(`${name}:${b.pack}:${b.offset}`));
}

// ---------------------------------------------------------------- public API (same shapes as core.js)
export async function getCarrier(dot) {
  dot = Number(dot);
  if (!Number.isInteger(dot) || dot <= 0) return null;
  const [b] = await blocksFor('carriers', dot, dot, 1);
  if (!b || b.key > dot) return null;
  const [block] = await readBlocks('carriers', [b]);
  return block[dot] || null;
}

const norm = (s) => (s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
export const SEARCH_MAX_BLOCKS = 4;
const FILLER = new Set(['and', 'the', 'llc', 'inc', 'ltd', 'corp', 'company', 'co']);

/**
 * mode 'words' (default): every word of a name or DBA is a key, so "haul" finds "B&H HEAVY HAUL".
 * mode 'names': keys are whole names/DBAs, like today's letter shards narrowed to the first word.
 * Scoring as core.js: exact name/DBA 0, starts with query 1, other match 2; then bigger fleets first.
 */
export async function searchNames(q, limit = 60, { mode = 'words', maxBlocks = SEARCH_MAX_BLOCKS } = {}) {
  const nq = norm(q);
  if (!nq) return [];
  const tokens = nq.split(' ');
  // Range key. words mode: the first token of 3+ letters that isn't filler (the name usually starts with it),
  // else the longest. Queries with no such token ("b&h", "tr") use the names pack with the whole query as prefix.
  const real = tokens.filter((x) => x.length >= 3 && !FILLER.has(x));
  if (mode === 'words' && !real.length) mode = 'names';
  const name = mode === 'words' ? 'words' : 'names';
  let t = mode === 'words' ? real[0] : nq;
  let blocks = await blocksFor(name, t, `${t}\uffff`, maxBlocks + 1);
  // several real words: use the one whose entries span the fewest blocks (index segments only, no data)
  for (const x of mode === 'words' ? real.slice(1) : []) {
    const b = await blocksFor(name, x, `${x}\uffff`, maxBlocks + 1);
    if (b.length < blocks.length) { t = x; blocks = b; }
  }
  blocks = blocks.slice(0, maxBlocks);
  const data = await readBlocks(name, blocks);
  const seen = new Set(), scored = [];
  for (const entries of data) for (const [key, r] of entries) {
    if (!key.startsWith(t) || seen.has(r[0])) continue;
    const n = norm(r[1]), d = norm(r[2]), hay = `${n} ${d}`;
    if (!tokens.every((x) => hay.includes(x))) continue;
    seen.add(r[0]);
    scored.push([n === nq || d === nq ? 0 : n.startsWith(nq) || d.startsWith(nq) ? 1 : 2, r]);
  }
  scored.sort((a, b) => a[0] - b[0] || b[1][4] - a[1][4]);
  return scored.slice(0, limit).map((s) => s[1]);
}
