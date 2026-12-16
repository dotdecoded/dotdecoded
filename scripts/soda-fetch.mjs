/**
 * One GET helper for every Socrata (data.transportation.gov) call, shared by build-data.mjs and
 * build-violations.mjs, so throttling is handled the same way everywhere.
 *
 * Why: GitHub runners share IP addresses, and Socrata throttles anonymous calls per IP. Without an
 * app token a full build sees long runs of 429 (too many requests) and 503 (service unavailable).
 * The first weekly-data.yml run (49874850802) gave up at CA after 5 quick retries. So:
 *   - 429 and 503 are retried up to SODA_TRIES times with jittered exponential backoff
 *     (no token: 5 s doubling, each wait capped at SODA_MAX_WAIT_MS; token: 2 s doubling, 60 s cap).
 *   - Retry-After (seconds or an HTTP date) is honoured: never retry sooner than the server asks.
 *   - A throttle pauses every request of this process (build-violations runs 4 at a time), not
 *     only the one that was refused, and widens the steady gap between requests; the gap shrinks
 *     back after each success.
 *   - Requests start at least SODA_DELAY_MS apart (default 500 ms without a token, 0 with one).
 *   - Each request gives up once its waits would pass SODA_RETRY_BUDGET_MS (default 30 min).
 *   - Other 5xx, 408, timeouts, network errors and a broken JSON body are retried the same way.
 *   - Any other 4xx (a bad query, 403, 404) fails at once: retrying cannot fix it.
 * With SODA_APP_TOKEN set the happy path is as fast as before (no delay, short backoff).
 * The token goes only in the X-App-Token header; it is never logged.
 */

const envMs = (env, k, d) => {
  const v = env[k] === undefined || env[k] === '' ? d : Number(env[k]);
  if (!Number.isFinite(v) || v < 0) throw new Error(`${k} must be a number of milliseconds >= 0`);
  return v;
};

/** Seconds or an HTTP date -> milliseconds from now, or null. */
export function retryAfterMs(value, now = Date.now()) {
  if (!value) return null;
  const s = Number(value);
  if (Number.isFinite(s)) return s >= 0 ? s * 1000 : null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}

/**
 * Returns getJSON(url, tries?). Options (all optional, for tests): token, env, log, stats
 * ({ requests, retries, throttled } counters, updated in place), fetch, sleep, now, random.
 */
export function createSodaFetch(opts = {}) {
  const env = opts.env || process.env;
  const token = opts.token ?? (env.SODA_APP_TOKEN || '');
  const log = opts.log || (() => {});
  const stats = opts.stats || {};
  for (const k of ['requests', 'retries', 'throttled']) stats[k] ||= 0;
  const doFetch = opts.fetch || ((...a) => fetch(...a));
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = opts.now || Date.now;
  const random = opts.random || Math.random;

  const TRIES = Math.max(1, Math.floor(envMs(env, 'SODA_TRIES', 10)));
  const BASE_GAP = envMs(env, 'SODA_DELAY_MS', token ? 0 : 500);
  const BACKOFF = token ? 2000 : 5000;
  const MAX_WAIT = envMs(env, 'SODA_MAX_WAIT_MS', token ? 60000 : 300000);
  const BUDGET = envMs(env, 'SODA_RETRY_BUDGET_MS', 30 * 60 * 1000);
  const MAX_GAP = Math.max(BASE_GAP, 10000);
  const TIMEOUT = envMs(env, 'SODA_TIMEOUT_MS', 10 * 60 * 1000);

  let gap = BASE_GAP;     // current steady gap between request starts
  let nextSlot = 0;       // earliest start of the next request
  let pausedUntil = 0;    // set by a throttle, honoured by every caller

  async function gate() {
    const t = now();
    const slot = Math.max(t, nextSlot, pausedUntil);
    nextSlot = slot + gap;
    if (slot > t) await sleep(slot - t);
  }

  return async function getJSON(url, tries = TRIES) {
    const headers = { Accept: 'application/json' };
    if (token) headers['X-App-Token'] = token;
    const start = now();
    for (let i = 1; ; i++) {
      await gate();
      stats.requests++;
      let ra = null, throttled = false, err;
      try {
        const res = await doFetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT) });
        if (res.ok) {
          const text = await res.text();
          let data;
          try { data = JSON.parse(text); } catch { throw new Error(`Bad JSON (${text.length} bytes): ${text.slice(0, 120)}`); }
          gap = gap * 0.9 < BASE_GAP + 50 ? BASE_GAP : gap * 0.9;
          return data;
        }
        const body = (await res.text().catch(() => '')).slice(0, 300);
        err = new Error(`HTTP ${res.status}: ${body}`);
        err.status = res.status;
        throttled = res.status === 429 || res.status === 503;
        if (!throttled && res.status < 500 && res.status !== 408) { err.fatal = true; throw err; }
        ra = retryAfterMs(res.headers.get('retry-after'), now());
      } catch (e) {
        if (e.fatal) throw e;
        err = e;
      }
      if (i >= tries) { err.message = `${err.message} (gave up after ${tries} tries)`; throw err; }
      const raw = Math.min(MAX_WAIT, BACKOFF * 2 ** (i - 1));
      let wait = Math.round(raw / 2 + random() * raw / 2);
      if (ra !== null) wait = Math.max(wait, ra + Math.round(random() * 1000));
      const used = now() - start;
      if (used + wait > BUDGET) {
        err.message = `${err.message} (gave up: retry budget ${Math.round(BUDGET / 1000)}s spent, server asked for ${Math.round(wait / 1000)}s more)`;
        throw err;
      }
      if (throttled) {
        stats.throttled++;
        gap = Math.min(MAX_GAP, Math.max(1000, gap * 2));
        pausedUntil = Math.max(pausedUntil, now() + wait);
      }
      stats.retries++;
      log(`  retry ${i}/${tries - 1} in ${Math.round(wait / 1000)}s${ra !== null ? ' (Retry-After)' : ''}, gap ${Math.round(gap)}ms (${err.message.slice(0, 120)})`);
      await sleep(wait);
    }
  };
}
