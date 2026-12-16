// Tests for scripts/categories.mjs (trucking by category on home and /states/). No network.
// Checks the self-reported size rule, category membership, merge and median, and that the two ways of
// building the block agree: build-data's (carrier objects, per place, then merged) and build-pages'
// fallback (the packed carrier shards of an older release).
// Run: node scripts/tests/categories.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { countable, categoriesOf, newCategories, addCarrier, packCategories, mergeCategories, categoriesFromShards, medianTrucks, catRow, CAT_COLS } from '../categories.mjs';
import { encodeCarrier, CARRIER_FIELDS } from '../../assets/js/datalayout.js';

// The size rule: the plausibleSize rule for trucks, the same for drivers, and big fleets need an inspection.
assert.equal(countable(1, 1, 0), true);
assert.equal(countable(2099979, 2, 0), false);   // trucks far over drivers
assert.equal(countable(99, 1, 0), true);         // under 100: kept
assert.equal(countable(150, 5, 10), false);      // 150 > 20 x 5
assert.equal(countable(2, 199998, 0), false);    // drivers far over trucks
assert.equal(countable(1500, 1400, 0), false);   // 1,000+ never inspected
assert.equal(countable(1500, 1400, 3), true);
assert.equal(countable(0, 0, 0), true);

// Membership: cargo slugs, then operation and class.
assert.deepEqual(categoriesOf({ op: 'A', cls: 'AUTHORIZED FOR HIRE;PRIVATE PROPERTY', cargo: ['reefer'] }), ['reefer', 'interstate', 'for-hire', 'private']);
assert.deepEqual(categoriesOf({ op: 'C', cls: 'EXEMPT FOR HIRE', cargo: [] }), ['intrastate', 'for-hire']);
assert.deepEqual(categoriesOf({ op: 'B', cls: 'PRIVATE PASSENGER, BUSINESS', cargo: ['passengers'] }), ['passengers', 'intrastate', 'private']);
assert.deepEqual(categoriesOf({ op: null, cls: 'OTHER-FARM', cargo: [] }), []);

// Synthetic carriers in two places, as build-data's carrier records.
// The cargo list as meta.json carries it (build-data's CARGO; importing build-data.mjs would start a build).
const cargo = ['general-freight', 'reefer', 'hazmat', 'dump', 'livestock', 'passengers'].map((slug) => ({ slug, label: slug, fields: [], hazmat: slug === 'hazmat' }));
const insp = (di, d, vi, v) => ({ n: di + vi, clean: 0, di, do: d, vi, vo: v, viol: 0, last: null, r: [0, 0, 0, 0], p: [0, 0, 0, 0], m: Array.from({ length: 24 }, () => [0, 0]) });
const rec = (dot, st, o) => ({ dot, name: `C${dot}`, dba: null, city: 'X', citySlug: 'x', st, op: 'A', cls: 'AUTHORIZED FOR HIRE', org: null, hm: false, pu: 1, drv: 1, cdl: 0,
  mcs150: null, miles: null, milesYear: null, added: null, rating: null, ratingDate: null, cargo: [], insp: null, crash: null, auth: [], oos: null, trend: { dir: 'none' }, ...o });
const places = {
  GA: [rec(1, 'GA', { cargo: ['general-freight', 'hazmat'], hm: true, pu: 3, drv: 4, insp: insp(10, 1, 8, 2) }),
    rec(2, 'GA', { cargo: ['general-freight'], pu: 1099986, drv: 0 }),
    rec(3, 'GA', { op: 'C', cls: 'PRIVATE PROPERTY', cargo: ['dump'], pu: 12, drv: 12, insp: insp(4, 0, 4, 1) })],
  VT: [rec(4, 'VT', { cargo: ['passengers'], pu: 2, drv: 3, cls: 'PRIVATE PASSENGER, NON-BUSINESS' }),
    rec(5, 'VT', { cargo: ['general-freight', 'reefer'], pu: 1, drv: 1, insp: insp(2, 0, 2, 0) })],
};
const perPlace = Object.values(places).map((list) => { const a = newCategories(cargo); for (const c of list) addCarrier(a, c); return packCategories(a); });
const merged = mergeCategories(perPlace);
const all = catRow(merged.rows.all);
assert.equal(all.carriers, 5);
assert.equal(all.counted, 4);                     // USDOT 2 left out of the size sums
assert.equal(all.trucks, 3 + 12 + 2 + 1);
assert.equal(all.drivers, 4 + 12 + 3 + 1);
assert.equal(all.filed, 3 + 1099986 + 12 + 2 + 1);
assert.deepEqual([all.vi, all.vo, all.di, all.do], [14, 3, 16, 1]);
assert.equal(catRow(merged.rows['general-freight']).carriers, 3);
assert.equal(catRow(merged.rows['general-freight']).counted, 2);
assert.equal(catRow(merged.rows.intrastate).carriers, 1);
assert.equal(catRow(merged.rows.private).carriers, 2);
assert.equal(merged.rows.livestock, undefined);   // empty categories are left out
assert.equal(medianTrucks(merged.rows.all), 2);   // counted fleets 1, 2, 3, 12
assert.equal(medianTrucks(merged.rows.dump), '11+');
assert.equal(merged.cols.length, CAT_COLS.length);
assert.throws(() => mergeCategories([{ cols: ['x'], rows: {} }]));

// The shard fallback gives the same block as the per-place build.
const dir = mkdtempSync(path.join(tmpdir(), 'cat-'));
try {
  const meta = { layout: 2, carrierShards: 2, cargo };
  const shards = [{}, {}];
  for (const c of Object.values(places).flat()) shards[c.dot % 2][c.dot] = encodeCarrier(c, meta);
  shards.forEach((s, i) => writeFileSync(path.join(dir, `${i}.json`), JSON.stringify(s)));
  const fromShards = await categoriesFromShards(dir, cargo, CARRIER_FIELDS);
  for (const id of new Set([...Object.keys(merged.rows), ...Object.keys(fromShards.rows)])) assert.deepEqual(fromShards.rows[id], merged.rows[id], id);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('categories: all tests passed');
