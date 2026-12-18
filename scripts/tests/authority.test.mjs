// Tests for scripts/authority.mjs and the Motus 'M' entry in assets/js/datalayout.js. No network.
// Run: node scripts/tests/authority.test.mjs
import assert from 'node:assert/strict';
import { buildAuthority, normDocket, fetchSuspensions, cleanReason, inactiveThisWeek, fetchAuthChanges, revokedForPlace, sameDayForPlace, firstGrants, fetchGrants } from '../authority.mjs';
import { encodeCarrier, decodeCarrier, MOTUS_TYPES, usRevokedWeekPath } from '../../assets/js/datalayout.js';
import { reasonShort, reasonKind, typeShort, revokedRow, revokedHead } from '../../assets/js/revoked-week.js';

const row = (dot, docket, type, status, extra = {}) => ({
  usdot_number: String(dot), docket_number: docket, op_auth_type: type, op_auth_status: status,
  min_cov_amount: '750000.000000', bipd_file: '750000.000000', cargo_req: 'false', cargo_file: 'false', bond_req: 'false', bond_file: 'false', ...extra,
});
const PROP = 'Motor Carrier of Property (Except Household Goods)';
const BROKER = 'Broker of Property (Except Household Goods)';

assert.equal(normDocket('MC-001221486'), 'MC1221486');
assert.equal(normDocket('MC0135797'), 'MC135797');
assert.equal(normDocket('FF000'), 'FF0');

// One docket with two authorities; the official row wins for its type, the complete file fills the other.
const official = [row(80806, 'MC135797', PROP, 'Active', { bipd_file: '3500000' })];
const complete = [
  row(80806, 'MC135797', PROP, 'Inactive', { bipd_file: '0' }),
  row(80806, 'MC135797', BROKER, 'Active', { bond_req: 'true', bond_file: 'true' }),
  row(80806, 'MC0999', PROP, 'Withdrawn', { bipd_file: '0' }),
  row(5, 'MC5', PROP, 'Pending', { bipd_file: '0' }),
  row(6, '', PROP, 'Active'), // no docket: skipped
];
const susp = [['MC135797', 80806, PROP, '20261216', '20270115'], ['MC5', 5, PROP, '20261216', '20270115']];
const { byDot, stats } = buildAuthority({ official, complete }, susp);
assert.equal(stats.fromOfficial, 1);
assert.equal(stats.fromComplete, 3);
const jb = byDot.get(80806);
assert.equal(jb.length, 2);
assert.equal(jb[0].docket, 'MC135797', 'active docket first');
assert.equal(jb[0].carrier, 'A');
assert.equal(jb[0].broker, 'A');
assert.equal(jb[0].bipdFile, 3500000);
assert.equal(jb[0].bondFile, true);
assert.deepEqual(jb[0].susp, { served: '20261216', effective: '20270115' });
assert.equal(jb[1].carrier, 'N', 'withdrawn only');
assert.equal(jb[1].appPend, false);
const pend = byDot.get(5)[0];
assert.equal(pend.appPend, true);
assert.equal(pend.susp, undefined, 'a notice only counts on an active authority');
assert.equal(byDot.has(6), false);

// Round trip through the packed carrier record.
const meta = { layout: 2, carrierShards: 10, cargo: [{ slug: 'general-freight' }] };
const carrier = {
  dot: 80806, name: 'X', dba: null, city: 'LOWELL', citySlug: 'lowell', st: 'AR', op: 'A', cls: 'AUTHORIZED FOR HIRE', org: null, hm: false,
  pu: 1, drv: 1, cdl: 1, mcs150: null, miles: null, milesYear: null, added: null, rating: null, ratingDate: null, cargo: [],
  insp: null, crash: null, auth: [...jb, { ...pend, ops: [{ type: 'Some New Type', status: 'Revoked' }] }], oos: null, trend: { dir: 'none' },
};
const back = decodeCarrier(JSON.parse(JSON.stringify(encodeCarrier(carrier, meta))), meta, 80806);
assert.deepEqual(back.auth[0], jb[0]);
assert.deepEqual(back.auth[1], jb[1]);
assert.equal(back.auth[2].ops[0].type, 'Some New Type', 'unknown type kept as text');
assert.equal(back.auth[2].ops[0].status, 'Revoked', 'unknown status kept as text');

