// Tests for scripts/stage-lib.mjs (windows, deadlines, done parts, hand-out). Run: node scripts/tests/stage-lib.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../stage-lib.mjs';

const T = (s) => new Date(s);
let n = 0;
const test = (name, fn) => { fn(); n++; };

test('56 places, 114 parts, schools optional', () => {
  assert.equal(S.PLACES.length, 56);
  // Same order as build-data.mjs US_CODES (read from its source: importing it would run a build).
  const src = readFileSync(new URL('../build-data.mjs', import.meta.url), 'utf8');
  const codes = /export const US_CODES = \[([^\]]+)\]/.exec(src)[1].match(/[A-Z]{2}/g);
  assert.deepEqual(S.PLACES, codes);
  const ids = S.partIds();
  assert.equal(ids.length, 1 + 56 + 56 + 1);
  assert.equal(ids[0], 'global');
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(S.isRequired('schools'), false);
  assert.equal(S.isRequired('viol-CA'), true);
});

test('weekly window: Wednesday 17:00 to Saturday 23:00, then 6 h of reporting', () => {
  const wed = S.cycleAt(T('2027-01-06T17:17:00Z'));
  assert.deepEqual([wed.id, wed.kind, wed.expired, wed.start.toISOString(), wed.deadline.toISOString()],
    ['wk-20270106', 'weekly', false, '2027-01-06T17:00:00.000Z', '2027-01-09T23:00:00.000Z']);
  assert.equal(S.cycleAt(T('2027-01-06T16:59:00Z')), null);                        // Wednesday before noon Eastern
  assert.equal(S.cycleAt(T('2027-01-08T12:00:00Z')).id, 'wk-20270106');           // Friday
  assert.equal(S.cycleAt(T('2027-01-09T22:59:00Z')).expired, false);              // Saturday before the deadline
  const late = S.cycleAt(T('2027-01-09T23:17:00Z'));
  assert.deepEqual([late.id, late.expired], ['wk-20270106', true]);                // the report run
  assert.equal(S.cycleAt(T('2027-01-10T04:59:00Z')).expired, true);               // still reporting
  assert.equal(S.cycleAt(T('2027-01-10T05:01:00Z')), null);                        // Sunday: outside any window
  assert.equal(S.cycleAt(T('2027-01-12T10:00:00Z')), null);                        // Tuesday
});

test('New Year wins on January 1 and 2, whatever the weekday', () => {
  for (const [t, id] of [['2027-01-01T00:03:00Z', 'ny-2027'], ['2027-01-02T23:43:00Z', 'ny-2027'], ['2028-01-01T00:03:00Z', 'ny-2028']]) {
    const c = S.cycleAt(T(t));
    assert.deepEqual([c.id, c.kind, c.expired, c.start.toISOString()], [id, 'newyear', false, `${id.slice(3)}-01-01T00:00:00.000Z`]);
  }
  assert.equal(S.cycleAt(T('2027-01-01T00:00:00Z')).deadline.toISOString(), '2027-01-03T00:00:00.000Z');
  // 2027: the weekly window wk-20261230 (Wednesday Dec 30) ends Saturday Jan 2 23:00, inside New Year,
  // so the run on Jan 3 00:17 reports on New Year.
  const j3 = S.cycleAt(T('2027-01-03T00:17:00Z'));
  assert.deepEqual([j3.id, j3.expired], ['ny-2027', true]);
  // 2026-12-31 (Thursday) is in the weekly window that opened Wednesday Dec 30.
  assert.equal(S.cycleAt(T('2026-12-31T23:59:00Z')).id, 'wk-20261230');
  // A year whose January 3 is not in a weekly window: the report run after the New Year deadline.
  const r = S.cycleAt(T('2029-01-03T00:17:00Z')); // Wednesday
  assert.deepEqual([r.id, r.expired], ['ny-2029', true]);
});

