// Tests for the 404 page's guesses (assets/js/notfound-guess.js). No network, no data: small made-up pages.json.
// Run: node scripts/tests/notfound.test.mjs
import assert from 'node:assert/strict';
import { parseMissing, matchCities, suggest, editDistance } from '../../assets/js/notfound-guess.js';

const P = (u) => { const x = new URL(u, 'https://dotdecoded.com'); return parseMissing(x.pathname, x.search); };
const GA = { hub: true, lists: ['safest', 'towing-companies', 'cdl-schools'], cities: ['atlanta', 'snellville', 'savannah', 'east-point', 'st-marys'], cityCargo: ['atlanta/reefer'] };
const US = [['/states/', 'Trucking companies by state'], ['/us/safest/', 'Safest trucking companies in the United States'], ['/us/towing-companies/', 'Towing companies in the U.S.'],
  ['/us/truck-crashes/', 'Truck crashes by state'], ['/us/inspection-calendar/', 'When are trucks inspected the most?'], ['/blog/crashes/', 'Truck crash posts']];
const FIXED = [['/about/', 'How it works'], ['/tools/hos/', 'Hours of service'], ['/learn/mc-number/', 'What is an MC number?'], ['/compare/', 'Compare']];
const hrefs = (u, ctx = {}) => suggest(P(u), { us: US, fixed: FIXED, ...ctx }).map((s) => s.href);

// Edit distance, with a swap of neighbours as one edit.
assert.equal(editDistance('georiga', 'georgia'), 1);
assert.equal(editDistance('atlnta', 'atlanta'), 1);
assert.equal(editDistance('abc', 'xyz', 1), 2);

// The state, any way it is written.
for (const [u, st] of [['/city/ga/smallville/', 'GA'], ['/city/smallville-ga/', 'GA'], ['/state/georgia/', 'GA'], ['/GA/', 'GA'], ['/Georgia/Atlanta', 'GA'],
  ['/towing/tx/houston', 'TX'], ['/new-york/brooklyn', 'NY'], ['/north%20carolina/charlotte', 'NC'], ['/state/georiga/', 'GA'], ['/newyork/', 'NY'],
  ['/city.html?st=TN&city=whiteville', 'TN'], ['/us/safest-fleets/', 'US'], ['/district-of-columbia/', 'DC'], ['/virgin-islands/', 'VI']]) assert.equal(P(u).st, st, u);
// Words that look like codes inside a phrase are not states.
assert.equal(P('/blog/in-the-news/').st, null);
assert.equal(P('/about-me/').st, null);
assert.equal(P('/city/bangor-me/').st, 'ME');
assert.equal(P('/portland-or/').st, null); // an English word at the end, outside /city/
assert.equal(P('/xq7z-junk/zz9/').st, null);

// Numbers.
assert.equal(P('/carrier/1963449/').dot, '1963449');
assert.equal(P('/usdot/2233541').dot, '2233541');
assert.equal(P('/dot-123/').dot, '123');
assert.equal(P('/mc-123456').mc, '123456');
assert.equal(P('/x?dot=55').dot, '55');
assert.equal(P('/city/ga/atlanta/2026/').dot, null); // a short number is not a USDOT number

// Topics, cargo, city words.
assert.deepEqual(P('/towing/tx/houston').topics, ['towing-companies']);
assert.deepEqual(P('/towing/tx/houston').rest, ['houston']);
assert.equal(P('/city/ga/atlanta/reefer/').cargo, 'reefer');
assert.deepEqual(P('/city/ga/new-braunfels/').cityWords, [['new', 'braunfels']]);

// City matching: exact, typo, abbreviations, prefix, a longer address that starts with the city.
assert.equal(matchCities([['atlnta']], GA.cities)[0].slug, 'atlanta');
assert.equal(matchCities([['saint', 'marys']], GA.cities)[0].slug, 'st-marys');
assert.equal(matchCities([['eastpoint']], GA.cities)[0].slug, 'east-point');
assert.equal(matchCities([['savan']], GA.cities)[0].slug, 'savannah');
assert.equal(matchCities([['atlanta', 'trucking', 'jobs']], GA.cities)[0].slug, 'atlanta');
assert.deepEqual(matchCities([['zzzzzz']], GA.cities), []);

// Suggestions, best first.
assert.deepEqual(hrefs('/city/ga/atlnta/', { pages: GA }).slice(0, 2), ['/state/ga/', '/city/ga/atlanta/']);
assert.deepEqual(hrefs('/georgia/atlanta', { pages: GA }), ['/city/ga/atlanta/', '/state/ga/']);
assert.deepEqual(hrefs('/city/ga/atlanta/reefer/', { pages: GA }).slice(0, 2), ['/city/ga/atlanta/cargo-reefer/', '/city/ga/atlanta/']);
assert.deepEqual(hrefs('/towing/ga/atlanta', { pages: GA }), ['/city/ga/atlanta/', '/state/ga/towing-companies/', '/state/ga/', '/us/towing-companies/']);
assert.ok(suggest(P('/city/ga/smallville/'), { pages: GA })[0].why.includes('No city post matches "smallville" in Georgia'));
assert.deepEqual(hrefs('/carrier/1963449/'), ['/carrier/?dot=1963449']);
assert.deepEqual(hrefs('/mc-123456'), ['/carrier/?mc=123456']);
assert.deepEqual(hrefs('/abuot/'), ['/about/']);
assert.equal(hrefs('/tools/hoss/')[0], '/tools/hos/');
assert.equal(hrefs('/inspection-calendar')[0], '/us/inspection-calendar/');
assert.deepEqual(hrefs('/blog/crash'), ['/us/truck-crashes/', '/blog/crashes/']);
assert.deepEqual(hrefs('/us/safest-fleets/'), ['/us/safest/', '/states/']);
assert.deepEqual(hrefs('/carrier/swift-transportation'), ['/search/?q=swift%20transportation']);
assert.deepEqual(hrefs('/xq7z-junk/zz9/'), []);
// A city with no state, from the city names files.
assert.deepEqual(hrefs('/city/savannah/', { near: { GA: ['savannah'], TN: ['savannah'] } }), ['/city/ga/savannah/', '/city/tn/savannah/']);
// A place without a hub page goes to its interactive view; a guessed state without pages.json too.
assert.equal(hrefs('/as/', { pages: { hub: false, lists: [], cities: [] } })[0], '/state/?st=AS');
assert.equal(hrefs('/state/vt/')[0], '/state/?st=VT');
// At most 8, never a duplicate.
const many = suggest(P('/towing/ga/atlanta-safest-cdl-schools-crash'), { pages: GA, us: US, fixed: FIXED });
assert.ok(many.length <= 8 && new Set(many.map((s) => s.href)).size === many.length);
console.log('notfound: all passed');