// Suspension rows: only notices effective after the data date, sorted.
const fake = async () => [
  { docket_number: 'MC-0002', usdot_number: '2', op_auth_type: PROP, order1_serve_date: '20261201', order1_effective_date: '20261231' },
  { docket_number: 'MC-0001', usdot_number: '1', op_auth_type: PROP, order1_serve_date: '20261101', order1_effective_date: '20261210' },
  { docket_number: 'MC-0003', usdot_number: '3', op_auth_type: PROP, order1_serve_date: '20261215', order1_effective_date: '20270114' },
];
assert.deepEqual((await fetchSuspensions(fake, '20261216')).map((r) => r[0]), ['MC2', 'MC3']);

// --- authority that went inactive this week (#21)
assert.equal(cleanReason('Involuntary Suspension - insurance cancellation effective; no active insurance meeting minimum coverage on file'),
  'Involuntary Suspension: insurance cancellation effective; no active insurance meeting minimum coverage on file');
assert.equal(cleanReason('Inactivated - insurance coverage cancelled, 35-day compliance period elapsed (RP-06)'), 'Inactivated: insurance coverage cancelled, 35-day compliance period elapsed');
assert.equal(cleanReason('Reinstatement application withdrawn by someone.x@gmail.com; authority restored to its prior status'), 'Reinstatement application withdrawn; authority restored to its prior status');
assert.equal(cleanReason('Withdrawn by a+b@x.org'), 'Withdrawn');
assert.equal(cleanReason('note a@b.co here'), 'Note here');
assert.equal(cleanReason('Reinstated - legacy consolidation corrected (MOTUS Issue #220); active BIPD on file'), 'Reinstated: legacy consolidation corrected; active BIPD on file');
assert.equal(cleanReason(''), 'No reason given');
assert.ok(!/@/.test(cleanReason('x by y@z.com and w@v.io')));
{
  const h = (dot, docket, type, status, reason, date) => ({ usdot_number: String(dot), docket_number: docket, op_auth_type: type, op_auth_status: status, reason, status_change_date: date });
  const rows = [
    h(1, 'MC-01', PROP, 'Inactive', 'Voluntary Suspension', '20261212'),
    h(1, 'MC-01', BROKER, 'Inactive', 'Involuntary Suspension - x', '20261210'),
    h(2, 'MC2', PROP, 'Inactive', 'Revoked', '20261210'),
    h(2, 'MC2', PROP, 'Active', 'Reinstated', '20261213'),          // reinstated later in the week: out
    h(3, 'MC3', PROP, 'Inactive', 'Revoked', '20261214'),
    h(3, 'MC3', PROP, 'Active', 'Granted', '20261214'),             // same day, order unknown: out
    h(4, 'MC4', 'Some New Type', 'Inactive', 'Out of Service', '20261216'),
    h(5, 'MC5', PROP, 'Inactive', 'Revoked', '20261209'),           // before the window
    h(6, 'MC6', PROP, 'Inactive', 'Revoked', '20261217'),           // after the data date
    h(7, 'MC7', PROP, 'Pending', 'Initial Status', '20261215'),
  ];
  const a = inactiveThisWeek(rows, '20261209', '20261216');
  const b = inactiveThisWeek([...rows].reverse(), '20261209', '20261216');
  assert.deepEqual(a, b, 'row order does not matter');
  assert.deepEqual(a.reasons, ['Involuntary Suspension: x', 'Out of Service', 'Voluntary Suspension']);
  assert.deepEqual(a.rows, [[1, 'MC1', 3, '20261210', 0], [1, 'MC1', 0, '20261212', 2], [4, 'MC4', 'Some New Type', '20261216', 1]]);
  assert.equal(a.stats.sameDay, 1);
  assert.deepEqual(a.sameDayDots, [3], 'one USDOT per same-day authority');
  let q = null;
  await fetchAuthChanges(async (id, params) => { q = { id, params }; return rows; }, '20261209', '20261216');
  assert.equal(q.id, 'p9yb-q9bt');
  assert.equal(q.params.$where, "status_change_date > '20261209' AND status_change_date <= '20261216'");
  const byDot = new Map([[1, { name: 'ONE', city: 'A', pu: 3 }], [4, { name: 'FOUR', city: 'B', pu: null }]]);
  assert.deepEqual(revokedForPlace(a, byDot), [
    [4, 'FOUR', 'B', '20261216', null, [['MC4', 'Some New Type', '20261216', 1]]],
    [1, 'ONE', 'A', '20261212', 3, [['MC1', 3, '20261210', 0], ['MC1', 0, '20261212', 2]]],
  ]);
  // Same-day authorities count only for companies in the place's census (owner 2026-12-16); old global parts: null.
  assert.equal(sameDayForPlace(a, byDot), 0);
  assert.equal(sameDayForPlace(a, new Map([[3, {}]])), 1);
  assert.equal(sameDayForPlace({ ...a, sameDayDots: undefined }, byDot), null);
}