test('ISO weeks and covering releases', () => {
  assert.equal(S.isoWeek(T('2026-12-15T00:00:00Z')), '2026-W51');
  assert.equal(S.isoWeek(T('2026-12-19T00:00:00Z')), '2026-W51');
  assert.equal(S.isoWeek(T('2027-01-01T00:00:00Z')), '2026-W53');
  assert.equal(S.isoWeek(T('2027-01-04T00:00:00Z')), '2027-W01');
  const wk = S.cycleAt(T('2026-12-17T18:00:00Z'));
  // The seed release of Tuesday Dec 15 is in the same ISO week as Wednesday Dec 16: that week is covered.
  assert.equal(S.coveredBy(wk, ['data-20261215-all56', 'snap-2026-W51']), 'data-20261215-all56');
  assert.equal(S.coveredBy(S.cycleAt(T('2026-12-24T01:00:00Z')), ['data-20261215-all56']), '');
  const ny = S.cycleAt(T('2027-01-01T01:00:00Z'));
  assert.equal(S.coveredBy(ny, ['data-20261226-all56']), '');
  assert.equal(S.coveredBy(ny, ['data-20270101-all56']), 'data-20270101-all56');
  // The weekly window of Wednesday Dec 30, 2026 is in New Year's ISO week (2026-W53): covered by it, and by a
  // hand release made that week.
  assert.equal(S.coveredBy(S.cycleAt(T('2026-12-31T12:00:00Z')), ['data-20270101-all56']), 'data-20270101-all56');
  assert.equal(S.coveredBy(S.cycleAt(T('2026-12-31T12:00:00Z')), ['data-20261230-all56']), 'data-20261230-all56');
  assert.equal(S.tagDate('data-staging-x'), null);
});

test('notes round-trip', () => {
  const cfg = { cycle: 'wk-20261226', kind: 'weekly', anchor: '2026-12-26T00:21:07.000Z', deadline: '2026-12-29T06:00:00.000Z', v: 1 };
  assert.deepEqual(S.decodeNotes(S.encodeNotes(cfg, 'progress line')), cfg);
  assert.throws(() => S.decodeNotes('no config'));
});

test('done parts need both assets, fully uploaded', () => {
  const a = (name, state = 'uploaded') => ({ name, size: 1, state });
  const done = S.doneParts([a('part-global.tar.gz'), a('part-global.json'), a('part-data-VT.tar.gz'), a('part-viol-VT.json'),
    a('part-data-RI.tar.gz', 'starter'), a('part-data-RI.json'), a('part-schools.tar.gz'), a('part-schools.json')]);
  assert.deepEqual([...done].sort(), ['global', 'schools']);
  assert.equal(S.missingRequired(done).length, 112);
});

test('to-do order: data parts wait for global', () => {
  const ids = S.partIds();
  const none = S.todoParts(new Set());
  assert.equal(none[0], 'global');
  assert.ok(!none.some((x) => x.startsWith('data-')));
  assert.equal(none.length, 1 + 56 + 1);
  const withGlobal = S.todoParts(new Set(['global', 'data-AL']));
  assert.equal(withGlobal.length, ids.length - 2);
  assert.equal(withGlobal[0], 'data-AK');
});

test('hand-out: round-robin, fixed lists, no overlap, capped', () => {
  const todo = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.deepEqual(S.assign(todo, 1, 3), [{ shard: 0, parts: 'a b c' }]);
  const four = S.assign(todo, 4, 10);
  assert.deepEqual(four.map((x) => x.parts), ['a e', 'b f', 'c g', 'd']);
  assert.deepEqual(S.assign(['a'], 4, 10), [{ shard: 0, parts: 'a' }]);
  assert.deepEqual(S.assign([], 2, 5), []);
  const all = S.assign(S.partIds(), 3, 100).flatMap((x) => x.parts.split(' '));
  assert.equal(new Set(all).size, S.partIds().length);
});

test('settings per kind, env overrides', () => {
  assert.deepEqual(S.runSettings('weekly'), { shards: 4, perShard: 6, budgetMin: 40 });
  assert.deepEqual(S.runSettings('newyear'), { shards: 4, perShard: 10, budgetMin: 15 });
  assert.deepEqual(S.runSettings('weekly', { STAGE_PARTS: '3', STAGE_PARALLEL: 'x' }), { shards: 4, perShard: 3, budgetMin: 40 });
});

