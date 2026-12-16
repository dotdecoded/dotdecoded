#!/usr/bin/env node
// Tests for scripts/soda-fetch.mjs against a local HTTP server that answers 429/503/4xx on cue.
// Waits are recorded on a fake clock, so the whole suite runs in about a second.
// Run: node scripts/tests/soda-fetch.test.mjs
import http from 'node:http';
import assert from 'node:assert/strict';
import { createSodaFetch, retryAfterMs } from '../soda-fetch.mjs';

let script = [];   // responses still to serve: [status, headers, body]
const seen = [];   // request headers, in order
const server = http.createServer((req, res) => {
  seen.push(req.headers);
  const [status, headers, body] = script.shift() || [200, {}, '[]'];
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${server.address().port}/resource/x.json`;

function client(env = {}, token = '') {
  let t = 1e12;
  const waits = [];
  const stats = {};
  const getJSON = createSodaFetch({
    env, token, stats, log: () => {}, random: () => 0.5,
    now: () => t, sleep: async (ms) => { waits.push(ms); t += ms; },
  });
  return { getJSON, waits, stats, advance: (ms) => { t += ms; } };
}
const T429 = [429, {}, '{"message":"Too many requests"}'];
const T503 = [503, {}, '{"message":"Service unavailable"}'];
const OK = [200, {}, '[{"a":1}]'];
let n = 0;
const test = async (name, fn) => { seen.length = 0; await fn(); n++; console.log(`ok ${n} ${name}`); };

await test('retryAfterMs parses seconds and HTTP dates', () => {
  assert.equal(retryAfterMs('30'), 30000);
  assert.equal(retryAfterMs(new Date(1e12 + 45000).toUTCString(), 1e12), 45000);
  assert.equal(retryAfterMs(''), null);
  assert.equal(retryAfterMs('soon'), null);
});

await test('no token: long runs of 429 and 503 end in success (the CA failure: 5 refusals)', async () => {
  script = [T429, T429, T429, T503, T429, T503, T429, OK];
  const c = client();
  assert.deepEqual(await c.getJSON(URL_), [{ a: 1 }]);
  assert.equal(c.stats.throttled, 7);
  assert.equal(c.stats.requests, 8);
  // jittered backoff (random 0.5 -> 75% of 5 s * 2^i), capped at 300 s
  const backoff = c.waits.filter((w) => w >= 2000);
  assert.deepEqual(backoff, [3750, 7500, 15000, 30000, 60000, 120000, 225000]);
  assert.ok(!seen[0]['x-app-token']);
});

await test('Retry-After (seconds) is honoured when longer than the backoff', async () => {
  script = [[429, { 'retry-after': '90' }, '{}'], OK];
  const c = client();
  await c.getJSON(URL_);
  assert.ok(c.waits.includes(90000 + 500), `waits ${c.waits}`);
});

await test('Retry-After (HTTP date) is honoured', async () => {
  const c = client();
  script = [[503, { 'retry-after': new Date(1e12 + 120000).toUTCString() }, '{}'], OK];
  await c.getJSON(URL_);
  assert.ok(c.waits.some((w) => w >= 120000 && w <= 121000), `waits ${c.waits}`);
});

await test('a short Retry-After never shortens the backoff', async () => {
  script = [[429, { 'retry-after': '1' }, '{}'], OK];
  const c = client();
  await c.getJSON(URL_);
  assert.ok(c.waits.includes(3750), `waits ${c.waits}`);
});

await test('400, 403 and 404 fail at once (no retry)', async () => {
  for (const status of [400, 403, 404]) {
    script = [[status, {}, '{"message":"bad query"}'], OK];
    const c = client();
    await assert.rejects(c.getJSON(URL_), new RegExp(`HTTP ${status}`));
    assert.equal(c.stats.requests, 1);
    assert.equal(c.stats.retries, 0);
    script = [];
  }
});

await test('500, 502 and a broken JSON body are retried', async () => {
  script = [[500, {}, 'oops'], [502, {}, '<html>'], [200, {}, '[{"a"'], OK];
  const c = client();
  assert.deepEqual(await c.getJSON(URL_), [{ a: 1 }]);
  assert.equal(c.stats.retries, 3);
  assert.equal(c.stats.throttled, 0);
});

await test('gives up after SODA_TRIES with a clear message', async () => {
  script = Array(3).fill(T429);
  const c = client({ SODA_TRIES: '3' });
  await assert.rejects(c.getJSON(URL_), /HTTP 429.*gave up after 3 tries/);
  assert.equal(c.stats.requests, 3);
});

await test('gives up when the retry budget would be passed', async () => {
  script = [[429, { 'retry-after': '600' }, '{}'], OK];
  const c = client({ SODA_RETRY_BUDGET_MS: '60000' });
  await assert.rejects(c.getJSON(URL_), /retry budget 60s spent/);
  script = [];
});

await test('per-call tries (datasetUpdated uses 3) still apply', async () => {
  script = [T503, T503, T503, OK];
  const c = client();
  await assert.rejects(c.getJSON(URL_, 3), /gave up after 3 tries/);
  script = [];
});

await test('no token: requests start SODA_DELAY_MS apart (default 500 ms)', async () => {
  script = [OK, OK, OK];
  const c = client();
  for (let i = 0; i < 3; i++) await c.getJSON(URL_);
  assert.deepEqual(c.waits, [500, 500]);
});

await test('after a throttle the gap widens, then shrinks back to the base', async () => {
  script = [T429, ...Array(40).fill(OK)];
  const c = client();
  await c.getJSON(URL_);
  const before = c.waits.length;
  await c.getJSON(URL_);
  assert.ok(c.waits[before] > 500, `gap after throttle ${c.waits[before]}`);
  for (let i = 0; i < 38; i++) await c.getJSON(URL_);
  assert.equal(c.waits.at(-1), 500);
});

await test('a throttle pauses the other callers too (build-violations runs 4 at once)', async () => {
  script = [T429, OK, OK];
  const t = 1e12, waits = [];
  let releaseA;
  const getJSON = createSodaFetch({
    env: { SODA_DELAY_MS: '0' }, log: () => {}, random: () => 0.5, now: () => t,
    // the first wait (A's backoff) stays pending until released; later waits return at once
    sleep: (ms) => { waits.push(ms); return waits.length === 1 ? new Promise((r) => { releaseA = r; }) : Promise.resolve(); },
  });
  const a = getJSON(URL_);
  while (!releaseA) await new Promise((r) => setTimeout(r, 5));
  const b = getJSON(URL_); // starts while A is backing off
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(waits, [3750, 3750], 'B waited for the pause A set, instead of firing at once');
  releaseA();
  await Promise.all([a, b]);
});

await test('with a token: header sent, no steady delay, short backoff (60 s cap)', async () => {
  script = [OK, OK, T429, T429, T429, T429, T429, T429, OK];
  const c = client({}, 'secret-token');
  await c.getJSON(URL_);
  await c.getJSON(URL_);
  assert.equal(seen[0]['x-app-token'], 'secret-token');
  assert.deepEqual(c.waits, []);
  await c.getJSON(URL_);
  const backoff = c.waits.filter((w) => w >= 1500);
  assert.deepEqual(backoff, [1500, 3000, 6000, 12000, 24000, 45000]);
});

await test('SODA_DELAY_MS overrides the default', async () => {
  script = [OK, OK];
  const c = client({ SODA_DELAY_MS: '2000' });
  await c.getJSON(URL_); await c.getJSON(URL_);
  assert.deepEqual(c.waits, [2000]);
});

server.close();
console.log(`soda-fetch: ${n} tests passed`);
