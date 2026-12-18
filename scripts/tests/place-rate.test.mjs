// Tests for assets/js/place-rate.js (one national rate, place minimums, states-only rankings; owner 2026-12-17).
// Unit checks need no data. Given a built site folder (with its data/ link still in place), also checks the
// generated pages: no second national rate in the category table, places under the minimum say
// "Not enough data", and no territory is numbered in a "states" ranking.
// Run: node scripts/tests/place-rate.test.mjs [siteDir]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLACE_MIN, PLACE_FEW, placeRate, placeCombined, isTerritory, rankedAsState, statesWord, rankStates } from '../../assets/js/place-rate.js';
import { STATE_NAMES, TERRITORIES } from '../../assets/js/states.js';

// ---------------------------------------------------------------- place minimum (B)
assert.equal(PLACE_MIN, 100);
assert.equal(placeRate(5, 10), null);            // American Samoa, 2026-12-17 release: 5 of 10 was shown as 50.0%
assert.equal(placeRate(4, 25), null);            // Northern Mariana Islands: 4 of 25
assert.equal(placeRate(0, 0), null);
assert.equal(placeRate(23, 99), null);
assert.equal(placeRate(25, 100), 0.25);
assert.equal(placeRate(152, 1218), 152 / 1218);
assert.equal(placeCombined({ vi: 500, vo: 100, di: 99, do: 1 }), null);   // each side needs the minimum
assert.equal(placeCombined({ vi: 100, vo: 20, di: 100, do: 10 }), 30 / 200);
assert.match(PLACE_FEW, /^not enough data$/i);
// sortable.js puts the text last whatever the direction.
const sortable = fs.readFileSync(new URL('../../assets/js/sortable.js', import.meta.url), 'utf8');
const EMPTY = new RegExp(sortable.match(/const EMPTY = \/(.+)\/i;/)[1], 'i');
assert.ok(EMPTY.test(PLACE_FEW), 'sortable.js must sort "Not enough data" last');

// ---------------------------------------------------------------- states-only rankings
assert.equal(Object.keys(STATE_NAMES).length, 56);
for (const st of Object.keys(TERRITORIES)) { assert.ok(isTerritory(st), st); assert.ok(!rankedAsState(st), st); }
const ranked = Object.keys(STATE_NAMES).filter(rankedAsState);
assert.equal(ranked.length, 51);
assert.ok(ranked.includes('DC'));
assert.ok(!rankedAsState('US'));
assert.equal(statesWord(ranked), '50 states and DC');
assert.equal(statesWord(['GA', 'TX']), '2 states');
assert.equal(statesWord(['GA']), '1 state');
assert.deepEqual(rankStates(['GU', 'WV', 'PR', 'HI', 'DC']), [{ st: 'WV', rank: 1 }, { st: 'HI', rank: 2 }, { st: 'DC', rank: 3 }, { st: 'GU', rank: null }, { st: 'PR', rank: null }]);

// ---------------------------------------------------------------- one national rate (A): no place sums in the code
const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const bp = src('build-pages.mjs');
assert.ok(!/CAT_REF/.test(bp), 'the category table must compare with NAT, not with its own sum');
assert.ok(!/rate\((?:x\.sum|sum|s|ctx\.sum|heads\[[a-z]+\]\.summary|[a-z]+\.summary)\.vo/.test(bp.replace(/prate\(/g, '')), 'build-pages: place sums go through prate() (place minimum)');
assert.ok(!/rate\(sumOf/.test(src('blog.mjs')), 'blog.mjs: place sums go through placeRate()');

// ---------------------------------------------------------------- built site (optional)
const site = process.argv[2];
if (site) {
  const read = (p) => fs.readFileSync(path.join(site, p), 'utf8');
  const meta = JSON.parse(read('data/meta.json'));
  const pct = (r) => `${(r * 100).toFixed(1)}%`;
  const NV = pct(meta.national.vehicleOosRate), ND = pct(meta.national.driverOosRate);
  const strip = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const heads = Object.fromEntries(meta.states.map((s) => [s.st, JSON.parse(read(`data/states/${s.st}.json`)).summary]).filter(([, s]) => s));
  let checked = 0;
  for (const p of ['index.html', 'states/index.html']) {
    const h = read(p);
    const cat = h.match(/<section[^>]*id="categories"[\s\S]*?<\/section>/)?.[0];
    if (cat) {
      const pin = cat.match(/<tr data-pin>([\s\S]*?)<\/tr>/)[1];
      assert.ok(strip(pin).includes(` ${NV} `), `${p}: the "All active carriers" row shows the national ${NV}: ${strip(pin)}`);
      assert.ok(!/for all active carriers/.test(cat), `${p}: no second national rate in the category note`);
      assert.ok(cat.includes(`against the national ${NV}`), `${p}: category note names the national rate`);
    }
    const table = h.match(/<section[^>]*id="states"[\s\S]*?<\/section>/)?.[0] || h;
    for (const [st, s] of Object.entries(heads)) {
      const row = table.match(new RegExp(`<tr><td class="name">(?:<a[^>]*>)?${STATE_NAMES[st].replace(/\./g, '\\.')}(?:</a>)?(?:<br><small>Territory</small>)?</td>([\\s\\S]*?)</tr>`));
      if (!row) continue;
      const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => strip(m[1]));
      assert.equal(cells[2] === PLACE_FEW, s.vi < PLACE_MIN, `${p} ${st}: vehicle cell "${cells[2]}" with ${s.vi} vehicle inspections`);
      assert.equal(cells[3] === PLACE_FEW, s.di < PLACE_MIN, `${p} ${st}: driver cell "${cells[3]}" with ${s.di} driver inspections`);
      assert.equal(row[0].includes('<small>Territory</small>'), isTerritory(st), `${p} ${st}: territory label`);
      checked++;
    }
    const safest = h.match(/id="safest-states"[\s\S]*?<\/section>/)?.[0] || '';
    for (const st of Object.keys(TERRITORIES)) assert.ok(!safest.includes(STATE_NAMES[st]), `${p}: ${st} in the safest states list`);
  }
  const blogSafe = path.join(site, 'blog/which-states-have-the-safest-trucking-companies/index.html');
  if (fs.existsSync(blogSafe)) {
    const rows = [...fs.readFileSync(blogSafe, 'utf8').matchAll(/<tr><td>(\d*)<\/td><td class="name">([\s\S]*?)<\/td>/g)];
    for (const [, n, name] of rows) assert.equal(n === '', /Territory/.test(name), `safest states post: ${strip(name)} numbered ${n || 'none'}`);
  }
  for (const f of ['blog/which-states-have-the-most-trucks-put-out-of-service/index.html', 'blog/which-state-has-the-most-trucking-companies/index.html']) {
    if (!fs.existsSync(path.join(site, f))) continue;
    for (const [, n, name] of read(f).matchAll(/<tr><td>(\d*)<\/td><td class="name">([\s\S]*?)<\/td>/g)) assert.equal(n === '', /Territory/.test(name), `${f}: ${strip(name)}`);
  }
  console.log(`place-rate: site checks passed (${checked} place rows, national ${NV} / ${ND})`);
}
console.log('place-rate: all tests passed');