test('decide: what a run does', () => {
  const wed = T('2026-12-23T17:17:00Z');
  const base = { now: wed, event: 'schedule', dataTags: ['data-20261215-all56'] };
  assert.equal(S.decide({ ...base, now: T('2026-12-22T10:00:00Z') }).action, 'none');
  assert.equal(S.decide({ ...base, now: T('2026-12-16T18:17:00Z') }).reason.startsWith('already published'), true);
  assert.equal(S.decide({ ...base, tokenSet: true }).action, 'oneshot');
  assert.equal(S.decide(base).action, 'create');
  const cfg = { cycle: 'wk-20261223', kind: 'weekly', anchor: '2026-12-23T17:17:00.000Z', deadline: '2026-12-26T23:00:00.000Z' };
  const up = (ids) => ids.flatMap((id) => [{ name: `part-${id}.tar.gz` }, { name: `part-${id}.json` }]);
  const some = S.decide({ ...base, staging: { cfg, assets: up(['global', 'data-VT']) } });
  assert.deepEqual([some.action, some.missing.length], ['fetch', 111]);
  const req = S.partIds().filter(S.isRequired);
  assert.equal(S.decide({ ...base, staging: { cfg, assets: up(req) } }).action, 'assemble');         // schools not needed
  const failed = S.decide({ ...base, staging: { cfg, assets: [...up(req), { name: 'guard-failed.json' }] } });
  assert.deepEqual([failed.action, failed.level], ['none', 'error']);
  assert.equal(S.decide({ ...base, event: 'workflow_dispatch', mode: 'staged', force: true, staging: { cfg, assets: [...up(req), { name: 'guard-failed.json' }] } }).action, 'assemble');
  assert.equal(S.decide({ ...base, staging: { cfg, assets: [...up(req), { name: 'published.json' }] } }).action, 'none');
  // Past the deadline with parts missing: an error, nothing published.
  const late = S.decide({ ...base, now: T('2026-12-26T23:17:00Z'), staging: { cfg, assets: up(['global']) } });
  assert.deepEqual([late.action, late.level], ['none', 'error']);
  assert.equal(S.decide({ ...base, now: T('2026-12-26T23:17:00Z'), dataTags: ['data-20261226-all56'] }).level, 'notice');
  // By hand outside a window: a manual cycle; restart drops the old staging release.
  const man = S.decide({ ...base, event: 'workflow_dispatch', now: T('2026-12-22T10:00:00Z') });
  assert.deepEqual([man.action, man.cycle.id], ['create', 'man-20261222']);
  assert.equal(S.decide({ ...base, event: 'workflow_dispatch', mode: 'staged', restart: true, staging: { cfg, assets: up(['global']) } }).action, 'create');
  assert.equal(S.decide({ ...base, event: 'workflow_dispatch', mode: 'oneshot' }).action, 'oneshot');
  // New Year: runs even though this week already has a release, and only stops once a January release exists.
  const ny = { now: T('2027-01-01T00:03:00Z'), event: 'schedule' };
  assert.equal(S.decide({ ...ny, dataTags: ['data-20261226-all56'] }).action, 'create');
  assert.equal(S.decide({ ...ny, dataTags: ['data-20270101-all56'] }).action, 'none');
});

test('failed parts go last, expected finish', () => {
  assert.deepEqual(S.orderByAttempts(['viol-CA', 'global', 'viol-TX', 'data-AL'], { 'viol-CA': 2, 'data-AL': 1 }), ['global', 'viol-TX', 'data-AL', 'viol-CA']);
  assert.deepEqual(S.estimate(0, 113, '2026-12-26T00:00:00Z', T('2026-12-26T01:00:00Z'), '2026-12-29T06:00:00Z'), { eta: null, onTime: null });
  const e = S.estimate(10, 110, '2026-12-26T00:00:00Z', T('2026-12-26T02:00:00Z'), '2026-12-29T06:00:00Z');
  assert.deepEqual([e.eta.toISOString(), e.onTime], ['2026-12-26T22:00:00.000Z', true]);
  assert.equal(S.estimate(1, 113, '2026-12-26T00:00:00Z', T('2026-12-26T02:00:00Z'), '2026-12-29T06:00:00Z').onTime, false);
});

console.log(`stage-lib: ${n} tests passed`);
