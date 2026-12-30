/**
 * Pure logic of the staged ("spread-out") weekly data build, kept apart from the GitHub calls in
 * stage-data.mjs so it can be unit-tested (scripts/tests/stage-lib.test.mjs).
 *
 * A cycle is one week's (or New Year's) data. It is split into parts, each fetched in its own run and
 * kept as two assets of a draft GitHub Release `stage-<cycle>`: part-<id>.tar.gz and, uploaded after it,
 * part-<id>.json (sha256, bytes, fetch times). A part is done when both assets are there. The cycle's
 * settings (anchor, deadline) are written once, in the release notes, when the cycle starts.
 *
 * Times are UTC. Defaults (owner decision 2026-12-30, was Saturday 00:00 to Tuesday 06:00): weekly window from
 * Wednesday 17:00 (12 pm Eastern in winter, 1 pm in summer) to Saturday 23:00;
 * New Year window January 1 00:00 to January 3 00:00 (it wins over a weekly window on those days).
 */
import { STATE_NAMES } from '../assets/js/states.js';

// The 56 places in build-data.mjs's US_CODES order (STATES=ALL): the order the one-shot build appends them in.
export const PLACES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME',
  'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN',
  'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'PR', 'GU', 'VI', 'AS', 'MP'];
if (PLACES.length !== 56 || [...PLACES].sort().join() !== Object.keys(STATE_NAMES).sort().join()) throw new Error('stage-lib PLACES and STATE_NAMES disagree');
export const STAGE_PREFIX = 'stage-';           // never "data-": every reader of data-* releases must ignore these
export const MARKERS = { published: 'published.json', guardFailed: 'guard-failed.json' };

/** Every part of a cycle, in the order they are handed out. schools is optional (as in the one-shot build). */
export function partIds(places = PLACES) {
  return ['global', ...places.map((st) => `data-${st}`), ...places.map((st) => `viol-${st}`), 'schools'];
}
export const isRequired = (id) => id !== 'schools';
export const assetNames = (id) => ({ tar: `part-${id}.tar.gz`, json: `part-${id}.json` });

const DAY = 864e5;
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const midnight = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export const DEFAULTS = {
  weekStartDow: 3,     // Wednesday
  weekStartHour: 17,   // 17:00 UTC = 12 pm Eastern (standard time; 1 pm during daylight time)
  weekHours: 78,       // Wednesday 17:00 + 78 h = Saturday 23:00 (the deadline)
  newYearHours: 48,    // January 1 00:00 + 48 h = January 3 00:00
  reportHours: 6,      // after a deadline, runs this long still report on the cycle (then: outside any window)
};

/**
 * The cycle a scheduled run at `now` works on: { id, kind, start, deadline, expired } or null.
 * New Year first, then the weekly window; an expired cycle (deadline passed less than reportHours ago)
 * is returned with expired: true so the run after the deadline can say whether the week was published.
 */
export function cycleAt(now, o = DEFAULTS) {
  const t = +now;
  const ny = new Date(Date.UTC(new Date(t).getUTCFullYear(), 0, 1));
  const nyEnd = +ny + o.newYearHours * 36e5;
  if (t >= +ny && t < nyEnd) return { id: `ny-${ny.getUTCFullYear()}`, kind: 'newyear', start: ny, deadline: new Date(nyEnd), expired: false };
  const h = (o.weekStartHour || 0) * 36e5;
  const day = midnight(new Date(t - h));
  const back = (day.getUTCDay() - o.weekStartDow + 7) % 7;
  const start = new Date(+day - back * DAY + h);
  const deadline = new Date(+start + o.weekHours * 36e5);
  const weekly = { id: `wk-${ymd(start)}`, kind: 'weekly', start, deadline };
  if (t < +deadline) return { ...weekly, expired: false };
  if (t < +ny + (o.newYearHours + o.reportHours) * 36e5) return { id: `ny-${ny.getUTCFullYear()}`, kind: 'newyear', start: ny, deadline: new Date(nyEnd), expired: true };
  if (t < +deadline + o.reportHours * 36e5) return { ...weekly, expired: true };
  return null;
}

/** A cycle started by hand outside any window: its own id, same length as a weekly window. */
export function manualCycle(now, o = DEFAULTS) {
  const start = midnight(new Date(now));
  return { id: `man-${ymd(start)}`, kind: 'manual', start, deadline: new Date(+now + o.weekHours * 36e5), expired: false };
}

