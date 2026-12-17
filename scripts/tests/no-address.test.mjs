// Tests for scripts/no-address.mjs (street addresses and PO boxes typed into the name, DBA or city box).
// Real values from the 2026-12-17 release, cut and kept. No network, no data. Run: node scripts/tests/no-address.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { addressAt, hasAddress, cutAddress, cityNoAddress, cityHasAddress, parseNoAddress } from '../no-address.mjs';

// Names and DBAs that are only an address: nothing is left (a DBA is dropped, a legal name becomes "USDOT n").
const whole = [
  '2390 E CAMELBACK RD PHOENIX AZ 85016', '2102 WALDEN PARK CIRCLE APT 101 KISSIMMEE FLORIDA 34744',
  '134 BRANDYWINE DR SE POPLAR GROVE ILLINOIS 61065-8685', '621 S D ST Imperial Ca 92251', '621 S D ST IMPERIAL CA 92251',
  'PO BOX 632', 'P.O. BOX 739 HOWLAND MAINE 04448', 'P O BOX 12', 'POBOX 1006', 'POST OFFICE BOX 5', 'R R 2 BOX 2318',
  '5983 US ROUTE 5 SUITE A', '96-09 71ST AVENUE', 'N11802 CTY ROAD I', '1630 FM 2574', '1209 CR 215', '99 STATE ROUTE 15',
  '371 WEST 3650 SOUTH NIBLEY UTAH 84321', '3341 E ILLINOIS APT 218 DALLAS TEXAS 75216', '17 SHADY LA HUNTINGTON NY 11743',
  '73A CLARKS EVERETT MA 02149', '400 ADAMS STREET P O BOX 7582', '20038 TIMBERLINE LNNEW CANEY TX 77357', '1312 OLD STATE ROAD EXT',
  '35 SPALDING HILL ROAD', '15 SOMERSET LANE', '1040 MAIN ST', '41 WOODLAWN STREET WESTHARFORD CT', 'FL 33181',
  '13455 WOODFOREST BLVD13455 WOODFOREST BLVD',
];
for (const s of whole) {
  assert.ok(hasAddress(s), `${s} has an address`);
  assert.equal(cutAddress(s), '', `${s} is only an address`);
}

// The name before the address stays.
const cut = {
  'RANDY MONTGOMERY 1723 LONDONDALE PKWY NEWARK OH 43055': 'RANDY MONTGOMERY',
  'BLOUGH AUTO 287 DIVISION ST': 'BLOUGH AUTO',
  'SERVICE-TECH CORPORATION7589 FIRST PL STE 1, BEDFORD, OHIO, 44146-6727': 'SERVICE-TECH CORPORATION',
  'Pecision Driver Training School at 215 Simino Ln': 'Pecision Driver Training School',
  'Leland School District 404 East Third Street': 'Leland School District',
  'Fleet Safety Consultants 436 2nd St NE': 'Fleet Safety Consultants',
  'JOE TRUCKING, PO BOX 45 MACON GA 31201': 'JOE TRUCKING',
  'ACME HAULING (P.O. BOX 77)': 'ACME HAULING',
  'HALLANDALE BEACH FL 33009': 'HALLANDALE BEACH',
  "JOE'S HAULING 10 SAYERS DR 123 MAIN ST": "JOE'S HAULING",
};
for (const [s, want] of Object.entries(cut)) assert.equal(cutAddress(s), want, s);

// Not addresses: numbers in trade names, slogans, and companies registered under their building's address
// (more words follow the street, so the street is part of the name).
const keep = [
  'A1 TRUCKING', '3 BROTHERS LLC', 'I-95 EXPRESS', 'ROUTE 66 FREIGHT', 'ROUTE 66 ROAD SERVICE', '24 HOUR FAST LANE TOWING',
  "LARRY'S 24 HOUR TIRE ROAD", 'ONE 4 THE RD TRANSPORT', '702 ON THE RUN', '3 THE HIGHWAY LOGISTICS INC', '4 WHEEL DRIVE',
  '1 WAY LANE LLC', '2 BROTHERS WAY', '99 HWY EXPRESS', '101 HIGHWAY TOWING', '18 WHEELS EXPRESS', '4 SEASONS TREE SERVICE',
  '288 E MAIN ST INC', '25 WALL STREET PARTNERS', '1812 KENT ST HOMES LLC - PETTIGREW HAULING', 'TRANSPORTES 240 SA DE CV',
  'BOX305 LOGISTICS', 'BOX 10 RANCH', 'DELTA CUSTOM BOX 1', 'P O BOX INTERNATIONAL USA INC', 'PO BOYS TRUCKING', 'P O D EXPRESS LOGISTICS',
  '86 FOOD SERVICE DEARBORN MARKET PLACE', '4 POINT 0 SCHOOL SERVICES OF ST PETER INC', 'BLACKJACK 7-7-7 EXPRESS LLC',
  'EL PASO AUTO TRANSPORT 915 LLC', '32A TRUCKING LLC', "DON'S 24HR TOWING", 'MILES 4 LESS LLC', '', null,
];
for (const s of keep) {
  assert.equal(addressAt(s), -1, `${s} is not an address`);
  assert.equal(cutAddress(s), s == null ? '' : s, `${s} stays`);
}

