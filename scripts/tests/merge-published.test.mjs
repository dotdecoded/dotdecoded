// node scripts/tests/merge-published.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mergePublished } from '../merge-published.mjs';

// Earliest date wins, new paths added, canonical order.
let r = mergePublished({ '2026-12-15': ['/b/', '/a/'] }, { '2026-12-22': ['/c/', '/a/'] }, '2026-12-22');
assert.deepEqual(r.out, { '2026-12-15': ['/a/', '/b/'], '2026-12-22': ['/c/'] });
assert.equal(r.added, 1);
// An incoming earlier date for a known path moves it earlier (never later).
r = mergePublished({ '2026-12-22': ['/a/'] }, { '2026-12-15': ['/a/'] }, '2026-12-22');
assert.deepEqual(r.out, { '2026-12-15': ['/a/'] });
assert.equal(r.added, 0);
// Nothing new: same content.
r = mergePublished({ '2026-12-15': ['/a/'] }, { '2026-12-15': ['/a/'] }, '2026-12-15');
assert.equal(r.added, 0);
// A date after the data date fails (feed rule: pubDate <= data date).
assert.throws(() => mergePublished({}, { '2026-12-23': ['/x/'] }, '2026-12-22'), /after the data date/);
assert.throws(() => mergePublished({ 'bad': ['/x/'] }, {}, '2026-12-22'), /malformed/);
// The committed file is already canonical: merging it with itself writes the same bytes.
const file = new URL('../published.json', import.meta.url);
const raw = fs.readFileSync(file, 'utf8');
const j = JSON.parse(raw);
const max = Object.keys(j).sort().pop();
assert.equal(`${JSON.stringify(mergePublished(j, j, max).out)}\n`, raw);
console.log('merge-published: ok');
