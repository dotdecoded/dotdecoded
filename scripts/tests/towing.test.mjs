// Tests for scripts/towing-match.mjs (towing companies picked by name). Real names from the 2026-12-15
// release, hits and rejects. No network, no data. Run: node scripts/tests/towing.test.mjs
import assert from 'node:assert/strict';
import { towMatch, towRuleOf } from '../towing-match.mjs';

const hits = {
  tow: ['RENEGADE TOWING LLC', 'BIG TOW SERVICES', 'CITY TOWNING', 'CARLITOS TOWINGS INC', 'TOW AWAY ZONE INC', 'FOURTHIRTEENTOWING&ROADSIDE ASSISTANCE LLC TOWING',
    'WIND N SEA TOWING', 'GT TOWING & HAULING LLC', 'TUG-N-TOW TOWING', 'PATRIOT TOWING & TRANSPORT INC'],
  wrecker: ['TIM\'S WRECKER SERVICE LLC', 'BOECKER\'S WRECKERS LLC', 'CERTIFIED WRECKERS & RECOVERY LLC', 'CORNELIUS HEAVY WRECKER'],
  recovery: ['AMERICAN AUTO RECOVERY INC', 'NEXTOW HEAVY RECOVERY LLC', 'GOAT ROADSIDE & RECOVERY LLC', 'WEAVER VEHICLE RECOVERY INC', 'HOLLIS COURT COLLISION & RECOVERY INC'],
  roadside: ['DIAZ ROADSIDE ASSISTANCE LLC', 'JD ROADSIDE SERVICE', 'ERIK\'S ROADSIDE RESCUE', 'MEL\'S ROADSIDE HELP', 'ROADSIDE RESPONSE LLC'],
};
for (const [rule, names] of Object.entries(hits)) for (const n of names) assert.equal(towRuleOf(n), rule, `${n} should match ${rule}`);

const misses = [
  'HOME TOWN SEPTIC INC', 'NORTHWEST TOWERS LLC', 'WAYNE TOWNSEND TRUCKING LLC', 'DOWNTOWN DELIVERY', 'GEORGETOWN FREIGHT',
  'VILLARREAL AUTO WRECKERS', 'ADAMS WRECKING LLC', 'WRECKER ACCESSORIES LLC',
  'SAINT LOUIS ASSET RECOVERY SERVICES LLC', 'R&A DISASTER RECOVERY, LLC', 'C & S USED OIL RECOVERY', 'RECOVERY SYSTEMS INC', 'M AND M OIL AUTO AND TRUCK TIRE RECOVERY INC',
  'ROADSIDE FARMS INC', 'ROADSIDE REPAIR CO', 'SHIP BOTTOM BOAT TOWING LLC', 'SEA TOW MOBILE', 'EMERC TOWING EQUIPMENT INC', 'TOWNE CARRIERS', 'DRIVEAWAY AND TOWAWAY INC',
  '', null,
];
for (const n of misses) assert.equal(towRuleOf(n), null, `${n} should not match`);

// The name shown is the one that says towing: a sole proprietor's own name is not the label.
assert.deepEqual(towMatch('RICK A DIAZ', 'STEITZ TOWING'), { rule: 'tow', shown: 'STEITZ TOWING' });
assert.deepEqual(towMatch('KEITH\'S TOWING', ''), { rule: 'tow', shown: 'KEITH\'S TOWING' });
// Legal name wins when both say it; the stronger rule names the company.
assert.deepEqual(towMatch('ROB TAYLOR VEHICLE RECOVERY INC', 'TAYLOR WRECKER & TOWING SERVICE INC'), { rule: 'tow', shown: 'ROB TAYLOR VEHICLE RECOVERY INC' });
assert.equal(towMatch('JIM D TOWERS', '4T TRANSPORT'), null);
console.log('towing.test: ok');