// Labels and the shared row markup (assets/js/revoked-week.js)
assert.equal(usRevokedWeekPath(), 'data/states/US-revoked-week.json');
assert.equal(usRevokedWeekPath(3), 'data/states/US-revoked-week-3.json');
for (let i = 0; i < MOTUS_TYPES.length; i++) assert.ok(typeShort(i) && typeShort(i) !== 'Other authority', `short name for type ${i}`);
assert.equal(typeShort(3), 'Property broker');
assert.equal(typeShort('Some New Type'), 'Some New Type');
assert.equal(reasonShort('Involuntary Suspension: insurance cancellation effective; no active insurance meeting minimum coverage on file'), 'Involuntary suspension: insurance');
assert.equal(reasonShort('Involuntary Suspension: BOC-3 cancellation effective; no active process agent (BOC-3) filing on file'), 'Involuntary suspension: process agent');
assert.equal(reasonShort('Involuntary Suspension: filing cancellation effective; no active BOC-3 and no active insurance meeting minimum coverage on file'), 'Involuntary suspension: insurance and process agent');
assert.equal(reasonShort('Inactivated: insurance coverage cancelled, 35-day compliance period elapsed'), 'Inactivated: insurance');
assert.equal(reasonShort('Voluntary Suspension'), 'Voluntary suspension');
assert.equal(reasonShort('Revoked'), 'Revoked');
assert.equal(reasonShort('Something FMCSA adds later'), 'Something FMCSA adds later');
assert.equal(reasonKind('Voluntary Suspension'), 'voluntary');
assert.equal(reasonKind('Revoked'), 'involuntary');
assert.equal(reasonKind('Administrative Correction'), 'other');
{
  const h = { esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), nice: (s) => s, int: String };
  const ix = { st: 0, dot: 1, name: 2, city: 3, date: 4, powerUnits: 5, auth: 6 };
  const tr = revokedRow(['TX', 7, 'A & B <X>', 'WACO', '20261212', null, [['MC7', 0, '20261212', 0], ['MC7', 3, '20261212', 0]]], ix, 'TX', ['Voluntary Suspension'], h, true);
  assert.ok(tr.includes('rel="nofollow" href="/carrier/?dot=7"'));
  assert.ok(tr.includes('A &amp; B &lt;X>'));
  assert.ok(tr.includes('data-sort-value="20261212">Dec 12<'));
  assert.ok(tr.includes('Property carrier<br>Property broker'));
  assert.equal((tr.match(/Voluntary suspension/g) || []).length, 1, 'one label per distinct reason');
  assert.ok(tr.includes('>Unclear</td></tr>'));
  assert.equal((revokedHead(true).match(/<th/g) || []).length, (tr.match(/<td/g) || []).length);
  assert.equal((revokedHead(false).match(/<th/g) || []).length, (revokedRow(['TX', 7, 'X', '', '20261212', 2, []], ix, 'TX', [], h, false).match(/<td/g) || []).length);
}

