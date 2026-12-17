// Tests for assets/js/datalayout.js.  Run: node scripts/tests/datalayout.test.mjs [dataDir]
// 1. Every carrier in the given data/ (default ./data) round-trips: decodeCarrier(encodeCarrier(c)) deep-equals c.
// 2. Old-layout meta (no layout: 2) gives today's paths and passes objects through.
// 3. v2 paths, search plans, city and ranking bundles.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as L from '../../assets/js/datalayout.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dataDir = path.resolve(process.argv[2] || path.join(ROOT, 'data'));
const meta = JSON.parse(readFileSync(path.join(dataDir, 'meta.json'), 'utf8'));
let n = 0, bytesOld = 0, bytesNew = 0;
const t0 = Date.now();
if (meta.layout === 2) {
  console.log('data dir is already v2: round-trip skipped (run it on an old-layout data/)');
} else {
  const metaV2 = { ...meta, layout: 2, carrierShards: 8000 };
  for (const f of readdirSync(path.join(dataDir, 'carriers'))) {
    const shard = JSON.parse(readFileSync(path.join(dataDir, 'carriers', f), 'utf8'));
    for (const [dot, c] of Object.entries(shard)) {
      const enc = L.encodeCarrier(c, metaV2);
      const { hasCityPage, ...back } = L.decodeCarrier(JSON.parse(JSON.stringify(enc)), metaV2, dot);
      assert.deepStrictEqual(back, c, `round-trip mismatch for USDOT ${dot}`);
      assert.equal(hasCityPage, !!c.citySlug, `hasCityPage for USDOT ${dot}`);
      const { hasCityPage: h2 } = L.decodeCarrier(L.encodeCarrier({ ...c, noCity: true }, metaV2), metaV2, dot);
      assert.equal(h2, false, `noCity flag for USDOT ${dot}`);
      bytesOld += JSON.stringify(c).length; bytesNew += JSON.stringify(enc).length; n++;
    }
  }
  console.log(`round-trip ok: ${n.toLocaleString()} carriers, ${Math.round(bytesOld / n)} -> ${Math.round(bytesNew / n)} bytes each (${Math.round(100 - 100 * bytesNew / bytesOld)}% smaller), ${Date.now() - t0} ms`);
}

// --- old layout: today's paths, objects pass through
const old = { cargo: meta.cargo };
assert.equal(L.carrierShardPath(2913002, old), 'data/carriers/002.json');
assert.equal(L.carrierShardPath(21800, null), 'data/carriers/800.json');
const obj = { dot: 1, name: 'X' };
assert.equal(L.decodeCarrier(obj, old, 1), obj);
assert.deepEqual(L.searchPlan('Werner Enterprises', null).files, ['data/search/w.json']);
assert.deepEqual(L.searchPlan('123 Trucking', undefined).files, ['data/search/0.json']);
assert.deepEqual(L.searchRow([1, 'A', '', 'ATLANTA', 5]), { dot: 1, name: 'A', dba: '', city: 'ATLANTA', st: null, pu: 5 });
assert.equal(L.cityFilePath('GA', { slug: 'atlanta' }), 'data/cities/GA/atlanta.json');
assert.equal(L.cityFromFile({ summary: {}, name: 'ATLANTA' }, 'atlanta').name, 'ATLANTA');
assert.equal(L.rankingPath('GA', 'cargo-reefer', { rankings: [{ slug: 'cargo-reefer' }] }), 'data/rankings/GA/cargo-reefer.json');
assert.equal(L.rankingFromFile({ rows: [], slug: 'safest' }, 'safest').slug, 'safest');

// --- v2
const v2 = { layout: 2, carrierShards: 5000, cargo: meta.cargo };
assert.equal(L.carrierShardPath(2913002, v2), 'data/carriers/3002.json');
assert.equal(L.carrierShardPath(21800, v2), 'data/carriers/1800.json');
assert.equal(L.carrierShardPath(5, v2), 'data/carriers/0005.json');
// files: [name, first key]; 'b' spans r0001-r0004, 'john' spans r0006-r0009
const index = { v: 2, top: 'top', files: [['r0000', ''], ['r0001', 'b'], ['r0002', 'b and h'], ['r0003', 'b and j'], ['r0004', 'b e'], ['r0005', 'jo'],
  ['r0006', 'john'], ['r0007', 'john b'], ['r0008', 'john m'], ['r0009', 'john s'], ['r0010', 'k'], ['r0011', 'w']] };
