// Tests for the first site's old query pages (assets/js/paths.js legacyPlan/legacyForward, scripts/legacy-stubs.mjs).
// No network, no data. Run: node scripts/tests/legacy.test.mjs
import assert from 'node:assert/strict';
import { legacyPlan, legacyForward } from '../../assets/js/paths.js';
import { stubHtml } from '../legacy-stubs.mjs';

const plan = (n, q) => legacyPlan(n, q);
// City: slug normalisation (lowercase, spaces and punctuation to hyphens, the site's slugify), then the state hub.
assert.deepEqual(plan('city.html', '?st=TN&city=whiteville'), { tries: [['TN', { city: 'whiteville' }], ['TN', 'hub']], fallback: '/states/' });
assert.deepEqual(plan('city.html', '?st=ga&city=SOUTH%20%20FULTON').tries[0], ['GA', { city: 'south-fulton' }]);
assert.deepEqual(plan('city.html', '?st=TX&city=St.+Louis').tries[0], ['TX', { city: 'st-louis' }]);
assert.deepEqual(plan('city.html', '?st=TX&city=houston&cargo=Reefer').tries.slice(0, 2), [['TX', { city: 'houston', cargo: 'reefer' }], ['TX', { city: 'houston' }]]);
assert.deepEqual(plan('city.html', '?st=TX').tries, [['TX', 'hub']]);
// Unknown or missing state: the states hub, no fetch.
assert.deepEqual(plan('city.html', '?st=ZZ&city=x'), { tries: [], fallback: '/states/' });
assert.deepEqual(plan('city.html', ''), { tries: [], fallback: '/states/' });
// State, rankings, new.
assert.deepEqual(plan('state.html', '?st=ga'), { tries: [['GA', 'hub']], fallback: '/states/' });
assert.deepEqual(plan('ranking.html', '?st=GA&r=safest').tries, [['GA', { list: 'safest' }], ['GA', 'hub']]);
assert.deepEqual(plan('ranking.html', '?st=US&r=safest').tries, [['US', { list: 'safest' }], ['US', 'hub']]);
assert.deepEqual(plan('new.html', '?st=VT').tries, [['VT', { list: 'new-this-week' }], ['VT', 'hub']]);
// Carrier: the company view by number only.
assert.equal(plan('carrier.html', '?dot=1234567&x=1').fallback, '/carrier/?dot=1234567');
assert.equal(plan('carrier.html', '?mc=MC-998877').fallback, '/carrier/?mc=998877');
assert.equal(plan('carrier.html', '').fallback, '/carrier/');
// ?live=1 keeps the interactive view.
assert.equal(plan('city.html', '?st=tx&city=houston&live=1').fallback, '/city/?st=TX&city=houston&live=1');
// Not a query page.
assert.deepEqual(plan('about.html', '?st=TX'), { tries: [], fallback: '/states/' });

// legacyForward with pages.json mocked: city post, else hub, else /states/.
const PAGES = { '/state/tx/pages.json': { hub: true, lists: ['safest'], cities: ['houston'], cityCargo: [] }, '/us/pages.json': { hub: true, lists: [], cities: [], cityCargo: [] } };
globalThis.fetch = async (u) => ({ ok: u in PAGES, json: async () => PAGES[u] });
const go = async (name, search) => {
  let to = null;
  globalThis.location = { search, replace: (u) => { to = u; } };
  await legacyForward(name, search);
  return to;
};
assert.equal(await go('city.html', '?st=TX&city=Houston'), '/city/tx/houston/');
assert.equal(await go('city.html', '?st=TX&city=hitchcock'), '/state/tx/');
assert.equal(await go('city.html', '?st=TN&city=whiteville'), '/states/'); // no pages.json for TN here
assert.equal(await go('ranking.html', '?st=TX&r=safest'), '/state/tx/safest/');
assert.equal(await go('ranking.html', '?st=TX&r=oldest'), '/state/tx/');
assert.equal(await go('state.html', '?st=US'), '/states/');
assert.equal(await go('carrier.html', '?dot=80806'), '/carrier/?dot=80806');

// Stubs: noindex,follow; query pages canonical /states/ and load legacy.js with a no-JS refresh; others keep their URL.
const c = stubHtml('/city/', 'city.html', '<nav class="legacy-links"></nav>');
assert.match(c, /<meta name="robots" content="noindex,follow">/);
assert.match(c, /<link rel="canonical" href="https:\/\/dotdecoded\.com\/states\/">/);
assert.match(c, /<script type="module" src="\/assets\/js\/legacy\.js"><\/script>/);
assert.match(c, /<noscript><meta http-equiv="refresh" content="0; url=\/states\/"><\/noscript>/);
assert.ok(c.includes('<nav class="legacy-links">'));
const a = stubHtml('/about/', 'about.html');
assert.match(a, /<link rel="canonical" href="https:\/\/dotdecoded\.com\/about\/">/);
assert.match(a, /location\.replace\("\/about\/" \+ location\.search \+ location\.hash\)/);
console.log('legacy: all tests passed');