/** ISO 8601 week of a date ("2026-W51"), the same rule as build-history.mjs (history files are per ISO week). */
export function isoWeek(d) {
  const x = midnight(new Date(d));
  x.setUTCDate(x.getUTCDate() + 4 - (x.getUTCDay() || 7));
  const y = x.getUTCFullYear();
  return `${y}-W${String(Math.ceil(((x - Date.UTC(y, 0, 1)) / DAY + 1) / 7)).padStart(2, '0')}`;
}

/** Data date of a data-YYYYMMDD-... tag as a Date, or null. */
export function tagDate(tag) {
  const m = /^data-(\d{4})(\d{2})(\d{2})-/.exec(tag || '');
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
}

/**
 * Does a published data-* release already cover this cycle? Weekly: one in the same ISO week as the
 * cycle start (history keeps one file per ISO week and never rewrites a saved week, so a second release
 * in that week is not made). New Year: one dated January 1 or later. Manual: one dated the cycle's day.
 * Returns the tag or ''.
 */
export function coveredBy(cycle, tags) {
  for (const tag of tags) {
    const d = tagDate(tag);
    if (!d) continue;
    if (cycle.kind === 'weekly' && isoWeek(d) === isoWeek(cycle.start)) return tag;
    if (cycle.kind === 'newyear' && +d >= +cycle.start) return tag;
    if (cycle.kind === 'manual' && +d === +cycle.start) return tag;
  }
  return '';
}

/** Release notes of a staging release: a line for people, then the settings as JSON in a comment. */
export function encodeNotes(cfg, extra = '') {
  return `Staging for the ${cfg.kind} data cycle ${cfg.cycle}: parts of the data build, fetched a few per run by weekly-data.yml. Never a data release: nothing reads stage-* releases. Anchor (data date) ${cfg.anchor}, deadline ${cfg.deadline}.${extra ? `\n\n${extra}` : ''}\n\n<!-- stage-config ${JSON.stringify(cfg)} -->`;
}
export function decodeNotes(body) {
  const m = /<!-- stage-config (\{.*?\}) -->/s.exec(body || '');
  if (!m) throw new Error('staging release has no stage-config in its notes');
  return JSON.parse(m[1]);
}

/** assets: [{ name, size, state? }] -> Set of done part ids. Both assets must be there, fully uploaded. */
export function doneParts(assets, ids = partIds()) {
  const ok = new Map(assets.filter((a) => !a.state || a.state === 'uploaded').map((a) => [a.name, a]));
  return new Set(ids.filter((id) => ok.has(assetNames(id).json) && ok.has(assetNames(id).tar)));
}

export const missingRequired = (done, ids = partIds()) => ids.filter((id) => isRequired(id) && !done.has(id));

/** Parts still to fetch, in hand-out order. data-<ST> needs the global part, so it waits until that is done. */
export function todoParts(done, ids = partIds()) {
  return ids.filter((id) => !done.has(id) && (done.has('global') || !id.startsWith('data-')));
}

/**
 * Split the to-do list over `shards` parallel jobs, round-robin, at most `perShard` each. Each job gets a
 * fixed list, so two jobs never fetch the same part. Returns [{ shard, parts: 'id id ...' }] (non-empty only).
 */
export function assign(todo, shards, perShard) {
  const out = Array.from({ length: Math.max(1, shards) }, (_, shard) => ({ shard, parts: [] }));
  todo.forEach((id, i) => { const s = out[i % out.length]; if (s.parts.length < perShard) s.parts.push(id); });
  return out.filter((s) => s.parts.length).map((s) => ({ shard: s.shard, parts: s.parts.join(' ') }));
}

/** Settings per cycle kind (overridable from the workflow env): parallel jobs, parts per job, minutes per job. */
export function runSettings(kind, env = {}) {
  const n = (k, d) => (Number(env[k]) > 0 ? Number(env[k]) : d);
  if (kind === 'newyear') return { shards: n('STAGE_NY_PARALLEL', 4), perShard: n('STAGE_NY_PARTS', 10), budgetMin: n('STAGE_NY_BUDGET_MIN', 15) };
  return { shards: n('STAGE_PARALLEL', 4), perShard: n('STAGE_PARTS', 6), budgetMin: n('STAGE_BUDGET_MIN', 40) };
}