const plan = (q) => L.searchPlan(q, index);
assert.deepEqual(plan('Werner Enterprises'), { files: ['data/search/r0011.json'], partial: false, prefix: 'werner' });
assert.deepEqual(plan('kelly'), { files: ['data/search/r0010.json'], partial: false, prefix: 'kelly' });
assert.deepEqual(plan('B&H heavy haul'), { files: ['data/search/r0001.json', 'data/search/r0002.json'], partial: false, prefix: 'b and h' });
assert.deepEqual(plan('john smith'), { files: ['data/search/r0009.json'], partial: false, prefix: 'john smith' });
assert.deepEqual(plan('john m'), { files: ['data/search/r0007.json', 'data/search/r0008.json'], partial: false, prefix: 'john m' });
assert.deepEqual(plan('john'), { files: ['data/search/r0005.json', 'data/search/top.json'], partial: true, prefix: 'john' });
assert.deepEqual(plan('b'), { files: ['data/search/top.json'], partial: true, prefix: 'b' });
// With a quick list, partial plans of any length use it and never top.json.
{
  const q = { ...index, quick: 'top-s' };
  assert.deepEqual(L.searchPlan('john', q), { files: ['data/search/r0005.json', 'data/search/top-s.json'], partial: true, prefix: 'john' });
  assert.deepEqual(L.searchPlan('b', q), { files: ['data/search/top-s.json'], partial: true, prefix: 'b' });
}
assert.deepEqual(plan('johnny'), { files: ['data/search/r0009.json'], partial: false, prefix: 'johnny' });
assert.deepEqual(plan('  '), { files: [], partial: false, prefix: '' });
assert.deepEqual(L.searchRow([1, 'A', '', 'AUSTIN', 'TX', null]), { dot: 1, name: 'A', dba: '', city: 'AUSTIN', st: 'TX', pu: null });
assert.equal(L.cityFilePath('VT', { slug: 'barre', file: '_b0' }), 'data/cities/VT/_b0.json');
assert.equal(L.cityFromFile({ st: 'VT', cities: { barre: { name: 'BARRE', summary: {} } } }, 'barre').name, 'BARRE');
assert.equal(L.cityFromFile({ st: 'VT', cities: {} }, 'nope'), null);
assert.equal(L.rankingPath('CA', 'cargo-reefer', { rankings: [{ slug: 'cargo-reefer', file: 'cargo' }] }), 'data/rankings/CA/cargo.json');
assert.equal(L.rankingFromFile({ lists: { 'cargo-reefer': { slug: 'cargo-reefer', rows: [] } } }, 'cargo-reefer').slug, 'cargo-reefer');
// Ranking first views (_l, since 2026-12-16): first rows + `listed` + `more`, rest of the rows in an `items` bundle.
const lead = L.rankingFromFile({ st: 'GA', lists: { safest: { slug: 'safest', rows: [[1], [2]], listed: 3, more: '_r0' } } }, 'safest');
assert.equal(L.rankingMorePath('GA', lead), 'data/rankings/GA/_r0.json');
assert.deepEqual(L.moreRows({ st: 'GA', items: { safest: [[3]] } }, 'safest'), [[3]]);
assert.equal(L.rankingMorePath('GA', { slug: 'x', rows: [] }), null);
assert.equal(L.slugify('  SOUTH  FULTON '), 'south-fulton');
// The codec half pages load alone (carriercodec.js) decodes with the same slug rule as the paths half.
const CC = await import('../../assets/js/carriercodec.js');
assert.equal(CC.decodeCarrier(['X', 0, '  SOUTH  FULTON ', 'GA'], { cargo: [] }, 1).citySlug, 'south-fulton');
assert.equal(L.decodeCarrier, CC.decodeCarrier);
assert.equal(L.normKey('B&H Heavy-Haul, LLC'), 'b and h heavy haul llc');
console.log('path and search tests ok');