// Cities: an address becomes no city, a ZIP after a city is cut, real places stay.
const cities = {
  '8000 NE PARRISH RD': '', 'PO BOX 45619': '', 'PO BOX 632': '', 'POBOX 1006': '', 'APT 8': '', 'SUITE 309': '', 'STE A': '',
  'UNIT 506': '', 'LEESBURG SUITE B': '', 'SPC 196 EL CENTRO': '', 'FM 1945': '', 'CO RT 78': '', 'COUNTY ROAD 89': '',
  'SMARTSVILLE HWY20': '', '8TH FLOOR': '', '68TH RD': '', 'N8150 TOWNLINE ROAD': '', '855 SAN LEANDRO': '', '90019': '', '22': '',
  'MEBANE NC 27302': 'MEBANE', 'ROBBINSVILLE, NJ 08691': 'ROBBINSVILLE', 'LOXAHATCHEE 33470': 'LOXAHATCHEE', 'Lompoc, CA 93436': 'Lompoc',
  '29 PALMS': '29 PALMS', '1000 OAKS': '1000 OAKS', 'SAULT STE MARIE': 'SAULT STE MARIE', 'STE GENEVIEVE': 'STE GENEVIEVE',
  'TOWNSHIP NO 7': 'TOWNSHIP NO 7', 'LAND 0 LAKES': 'LAND 0 LAKES', 'BRANDON,': 'BRANDON,', 'ATLANTA': 'ATLANTA', '': '',
};
for (const [s, want] of Object.entries(cities)) {
  assert.equal(cityNoAddress(s), want, `city ${s}`);
  assert.equal(cityHasAddress(s), want !== s, `cityHasAddress ${s}`);
}

// Cutting is stable: nothing address-shaped is left after a cut, and a second cut changes nothing.
for (const s of [...whole, ...Object.keys(cut), ...keep.filter(Boolean)]) {
  const once = cutAddress(s);
  assert.equal(hasAddress(once), false, `left after cut: ${once}`);
  assert.equal(cutAddress(once), once);
}
for (const s of Object.keys(cities)) assert.equal(cityHasAddress(cityNoAddress(s)), false, `city left: ${s}`);

// The page build's reader cuts every address-shaped string and leaves everything else alone.
const j = parseNoAddress(JSON.stringify({ rows: [[4109129, '2390 E CAMELBACK RD PHOENIX AZ 85016', 'A1 TRUCKING', 'PHOENIX', 12, '2026-12-17']], city: '8000 NE PARRISH RD', n: 3 }));
assert.deepEqual(j, { rows: [[4109129, '', 'A1 TRUCKING', 'PHOENIX', 12, '2026-12-17']], city: '', n: 3 });

// The release guard (check-data-release.mjs) fails on an address left in a carrier's name, DBA or city, or in
// any other file, and names them. A tiny fake release: it fails on structure too, the address line is what counts.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'no-address-'));
fs.mkdirSync(path.join(tmp, 'carriers'));
fs.mkdirSync(path.join(tmp, 'cities'));
fs.writeFileSync(path.join(tmp, 'carriers', '0.json'), JSON.stringify({ 4109129: ['ACME LLC', '2390 E CAMELBACK RD PHOENIX AZ 85016', 'PHOENIX', 'AZ'], 2570723: ['A1 TRUCKING', 0, '8000 NE PARRISH RD', 'OR'], 7: ['3 BROTHERS LLC', 'I-95 EXPRESS', '29 PALMS', 'CA'] }));
fs.writeFileSync(path.join(tmp, 'cities', 'x.json'), JSON.stringify({ rows: [[592466, 'PO BOX 632', 'ROUTE 66 FREIGHT']] }));
const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'check-data-release.mjs');
const report = `${tmp}.json`;
const r = spawnSync(process.execPath, [script, tmp, '--report', report], { encoding: 'utf8' });
const { problems } = JSON.parse(fs.readFileSync(report, 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(report, { force: true });
assert.equal(r.status, 1);
const line = problems.find((l) => l.includes('street addresses')) || '';
assert.match(line, /^3 street addresses/, problems.join('\n'));
assert.match(line, /USDOT 4109129 dba/);
assert.match(line, /USDOT 2570723 city/);
assert.match(line, /PO BOX 632/);
assert.doesNotMatch(line, /I-95|29 PALMS|ROUTE 66|3 BROTHERS/);
console.log('no-address.test: ok');