/**
 * What a run should do. Inputs: now, event ('schedule' | 'workflow_dispatch'), mode ('auto' | 'oneshot' |
 * 'staged'), tokenSet, dataTags (published data-* tags), staging (null, or { cfg, assets }), restart, force.
 * Returns { action, cycle, reason, level } where action is one of:
 *   none      nothing to do (level 'notice'), or a problem to report (level 'error': the run fails)
 *   oneshot   build everything in one job (a token makes that fast; or asked for by hand)
 *   create    start the cycle's staging release, then fetch
 *   fetch     fetch parts of an existing cycle
 *   assemble  every required part is in: assemble, check and publish
 * The caller acts on `create` (then plans again) and fetches the global part before handing out the rest.
 */
export function decide({ now, event, mode = 'auto', tokenSet = false, dataTags = [], staging = null, restart = false, force = false, opts = DEFAULTS, ids = partIds() }) {
  const scheduled = event === 'schedule';
  let cycle = cycleAt(now, opts);
  const want = mode === 'auto' ? (tokenSet ? 'oneshot' : 'staged') : mode;
  if (scheduled && !cycle) return { action: 'none', level: 'notice', reason: 'outside the weekly and New Year windows' };
  if (!scheduled && (!cycle || cycle.expired)) cycle = manualCycle(now, opts);
  const covered = coveredBy(cycle, dataTags);
  if (cycle.expired) {
    if (covered) return { action: 'none', cycle, level: 'notice', reason: `${cycle.id} was published as ${covered}` };
    return { action: 'none', cycle, level: 'error', reason: `${cycle.id} missed its deadline (${cycle.deadline.toISOString()}): nothing was published this time and the previous data release stays live. Inspect the staging release ${STAGE_PREFIX}${cycle.id}; see CLAUDE.md "Staged weekly data".` };
  }
  if (scheduled && covered) return { action: 'none', cycle, level: 'notice', reason: `already published for ${cycle.id}: ${covered}` };
  if (want === 'oneshot') return { action: 'oneshot', cycle, reason: scheduled ? 'SODA_APP_TOKEN is set: one job builds everything' : 'one-shot asked for by hand' };
  if (!staging || restart) return { action: 'create', cycle, reason: restart && staging ? 'restart: new staging release, new anchor' : 'new cycle' };
  const names = new Set(staging.assets.map((a) => a.name));
  if (names.has(MARKERS.published)) return { action: 'none', cycle, level: 'notice', reason: `${cycle.id} is already published (staging release has ${MARKERS.published})` };
  const done = doneParts(staging.assets, ids);
  const missing = missingRequired(done, ids);
  if (!missing.length) {
    if (names.has(MARKERS.guardFailed) && !force) return { action: 'none', cycle, level: 'error', reason: `${cycle.id}: every part is in, but the release guard failed on it (${MARKERS.guardFailed}). Read that run's ::error:: lines; if FMCSA really changed that much, run: gh workflow run weekly-data.yml -f mode=staged -f force=true` };
    return { action: 'assemble', cycle, reason: 'every required part is in' };
  }
  if (+now >= Date.parse(staging.cfg.deadline)) return { action: 'none', cycle, level: 'error', reason: `${cycle.id} missed its deadline with ${missing.length} parts missing (${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', ...' : ''}): nothing is published and the previous release stays live` };
  return { action: 'fetch', cycle, done, missing, reason: `${done.size} parts done, ${missing.length} required to go` };
}

/** attempt-<id>.json: written when a part fails (attempt count, last error), so the next runs can see it. */
export const attemptName = (id) => `attempt-${id}.json`;

/**
 * Parts that failed before go after the ones never tried (stable otherwise), so one place throttled for hours
 * does not hold back the rest. The global part stays first: every data-<ST> part waits for it.
 */
export function orderByAttempts(todo, attempts = {}) {
  return todo.map((id, i) => [id, i]).sort((a, b) => (a[0] === 'global') ? -1 : (b[0] === 'global') ? 1
    : ((attempts[a[0]] || 0) - (attempts[b[0]] || 0)) || a[1] - b[1]).map((x) => x[0]);
}

/**
 * Expected finish from the pace so far: parts done since the anchor, extrapolated linearly. Returns
 * { eta: Date|null, onTime: boolean|null } (null when nothing is done yet).
 */
export function estimate(done, total, anchor, now, deadline) {
  if (!done) return { eta: null, onTime: null };
  if (done >= total) return { eta: new Date(now), onTime: true };
  const per = (+now - +new Date(anchor)) / done;
  const eta = new Date(+now + per * (total - done));
  return { eta, onTime: +eta <= +new Date(deadline) };
}