// ---- v2 state head, packed + hashed city bundles, cargo bundles, compact search index, MC/carrier counts
{
  const head = { st: 'CA', cityCount: 3, cityOwn: [], cityPacked: { 'los-angeles': 4 }, cityBundles: 31, cities: [] };
  assert.equal(L.stateIsHead(head), true);
  assert.equal(L.stateIsHead({ cities: [] }), false);
  assert.equal(L.cityFilePath('CA', 'los-angeles', head), 'data/cities/CA/_p4.json');
  assert.equal(L.cityFilePath('CA', 'barstow', head), `data/cities/CA/_b${L.cityHash('barstow') % 31}.json`);
  assert.equal(L.cityFilePath('CA', 'barstow', { cities: [] }), 'data/cities/CA/barstow.json'); // old state file
  assert.equal(L.cityHash('atlanta'), L.cityHash('atlanta'));
  assert.notEqual(L.cityHash('atlanta'), L.cityHash('atlantb'));
  assert.equal(L.stateCitiesPath('CA'), 'data/states/CA-cities.json');
  assert.equal(L.stateCategoriesPath('CA'), 'data/states/CA-categories.json');
  assert.equal(L.stateDaysPath('CA'), 'data/states/CA-days.json');
  const city = { slug: 'x', cargoFile: '_c2', biggest: [], cargo: [{ slug: 'reefer', carriers: 30 }] };
  assert.equal(L.cityCargoPath('CA', city), 'data/cities/CA/_c2.json');
  assert.equal(L.cityCargoPath('CA', { cargo: [] }), null);
  const merged = L.cityWithCargo(city, { cities: { x: { rows: [[1]], idx: { reefer: [0] } } } });
  assert.deepEqual(merged.cargoRows, [[1]]);
  assert.deepEqual(merged.cargo[0].idx, [0]);
  assert.equal(L.rankingPath('CA', 'safest', { rankings: [{ slug: 'safest', file: '_r0' }] }), 'data/rankings/CA/_r0.json');
  assert.equal(L.rankingMorePath('CA', { rows: [] }), null);
  // compact index: same plans as the [name, key] form
  const long = { v: 2, top: 'top', files: [['r0000', ''], ['r0001', 'b and'], ['r0002', 'b and j'], ['r0003', 'c']] };
  const compact = { v: 2, top: 'top', name: 'r', digits: 4, files: ['', 'b and', 'b and j', 'c'] };
  for (const q of ['b&h', 'b and j', 'c', 'zz', 'a']) assert.deepEqual(L.searchPlan(q, compact), L.searchPlan(q, long), q);
  assert.equal(L.mcShardPath(123456, null), 'data/mc/56.json');
  assert.equal(L.mcShardPath(123456, { layout: 2, carrierShards: 3300, mcShards: 26 }), `data/mc/${String(123456 % 26).padStart(2, '0')}.json`);
  assert.equal(L.mcShardPath(123456, { layout: 2, carrierShards: 3300, mcShards: 130 }), `data/mc/${String(123456 % 130).padStart(3, '0')}.json`);
  assert.equal(L.carrierShardPath(4000123, { layout: 2, carrierShards: 3317 }), `data/carriers/${String(4000123 % 3317).padStart(4, '0')}.json`);
  console.log('v2 layout path tests ok');
}

// ---- two-level search index (searchPlanTree): the same plans as the flat index, for any group size
{
  const treeOf = (keys, group, extra = {}) => {
    const groups = [], parts = [];
    for (let g = 0; g * group < keys.length; g++) { groups.push(keys[g * group]); parts.push(keys.slice(g * group, (g + 1) * group)); }
    let read = new Set(); // distinct group files per plan (the page's getJSON cache serves repeats)
    return { tree: { v: 3, name: 'r', digits: 4, group, files: keys.length, groups, ...extra }, load: async (g) => { read.add(g); return parts[g]; }, reset: () => { read = new Set(); }, reads: () => read.size };
  };
  const check = async (keys, queries, extra = {}) => {
    const flat = { v: 2, name: 'r', digits: 4, files: keys, ...extra };
    for (const group of [1, 2, 3, 5, 64]) {
      const t = treeOf(keys, group, extra);
      for (const q of queries) {
        t.reset();
        assert.deepEqual(await L.searchPlanTree(q, t.tree, t.load), L.searchPlan(q, flat), `${q} (group ${group})`);
        assert.ok(t.reads() <= 2, `${q} (group ${group}) reads at most 2 group files`);
      }
    }
  };
  const small = index.files.map((x) => x[1]);
  await check(small, ['Werner Enterprises', 'kelly', 'B&H heavy haul', 'john smith', 'john m', 'john', 'b', 'johnny', '  ', 'a', 'zz', '0', 'b and', 'jo', 'k']);
  await check(small, ['john', 'b'], { quick: 'top-s' });
  // A bigger random index: sorted distinct keys of letters, digits and spaces.
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789 ';
  const word = (n) => Array.from({ length: n }, () => chars[Math.floor(rnd() * (rnd() < 0.5 ? 6 : chars.length))]).join('').trim();
  const keys = ['', ...[...new Set(Array.from({ length: 900 }, () => word(1 + Math.floor(rnd() * 9))))].filter(Boolean).sort()];
  const queries = Array.from({ length: 300 }, () => `${word(1 + Math.floor(rnd() * 5))} ${rnd() < 0.4 ? word(1 + Math.floor(rnd() * 4)) : ''}`);
  await check(keys, queries, { quick: 'top-s' });
  assert.equal(L.searchTreePath({ search: { index: 'data/search/index.json', tree: 'data/search/ix.json' } }), 'data/search/ix.json');
  assert.equal(L.searchTreePath({ search: { index: 'data/search/index.json' } }), null);
  assert.equal(L.searchGroupPath(12), 'data/search/ix/12.json');
  console.log('two-level search index tests ok');
}
