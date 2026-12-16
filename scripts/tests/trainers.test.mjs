// Tests for scripts/trainers.mjs (provider-to-carrier ties by name). Run: node scripts/tests/trainers.test.mjs
import assert from 'node:assert/strict';
import { bareName, trainerKey, afterDba, matchTrainers } from '../trainers.mjs';

assert.equal(bareName('XPO Logistics Freight, Inc.'), 'xpo logistics freight');
assert.equal(bareName('The F A Bartlett Tree Expert Company'), 'f a bartlett tree expert');
assert.equal(trainerKey('Roehl Transport Inc'), trainerKey('ROEHL TRANSPORT, INC.'));
assert.equal(trainerKey('LLC'), null);
assert.equal(trainerKey('AB Inc'), null);
assert.match(trainerKey('Prime'), /^[0-9a-f]{12}$/);
assert.equal(afterDba('Jane Doe DBA Doe Trucking School'), 'Doe Trucking School');
assert.equal(afterDba('Plain Name LLC'), 'Plain Name LLC');

const providers = { cols: ['key', 'states', 'pub', 'priv', 'f'], rows: [
  [trainerKey('Acme Freight Lines'), 'GA', 0, 2, 7],
  [trainerKey('Common Name Trucking'), 'TX', 1, 0, 1],
  [trainerKey('Far Away Hauling'), 'WA', 0, 1, 1],
  [trainerKey('Big National Carriers'), 'IL,OH', 0, 5, 7],
  [trainerKey('Prime'), '', 1, 0, 4096],
  [trainerKey('Solo'), 'GA', 0, 1, 1],
] };
const c = (dot, name, st, pu, extra = {}) => ({ dot, name, dba: null, st, pu, drv: pu, insp: null, ...extra });
const carriers = [
  c(1, 'ACME FREIGHT LINES LLC', 'GA', 40),
  c(2, 'COMMON NAME TRUCKING INC', 'TX', 20), c(3, 'COMMON NAME TRUCKING LLC', 'TX', 15), // ambiguous: two carriers
  c(4, 'FAR AWAY HAULING', 'GA', 30),                // small fleet, provider trains only in WA
  c(5, 'BIG NATIONAL CARRIERS INC', 'AR', 900),      // big fleet: other states allowed
  c(6, 'SOMETHING ELSE', 'MO', 300, { dba: 'PRIME' }), // one-word name, online only: never tied
  c(7, 'SOLO INC', 'GA', 12),                        // one-word name with a location in its state
  c(8, 'NOBODY TRUCKING', 'GA', 50),
];
const { matched, stats } = matchTrainers(providers, carriers, (x) => x.pu > 5000);
assert.deepEqual(matched.map((m) => m.c.dot).sort(), [1, 5, 7]);
assert.equal(stats.ambiguous, 1);
assert.equal(stats.otherState, 2);
assert.deepEqual(matched.find((m) => m.c.dot === 5).p.states, ['IL', 'OH']);
console.log('trainers tests: all passed');
