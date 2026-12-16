// Tests for scripts/authority.mjs and the Motus 'M' entry in assets/js/datalayout.js. No network.
// Run: node scripts/tests/authority.test.mjs
import assert from 'node:assert/strict';
import { buildAuthority, normDocket, fetchSuspensions } from '../authority.mjs';
import { encodeCarrier, decodeCarrier } from '../../assets/js/datalayout.js';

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

console.log('authority tests ok');
