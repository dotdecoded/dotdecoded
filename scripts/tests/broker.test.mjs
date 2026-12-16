// Tests for assets/js/broker.js (the broker check's facts), on both authority entry shapes. No network.
// Run: node scripts/tests/broker.test.mjs
import assert from 'node:assert/strict';
import { brokerFacts, brokerStatus, brokerOutcome, kinds } from '../../assets/js/broker.js';
import { kinds as authKinds } from '../../assets/js/authority.js';
import { motusAuthEntry } from '../../assets/js/datalayout.js';

const PROP = 'Motor Carrier of Property (Except Household Goods)';
const BROKER = 'Broker of Property (Except Household Goods)';
const m = (docket, ops, extra = {}) => motusAuthEntry({ docket, ops: ops.map(([type, status]) => ({ type, status })), bipdReq: 0, bipdFile: 0, ...extra });

// Motus: broker only, bond on file.
let f = brokerFacts({ auth: [m('MC1', [[BROKER, 'Active']], { bondReq: true, bondFile: true })] });
assert.equal(f.broker, 'Active');
assert.equal(f.carrier, null);
assert.equal(f.brokers[0].bond, 'filed');
assert.equal(f.bondMissing.length, 0);
assert.equal(brokerOutcome(f), 'active');

// Motus: broker and carrier on one docket, bond required but not on file, suspension notice pending.
f = brokerFacts({ auth: [m('MC2', [[PROP, 'Active'], [BROKER, 'Active']], { bondReq: true, bondFile: false, bipdReq: 750000, bipdFile: 1000000, susp: { served: '20261201', effective: '20270101' } })] });
assert.equal(f.broker, 'Active');
assert.equal(f.carrier, 'Active');
assert.equal(f.bondMissing.length, 1);
assert.equal(f.suspended.length, 1);
assert.equal(f.carrierDockets[0].bipdFile, 1000000);

// Motus: pending broker application; inactive broker and withdrawn ones.
assert.equal(brokerStatus(m('MC3', [[BROKER, 'Pending']])), 'Pending');
assert.equal(brokerStatus(m('MC4', [[BROKER, 'Inactive'], [BROKER, 'Withdrawn']])), 'Inactive');
assert.equal(brokerStatus(m('MC5', [[PROP, 'Active']])), null);
f = brokerFacts({ auth: [m('MC6', [[PROP, 'Active']])] });
assert.equal(f.broker, null);
assert.equal(brokerOutcome(f), 'none');
assert.equal(f.carrier, 'Active');
// An inactive broker docket with a missing bond is not flagged (only active authority needs one).
f = brokerFacts({ auth: [m('MC7', [[BROKER, 'Inactive']], { bondReq: true })] });
assert.equal(f.bondMissing.length, 0);
assert.equal(f.broker, 'Inactive');

// Legacy licensing entries (releases before 2026-12-16).
const lic = (o) => ({ docket: 'MC9', common: 'N', contract: 'N', broker: 'N', appPend: false, revPend: false, bondReq: false, bondFile: false, bipdReq: 0, bipdFile: 0, ...o });
f = brokerFacts({ auth: [lic({ broker: 'A', bondReq: true, bondFile: false, revPend: true })] });
assert.equal(f.broker, 'Active');
assert.equal(f.bondMissing.length, 1);
assert.equal(f.revPend.length, 1);
assert.equal(f.carrier, null);
f = brokerFacts({ auth: [lic({ broker: 'A', common: 'A' })] });
assert.equal(f.carrier, 'Active');
f = brokerFacts({ auth: [lic({ docket: 'FF1', common: 'A' })] });
assert.equal(f.carrier, null, 'FF docket is a forwarder, not a carrier');
assert.equal(f.forwarder, true);
assert.equal(brokerFacts({}).broker, null);

// broker.js keeps its own copy of authority.js kinds(): they must agree on every shape.
for (const a of [m('MC1', [[BROKER, 'Active'], [PROP, 'Inactive']]), lic({ broker: 'I', contract: 'A' }), lic({ docket: 'FF2', common: 'I' }),
  { docket: 'MC3', src: 'motus', broker: 'A', revUnknown: 1 }, { docket: 'MC4', src: 'motus', carrier: 'I' }]) assert.deepEqual(kinds(a), authKinds(a));

console.log('broker.test: all passed');
