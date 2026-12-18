#!/usr/bin/env node
// scripts/enforcement-events.json (CVSA event dates for the inspection calendar and the alert bar) stays valid and
// maintained: every event well formed, sourced from cvsa.org (or fmcsa.dot.gov for lead: 'FMCSA'), no invented dates (an undated event says so), and
// no event in the past without an entry for the next year of the same program. That last rule is the yearly
// reminder: when this test fails, look up the next dates on cvsa.org (TODO.md "Refresh the CVSA calendar").
// Usage: node scripts/tests/enforcement-events.test.mjs [YYYY-MM-DD]  (the day to judge "past" by; default today)
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const file = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/enforcement-events.json'), 'utf8'));
const today = process.argv[2] || new Date().toISOString().slice(0, 10);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ids = new Set();
for (const e of file.events) {
  const w = `event ${e.id}`;
  assert.ok(/^[a-z]+-\d{4}$/.test(e.id) && !ids.has(e.id), `${w}: id must be <program>-<year> and unique`);
  ids.add(e.id);
  assert.equal(e.id, `${e.program}-${e.year}`, `${w}: id is program-year`);
  for (const k of ['name', 'kind', 'region', 'what', 'source', 'checked']) assert.ok(typeof e[k] === 'string' && e[k], `${w}: ${k} missing`);
  assert.ok(['inspection', 'enforcement', 'awareness'].includes(e.kind), `${w}: kind`);
  assert.ok([undefined, 'FMCSA'].includes(e.lead), `${w}: lead is FMCSA or left out (CVSA)`);
  assert.ok(e.source.startsWith(e.lead === 'FMCSA' ? 'https://www.fmcsa.dot.gov/' : 'https://cvsa.org/'), `${w}: source must be a ${e.lead === 'FMCSA' ? 'fmcsa.dot.gov' : 'cvsa.org'} page (official sources only)`);
  assert.ok(e.repeat === undefined || e.repeat === false, `${w}: repeat is false or left out`);
  assert.ok(ISO.test(e.checked) && e.checked <= today, `${w}: checked date`);
  if (e.start == null) {
    assert.equal(e.end, null, `${w}: no end without a start`);
    assert.ok(e.unannounced || (e.usualMonth >= 1 && e.usualMonth <= 12) || (typeof e.usual === 'string' && e.usual), `${w}: an undated event needs its usual month, usual text or unannounced: true`);
  } else {
    assert.ok(ISO.test(e.start) && ISO.test(e.end) && e.start <= e.end, `${w}: start and end dates`);
    assert.equal(+e.start.slice(0, 4), e.year, `${w}: start year`);
    assert.ok(!e.usualMonth || e.usualMonth === +e.start.slice(5, 7), `${w}: usualMonth matches the start`);
  }
  assert.ok(e.focus === null || (Array.isArray(e.focus) && e.focus.every((f) => typeof f === 'string' && f)), `${w}: focus is null or a list`);
  if (e.results) assert.ok(e.end < today && Number.isInteger(e.results.inspections), `${w}: results only for a past event`);
  assert.ok(!/[–—]/.test(JSON.stringify(e)), `${w}: no em or en dashes`);
}
// Maintained: a past event needs the same program's next year listed (dated, or undated with its usual month),
// unless it is marked repeat: false (an operation with no yearly date to wait for, such as an FMCSA multi-state sweep).
const stale = file.events.filter((e) => e.start && e.end < today && e.repeat !== false && !ids.has(`${e.program}-${e.year + 1}`));
assert.deepEqual(stale.map((e) => e.id), [], `past events with no next-year entry (refresh from cvsa.org and add them): ${stale.map((e) => `${e.program}-${e.year + 1}`).join(', ')}`);
// Every program has something ahead of today, so the calendar never runs dry.
for (const prog of new Set(file.events.filter((e) => e.repeat !== false).map((e) => e.program))) {
  assert.ok(file.events.some((e) => e.program === prog && (!e.start || e.end >= today)), `${prog}: nothing ahead of ${today}; add next year's entry`);
}
console.log(`enforcement-events: ${file.events.length} events valid as of ${today}, next-year entries present`);