// --- first grant date per authority (broker check)
{
  const B = 'Broker of Property (Except Household Goods)', P = 'Motor Carrier of Property (Except Household Goods)';
  const G = 'GRANTED', R = 'REINSTATED';
  const rows = [
    { docket_number: 'MC-0100', usdot_number: '7', op_auth_type: B, reason: 'Granted', status_change_date: '20200105' }, // a second grant: active again
    { docket_number: 'MC100', usdot_number: '7', op_auth_type: B, reason: G, status_change_date: '20150302' }, // earlier: the first grant
    { docket_number: 'MC100', usdot_number: '7', op_auth_type: P, reason: G, status_change_date: '20190101' },
    { docket_number: 'MC100', usdot_number: '7', op_auth_type: P, reason: R, status_change_date: '20261031' }, // reinstated: latest wins
    { docket_number: 'MC100', usdot_number: '7', op_auth_type: P, reason: 'Reinstated - insurance coverage restored', status_change_date: '20250101' },
    { docket_number: 'MC100', usdot_number: '7', op_auth_type: 'Some New Type', reason: G, status_change_date: '20210101' },
    { docket_number: 'MC100', usdot_number: '7', op_auth_type: 'Some New Type', reason: 'Reinstated - legacy common/contract authority consolidation corrected (MOTUS Issue #220); active BIPD on file', status_change_date: '20260601' }, // FMCSA's migration fix: not counted
    { docket_number: 'MC300', usdot_number: '5', op_auth_type: P, reason: R, status_change_date: '20260601' }, // reinstated, no grant row: left out
    { docket_number: 'MC400', usdot_number: '6', op_auth_type: P, reason: R, status_change_date: '20100101' }, // a reinstatement before the grant: no "again"
    { docket_number: 'MC400', usdot_number: '6', op_auth_type: P, reason: G, status_change_date: '20120101' },
    { docket_number: 'MC200', usdot_number: '8', op_auth_type: B, reason: G, status_change_date: '18000302' }, // implausible: dropped
    { docket_number: 'MC200', usdot_number: '8', op_auth_type: B, reason: G, status_change_date: '25170922' }, // after the data date: dropped
    { docket_number: '', usdot_number: '9', op_auth_type: B, reason: G, status_change_date: '20200101' }, // no docket: dropped
  ];
  const fake = (list) => async (id, params, label, map) => { assert.equal(id, 'p9yb-q9bt'); assert.match(params.$where, /GRANTED/); assert.match(params.$where, /REINSTATED/); assert.match(params.$select, /reason/); return list.map(map); };
  const a = await fetchGrants(fake(rows), '20261216');
  const b = await fetchGrants(fake([...rows].reverse()), '20261216');
  assert.deepEqual(a, b, 'grants do not depend on row order');
  assert.deepEqual(a, [['MC100', 7, 3, '20150302', '20200105', 0], ['MC100', 7, 0, '20190101', '20261031', 1], ['MC100', 7, 'Some New Type', '20210101'], ['MC400', 6, 0, '20120101']]);
  assert.deepEqual(firstGrants([], '20261216'), []);
  assert.deepEqual(firstGrants([['MC1', 1, P, '20200101']], '20261216'), [['MC1', 1, 0, '20200101']], 'rows without a kind are grants');
  assert.deepEqual(firstGrants([['MC1', 1, P, '20200101', 'G'], ['MC1', 1, P, '20240101', 'G'], ['MC1', 1, P, '20240101', 'R']], '20261216'), [['MC1', 1, 0, '20200101', '20240101', 1]], 'same day: the reinstatement wins');
}

console.log('authority tests ok');
