#!/usr/bin/env node
// The safety badge rule (assets/js/badge-rule.js), its decoded-carrier wrapper and the shard reader's facts.
// Usage: node scripts/tests/badge.test.mjs
import assert from 'node:assert/strict';
import { badgeQualifies, carrierBadge, suspectSize, BADGE_MIN, BADGE_TITLE } from '../../assets/js/badge-rule.js';
import { shardFacts } from '../badge-set.mjs';
import { CARRIER_FIELDS } from '../../assets/js/datalayout.js';
import fs from 'node:fs';

const NAT = { vehicleOosRate: 0.2296, driverOosRate: 0.0628 };
// 12 trucks, 30 driver inspections (1 OOS = 3.3%), 25 vehicle inspections (5 OOS = 20%): qualifies.
const ok = { pu: 12, drv: 14, di: 30, do: 1, vi: 25, vo: 5, oos: false, rating: '' };
const t = (patch, nat = NAT) => badgeQualifies({ ...ok, ...patch }, nat);

assert.equal(t({}), true, 'baseline qualifies');
assert.equal(t({ pu: 9 }), false, 'under 10 trucks');
assert.equal(t({ pu: 10, drv: 10 }), true, 'exactly 10 trucks');
assert.equal(t({ di: 19, do: 0 }), false, 'under 20 driver inspections');
assert.equal(t({ vi: 19, vo: 0 }), false, 'under 20 vehicle inspections');
assert.equal(t({ di: 20, do: 0, vi: 20, vo: 0 }), true, 'exactly 20 and 20');
assert.equal(t({ oos: true }), false, 'out-of-service order');
assert.equal(t({ rating: 'U' }), false, 'Unsatisfactory');
assert.equal(t({ rating: 'C' }), true, 'Conditional is not excluded by the rule');
assert.equal(t({ rating: 'S' }), true, 'Satisfactory');
// Rates: at the national rate passes, a hair above fails, each rate on its own.
assert.equal(t({}, { vehicleOosRate: 0.2, driverOosRate: 1 / 30 }), true, 'both rates equal to national');
assert.equal(t({ vo: 6 }), false, 'vehicle rate 24% above national 22.96%');
assert.equal(t({ do: 2 }), false, 'driver rate 6.7% above national 6.28%');
assert.equal(t({ do: 0, vo: 0 }), true, 'zero out of service');
// Implausible fleet sizes are never badged.
assert.equal(suspectSize(150, 3, 100), true);
assert.equal(t({ pu: 150, drv: 3 }), false, 'fleet size looks like a typo');
assert.equal(suspectSize(12, 14, 55), false);
// Missing input.
assert.equal(badgeQualifies(null, NAT), false);
assert.equal(badgeQualifies(ok, null), false);
assert.equal(badgeQualifies({ pu: 50 }, NAT), false, 'no inspections');
// Thresholds from meta.thresholds.safest are honoured.
assert.equal(badgeQualifies({ ...ok, pu: 12 }, NAT, { ...BADGE_MIN, minPowerUnits: 15 }), false, 'custom minimum');

// Decoded carrier (carriercodec.js shape).
const meta = { national: NAT, thresholds: { safest: BADGE_MIN } };
const c = { pu: 12, drv: 14, insp: { di: 30, do: 1, vi: 25, vo: 5 }, oos: null, rating: null };
assert.equal(carrierBadge(c, meta), true, 'decoded carrier qualifies');
assert.equal(carrierBadge({ ...c, oos: { date: '20261201', reason: 'x' } }, meta), false, 'decoded carrier with an order');
assert.equal(carrierBadge({ ...c, insp: null }, meta), false, 'decoded carrier without inspections');
assert.equal(carrierBadge(c, { national: NAT }), true, 'meta without thresholds uses BADGE_MIN');

// Shard record (compact array, CARRIER_FIELDS order) to facts: insp = [n, clean, di, do, vi, vo, ...].
const rec = []; const F = Object.fromEntries(CARRIER_FIELDS.map((k, i) => [k, i]));
rec[F.pu] = 12; rec[F.drv] = 14; rec[F.insp] = [55, 40, 30, 1, 25, 5]; rec[F.rating] = 'S';
assert.deepEqual(shardFacts(rec), { pu: 12, drv: 14, di: 30, do: 1, vi: 25, vo: 5, oos: false, rating: 'S' });
rec[F.oos] = ['20261201', 'x'];
assert.equal(badgeQualifies(shardFacts(rec), NAT), false, 'shard record with an order');

// Wording: honest, no endorsement, no "safe" verdict, no dashes.
assert.ok(!/\bsafe\b|endorse|approved|certified/i.test(BADGE_TITLE));
assert.ok(!/[\u2013\u2014]/.test(BADGE_TITLE));

// safety.js keeps its own copy of suspectSize (so its pages skip badge-rule.js): the two bodies must match.
const body = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8').match(/export function suspectSize\([^)]*\) \{[\s\S]*?\n\}/)?.[0];
assert.ok(body('../../assets/js/badge-rule.js'));
assert.equal(body('../../assets/js/safety.js'), body('../../assets/js/badge-rule.js'), 'suspectSize in safety.js and badge-rule.js differ');

console.log('badge: rule, carrier wrapper and shard facts ok');
