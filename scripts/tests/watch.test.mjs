#!/usr/bin/env node
// Broker watchlist (since 2026-12-18): the snapshot (assets/js/saved-store.js snapOf), the change list
// (assets/js/watch.js diffSnaps), the grouped file plan, the list cap, export and import.
// Usage: node scripts/tests/watch.test.mjs
import assert from 'node:assert/strict';

// A tiny localStorage for the store.
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const store = await import('../../assets/js/saved-store.js');
const { diffSnaps, planFiles, pool, span, day } = await import('../../assets/js/watch.js');
const { snapOf, toggleSaved, getSaved, getWatch, isFull, importData, exportData, clearSaved, removeSaved, MAX } = store;

const meta = (d) => ({ builtAt: `${d}T08:00:00.000Z`, national: { vehicleOosRate: 0.2295, driverOosRate: 0.0628 }, layout: 2, carrierShards: 6809, insShards: 833 });
const motus = (docket, status = 'Active', extra = {}) => ({ docket, src: 'motus', carrier: status === 'Active' ? 'A' : 'I', ops: [{ type: 'Common Property', status }], bipdReq: 750000, bipdFile: 1000000, bondReq: false, bondFile: false, ...extra });
const carrier = (p = {}) => ({
  dot: 1234567, name: 'ACME FREIGHT LLC', dba: null, city: 'ATLANTA', st: 'GA', pu: 40, drv: 42, rating: 'S', ratingDate: '20210301',
  insp: { n: 60, di: 40, do: 2, vi: 30, vo: 4, last: 20261101 }, oos: null, auth: [motus('MC1234567')], ...p,
});

// ---------------------------------------------------------------- snapshot
const s0 = snapOf(carrier(), meta('2026-12-11'), { since: '20190303' });
assert.deepEqual(s0, { d: 20261211, n: 'ACME FREIGHT LLC', st: 'GA', a: 1, k: 'MC1234567', o: 0, r: 'S', rd: 20210301, b: 1, n2: 60, l: 20261101, vi: 30, vo: 4, di: 40, do: 2, pu: 40, i: 1, g: 20190303 });
assert.deepEqual(snapOf(null, meta('2026-12-18')), { d: 20261218, x: 1 }, 'not in our data');
assert.equal(snapOf(carrier({ auth: [] }), meta('2026-12-18')).i, undefined, 'no authority: insurance not followed');
assert.equal(JSON.stringify(s0).length < 260, true, 'a snapshot stays small');

// ---------------------------------------------------------------- changes
const later = (p, grant) => snapOf(carrier(p), meta('2026-12-18'), grant);
const texts = (b) => diffSnaps(s0, b).map((c) => c.t);
assert.deepEqual(texts(later({}, { since: '20190303' })), [], 'nothing changed');
assert.deepEqual(diffSnaps(s0, s0), []);
assert.deepEqual(texts(later({ auth: [motus('MC1234567', 'Inactive', { bipdFile: 0 })] }, undefined)), ['Operating authority no longer active']);
assert.deepEqual(texts(later({ auth: [motus('MC1234567', 'Active', { bipdFile: 0 })] }, { since: '20190303' })), ['Insurance no longer on file for its active authority']);
assert.deepEqual(texts(later({ oos: { date: '20261210', reason: 'Imminent hazard' }, rating: 'S' }, { since: '20190303' })).slice(0, 1), ['New out-of-service order dated Dec 10, 2026']);
assert.deepEqual(texts(later({ rating: 'C', ratingDate: '20261205' }, { since: '20190303' })), ['Safety rating changed from Satisfactory to Conditional (rated Dec 5, 2026)']);
assert.deepEqual(texts(later({ rating: 'U', ratingDate: '20261205' }, { since: '20190303' })), ['Safety rating changed from Satisfactory to Unsatisfactory (rated Dec 5, 2026)', 'No longer meets the safety badge rule']);
assert.deepEqual(texts(later({ insp: { n: 61, di: 40, do: 2, vi: 31, vo: 4, last: 20261119 } }, { since: '20190303' })), ['New roadside inspection Nov 19, 2026']);
assert.deepEqual(texts(later({ insp: { n: 63, di: 40, do: 2, vi: 33, vo: 4, last: 20261119 } }, { since: '20190303' })), ['3 new roadside inspections, latest Nov 19, 2026']);
assert.deepEqual(texts(later({ insp: { n: 70, di: 40, do: 2, vi: 40, vo: 12, last: 20261119 } }, { since: '20190303' })), [
  'No longer meets the safety badge rule', '10 new roadside inspections, latest Nov 19, 2026', 'Out-of-service rate rose from 13.3% to 30.0% (vehicle)']);
