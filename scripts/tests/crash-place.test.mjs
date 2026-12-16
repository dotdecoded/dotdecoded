// Tests for scripts/crash-place.mjs (crashes by where they happened, ROADMAP #14).  Run: node scripts/tests/crash-place.test.mjs
import assert from 'node:assert/strict';
import { aggregate, crashPlaceWhere, CRASH_PLACE_COLS, COUNTY_DETAIL_MIN } from '../crash-place.mjs';

const W = { start: '20241201', endExclusive: '20261201' };
const startIdx = 2024 * 12 + 11;
const monthOf = (d) => (+d.slice(0, 4) * 12 + +d.slice(4, 6) - 1) - startIdx;
const counties = { '121': 'Fulton County', '089': 'DeKalb County' };
const rec = (o) => ({ crash_id: String(Math.random()).slice(2), report_seq_no: '1', report_date: '20260310', report_time: '1430', county_code: '121',
  truck_bus_ind: 'T', weather_condition_id: '1', light_condition_id: '1', road_surface_condition_id: '1', vehicles_in_accident: '2',
  fatalities: '0', injuries: '0', tow_away: 'Y', hazmat_released: 'N', crash_carrier_state: 'GA', ...o });

// No private column is ever selected, and the place filter is the crash location.
for (const c of CRASH_PLACE_COLS) assert.ok(!/name|street|zip|vin|vehicle_identification|license|dot_number|location|phone|email/i.test(c), `private or company column selected: ${c}`);
assert.equal(crashPlaceWhere('GA', W.start, W.endExclusive), "state='GA' AND report_date >= '20241201' AND report_date < '20261201'");

const rows = [
  // one crash, two trucks (the file's shape): counted once, totals are the crash's own (max, not sum),
  // conditions from the first record, a bus and an out-of-state carrier on the second record
  rec({ crash_id: 'a1', report_number: 'GA1', report_seq_no: '2', fatalities: '1', injuries: '3', truck_bus_ind: 'B', crash_carrier_state: 'TN', light_condition_id: '1' }),
  rec({ crash_id: 'a2', report_number: 'GA1', report_seq_no: '1', fatalities: '1', injuries: '3', light_condition_id: '2', weather_condition_id: '2', road_surface_condition_id: '2' }),
  // a single-vehicle crash in DeKalb at 02:05 on a Sunday, unknown weather (9), hazmat released
  rec({ crash_id: 'b1', report_number: 'GA2', county_code: '89', report_date: '20250105', report_time: '205', vehicles_in_accident: '1', weather_condition_id: '9', hazmat_released: 'Y', tow_away: 'N' }),
  // county code not in the table, and no report number (counted by crash id)
  rec({ crash_id: 'c1', report_number: '', county_code: '000', injuries: '2' }),
  // outside the 24-month window: dropped
  rec({ crash_id: 'd1', report_number: 'GA3', report_date: '20261201' }),
];
const j = aggregate('GA', rows, { monthOf, counties, window: W, asOf: '20261215' });
assert.equal(j.records, 5);
assert.equal(j.dropped, 1);
assert.equal(j.total.n, 3);
assert.equal(j.total.fatal, 1);
assert.equal(j.total.killed, 1);
assert.equal(j.total.injured, 5);
assert.equal(j.total.injury, 2);
assert.equal(j.total.bus, 1);
assert.equal(j.total.hazmat, 1);
assert.equal(j.total.single, 1);
assert.equal(j.total.multiCmv, 1);
assert.equal(j.total.out, 1);
assert.equal(j.total.tow, 2);
assert.deepEqual(j.total.l[2], [1, 1], 'light from the first record (seq 1): dark, no lights, fatal');
assert.deepEqual(j.total.w[0], [1, 0], 'weather 9 (unknown) counts as not given');
assert.equal(j.total.h[2], 1);
assert.equal(j.total.h[14], 2);
assert.equal(j.total.d[0], 1, '2025-01-05 is a Sunday');
assert.equal(j.total.m[monthOf('20260310')][0], 2);
assert.equal(j.unknownCounty, 1);
assert.deepEqual(j.counties, [['121', 'Fulton County', 1, 1, 1, 3], ['089', 'DeKalb County', 1, 0, 0, 0]].sort((a, b) => b[2] - a[2] || (a[0] < b[0] ? -1 : 1)));
assert.deepEqual(Object.keys(j.detail), []);

// Row order never changes the file (the staged and one-shot builds must write the same bytes).
const many = [];
for (let i = 0; i < COUNTY_DETAIL_MIN + 5; i++) many.push(rec({ crash_id: `x${i}`, report_number: `GA${100 + i}`, report_date: `2025${String(1 + (i % 12)).padStart(2, '0')}15`, report_time: String((i % 24) * 100) }));
many.push(...rows);
const a = JSON.stringify(aggregate('GA', many, { monthOf, counties, window: W, asOf: '20261215' }));
const shuffled = [...many].reverse();
for (let i = shuffled.length - 1; i > 0; i--) { const k = (i * 7919) % (i + 1); [shuffled[i], shuffled[k]] = [shuffled[k], shuffled[i]]; }
assert.equal(JSON.stringify(aggregate('GA', shuffled, { monthOf, counties, window: W, asOf: '20261215' })), a);
assert.deepEqual(Object.keys(JSON.parse(a).detail), ['121'], 'a county with COUNTY_DETAIL_MIN+ crashes gets a detail block');
console.log('crash-place: all tests passed');