assert.deepEqual(texts(later({ insp: { n: 60, di: 40, do: 2, vi: 30, vo: 5, last: 20261101 } }, { since: '20190303' })), [], 'a 3.3 point move is left out');
assert.deepEqual(texts(later({ pu: 12, drv: 12 }, { since: '20190303' })), ['Trucks (self-reported) went from 40 to 12']);
assert.deepEqual(texts(later({ rating: null, ratingDate: null }, { since: '20190303' })), ['Safety rating no longer in our data (was Satisfactory)']);
assert.deepEqual(texts(later({ pu: 1500, drv: 1600 }, { since: '20190303' })), ['Trucks (self-reported) went from 40 to 1,500']);
assert.deepEqual(texts(later({ pu: 38 }, { since: '20190303' })), [], 'small fleet moves are left out');
assert.deepEqual(texts(later({}, { since: '20261120', reinstated: true })), ['Authority reinstated Nov 20, 2026']);
assert.deepEqual(texts(later({}, undefined)), [], 'grant date unknown now: not compared');
assert.deepEqual(texts(later({ auth: [motus('MC1234567', 'Active', { susp: { served: '20261201', effective: '20261231' } })] }, { since: '20190303' })),
  ['FMCSA served a suspension notice: the authority is to be suspended on Dec 31, 2026']);
assert.deepEqual(texts(later({ auth: [motus('MC1234567'), motus('MC7654321')] }, { since: '20190303' })), ['New active authority: MC7654321']);
assert.deepEqual(diffSnaps(s0, snapOf(null, meta('2026-12-18'))).map((c) => c.t), ['No longer in our data as of Dec 18, 2026 (the company may have become inactive)']);
assert.deepEqual(diffSnaps(snapOf(null, meta('2026-12-11')), s0).map((c) => c.t), ['Back in our data as of Dec 11, 2026']);
assert.deepEqual(diffSnaps(undefined, s0), [], 'no seen snapshot: no changes');
// Wording: facts only.
const all = [later({ auth: [] }), later({ oos: { date: '20261210' }, rating: 'U', ratingDate: '20261205', pu: 2 })].flatMap((b) => texts(b)).join(' ');
assert.equal(/fraud|scam|unsafe|danger|lost|don't use|avoid/i.test(all), false, 'no verdict words');
assert.equal(/[–—]/.test(all), false, 'no dashes');
assert.equal(day(20261119), 'Nov 19, 2026');
assert.deepEqual(span([s0, later({}), undefined]), { from: 20261211, to: 20261218 });

// ---------------------------------------------------------------- grouped files
const m = meta('2026-12-18');
const plan = planFiles([1, 6810, 834, 2], m, { 2: { a: 0 } });
assert.deepEqual(plan.carriers, ['data/carriers/0001.json', 'data/carriers/0834.json', 'data/carriers/0002.json'], 'companies in one file read it once');
assert.deepEqual(plan.insurance, ['data/insurance/001.json', 'data/insurance/146.json'], 'insurance only for companies with (or not yet known) authority');
let peak = 0, live = 0;
const res = await pool([...Array(20).keys()], 4, async (i) => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 2)); live--; return i * 2; });
assert.equal(peak, 4, 'at most 4 at a time');
assert.deepEqual(res, [...Array(20).keys()].map((i) => i * 2));

// ---------------------------------------------------------------- store: add, cap, remove, export, import
clearSaved();
assert.equal(toggleSaved(11, s0), true);
assert.deepEqual(getWatch().s[11], s0, 'seen snapshot stored on add');
assert.deepEqual(getWatch().c[11], s0, 'current snapshot stored on add');
assert.equal(toggleSaved(11), false, 'second tap removes');
assert.equal(getWatch().s[11], undefined, 'snapshots dropped with the company');
for (let d = 1; d <= MAX; d++) toggleSaved(d);
assert.equal(getSaved().length, MAX);
assert.equal(isFull(), true);
assert.equal(toggleSaved(99999), false, 'a full list adds nothing');
assert.equal(getSaved().includes(99999), false);
removeSaved(5);
assert.equal(isFull(), false);
assert.equal(toggleSaved(5, s0), true, 'room again after a remove');
const file = JSON.parse(JSON.stringify(exportData(new Date('2026-12-18T12:00:00Z'))));
assert.equal(file.kind, 'dotdecoded-watchlist');
assert.equal(file.exported, '2026-12-18');
assert.equal(file.dots.length, MAX);
assert.deepEqual(file.seen[5], s0);
clearSaved();
assert.deepEqual(getSaved(), []);
assert.deepEqual(importData(file), { added: MAX, already: 0, over: 0 });
assert.deepEqual(getWatch().s[5], s0, 'snapshots come back with the file');
assert.deepEqual(importData({ kind: 'dotdecoded-watchlist', dots: [5, 123456789, 'x', -3] }), { added: 0, already: 1, over: 1 }, 'bad numbers dropped, cap kept');
assert.equal(importData({ hello: 1 }), null, 'not a watchlist');
clearSaved();
importData({ kind: 'dotdecoded-watchlist', dots: [7, 8], seen: { 7: { ...s0, junk: 'x'.repeat(5000), n: 'y'.repeat(500), pu: 'many' }, 8: [1] }, current: { 7: 'not a snapshot' } });
assert.deepEqual(Object.keys(getWatch().s[7]).filter((k) => !(k in s0)), [], 'an imported snapshot keeps only snapOf fields');
assert.equal(getWatch().s[7].n.length, 80, 'imported text is cut to its stored length');
assert.equal(getWatch().s[7].pu, undefined, 'a non-number count is dropped');
assert.equal(getWatch().s[8], undefined, 'an array is not a snapshot');
assert.equal(getWatch().c[7], undefined, 'a string is not a snapshot');
clearSaved();
assert.deepEqual(importData([3, 3, 4]), { added: 2, already: 0, over: 0 }, 'a plain list of numbers works too');
console.log('watch: ok');
