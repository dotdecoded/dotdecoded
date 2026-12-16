#!/usr/bin/env node
/**
 * Staged ("spread-out") weekly data build: the data build in resumable parts, a few per run, kept in a
 * draft GitHub Release `stage-<cycle>` until every part is in, then assembled into the same data/ a
 * one-shot build writes. Works without a Socrata app token: each run is short and starts on a fresh
 * runner (fresh IP), so throttling is spread out instead of piling up in one long job.
 * Owner decision 2026-12-16. Driven by .github/workflows/weekly-data.yml; the rules live in stage-lib.mjs.
 *
 * Parts (114): global (national averages, OOS orders, dataset dates, licensing reach, Motus pull),
 * data-<ST> x 56 (build-data.mjs BUILD_PHASE=state; needs global), viol-<ST> x 56 (build-violations.mjs
 * VIOL_PARTS_ONLY=1), schools (build-schools.mjs; optional, as in the one-shot build). Each part is
 * part-<id>.tar.gz plus part-<id>.json (sha256, bytes, fetch start and end), uploaded in that order.
 *
 * Commands (GH_TOKEN and GITHUB_REPOSITORY from the environment, as in Actions):
 *   plan                     decide what this run does (stage-lib decide()); starts the cycle and fetches
 *                            the global part when needed; writes action, tag, anchor, matrix to GITHUB_OUTPUT
 *                            env: EVENT, MODE (auto|oneshot|staged), TOKEN_SET (1/0), RESTART, FORCE (true/false)
 *   fetch <tag> <id>...      fetch these parts in order, upload each when done; stops starting new parts
 *                            after STAGE_BUDGET_MIN minutes; a part is killed after STAGE_PART_TIMEOUT_MIN
 *   status <tag>             complete=true|false to GITHUB_OUTPUT
 *   assemble <tag> <dataDir> download every part, check sha256, unpack, run the build-data assembly, the
 *                            violations combine and schools: writes the complete <dataDir>
 *   mark <tag> <published|guard-failed> [text]   leave a marker asset on the staging release
 *   prune                    delete stage-* drafts whose deadline passed more than STAGE_KEEP_DAYS (7) ago
 * A failed part never fails the run and never loses finished parts: it leaves attempt-<id>.json (attempts, last
 * error), later runs hand it out after the parts never tried, and the job stops starting parts after a failure
 * (usually this runner's IP is throttled; the next run gets a fresh runner; STAGE_STOP_ON_FAIL=0 keeps going).
 * Without a token, a part gives up a request after 6 minutes of throttling (SODA_RETRY_BUDGET_MS) instead of 30.
 * Local test: STAGE_LOCAL_DIR=<folder> keeps "releases" as folders there instead of calling GitHub;
 * STAGE_PLACES=VT,RI,DE builds a cycle of those places only (never for a release: the guard needs all 56).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from './stage-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const WORK = path.resolve(env.STAGE_WORK || path.join(env.RUNNER_TEMP || os.tmpdir(), 'stage'));
const output = (k, v) => { if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `${k}=${v}\n`); log(`output ${k}=${v}`); };
const summary = (md) => { if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${md}\n`); };
// STAGE_PLACES (tests only): a few places instead of all 56, e.g. VT,RI,DE.
const PLACES = env.STAGE_PLACES ? env.STAGE_PLACES.split(',') : S.PLACES;
const IDS = S.partIds(PLACES);
const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// ---------------------------------------------------------------- release store (GitHub, or a local folder for tests)

const gh = (args, opts = {}) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'], ...opts });

const githubStore = {
  /** Every release (drafts included: the token can see them), lightest fields only. */
  list() {
    const out = gh(['api', '--paginate', `repos/${env.GITHUB_REPOSITORY}/releases?per_page=100`, '--jq',
      '.[] | {tag: .tag_name, draft: .draft, body: (.body // ""), assets: [.assets[] | {name, size, state}]}']);
    return out.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  },
  get(tag) { return this.list().find((r) => r.tag === tag && r.draft) || null; },
  create(tag, notes) {
    const f = path.join(WORK, 'notes.md'); fs.mkdirSync(WORK, { recursive: true }); fs.writeFileSync(f, notes);
    gh(['release', 'create', tag, '--draft', '--target', env.GITHUB_SHA || 'main', '--title', `Staging ${tag.slice(S.STAGE_PREFIX.length)} (parts, not a data release)`, '--notes-file', f]);
  },
  upload(tag, file) { gh(['release', 'upload', tag, file, '--clobber']); },
  download(tag, pattern, dir) { fs.mkdirSync(dir, { recursive: true }); gh(['release', 'download', tag, '--pattern', pattern, '--dir', dir, '--clobber']); },
  remove(tag) { gh(['release', 'delete', tag, '--yes']); },
};

function localStore(dir) {
  const rel = (tag) => path.join(dir, tag);
  return {
    list() {
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).map((tag) => {
        const r = JSON.parse(fs.readFileSync(path.join(rel(tag), '.release.json'), 'utf8'));
        const assets = fs.readdirSync(rel(tag)).filter((f) => f !== '.release.json').map((name) => ({ name, size: fs.statSync(path.join(rel(tag), name)).size, state: 'uploaded' }));
        return { ...r, tag, assets };
      });
    },
    get(tag) { return this.list().find((r) => r.tag === tag && r.draft) || null; },
    create(tag, notes) { fs.mkdirSync(rel(tag), { recursive: true }); fs.writeFileSync(path.join(rel(tag), '.release.json'), JSON.stringify({ draft: !tag.startsWith('data-'), body: notes })); },
    upload(tag, file) { fs.copyFileSync(file, path.join(rel(tag), path.basename(file))); },
    download(tag, pattern, out) {
      fs.mkdirSync(out, { recursive: true });
      const re = new RegExp(`^${pattern.replace(/[.]/g, '\\.').replace(/\*/g, '.*')}$`);
      for (const f of fs.readdirSync(rel(tag))) if (re.test(f)) fs.copyFileSync(path.join(rel(tag), f), path.join(out, f));
    },
    remove(tag) { fs.rmSync(rel(tag), { recursive: true, force: true }); },
  };
}
const store = env.STAGE_LOCAL_DIR ? localStore(path.resolve(env.STAGE_LOCAL_DIR)) : githubStore;

const stagingOf = (tag) => {
  const r = store.get(tag);
  return r ? { tag, cfg: S.decodeNotes(r.body), assets: r.assets } : null;
};
const dataTags = (list) => list.filter((r) => !r.draft && r.tag.startsWith('data-')).map((r) => r.tag);

// ---------------------------------------------------------------- failed attempts (attempt-<id>.json assets)

/** Part id -> failed attempts so far, for the parts still missing. Only the small attempt files are downloaded. */
function attemptsOf(staging) {
  const done = S.doneParts(staging.assets, IDS);
  const want = IDS.filter((id) => !done.has(id) && staging.assets.some((a) => a.name === S.attemptName(id)));
  if (!want.length) return {};
  const dir = path.join(WORK, 'attempts');
  fs.rmSync(dir, { recursive: true, force: true });
  try { store.download(staging.tag, 'attempt-*', dir); } catch { return {}; }
  const out = {};
  for (const id of want) { try { out[id] = JSON.parse(fs.readFileSync(path.join(dir, S.attemptName(id)), 'utf8')).attempts || 1; } catch { /* unreadable: count as none */ } }
  return out;
}
function recordAttempt(staging, id, error) {
  const n = (attemptsOf(staging)[id] || 0) + 1;
  fs.mkdirSync(WORK, { recursive: true });
  const f = path.join(WORK, S.attemptName(id));
  fs.writeFileSync(f, JSON.stringify({ id, attempts: n, lastError: String(error).slice(0, 500), at: new Date().toISOString(), run: env.GITHUB_RUN_ID || null }));
  try { store.upload(staging.tag, f); } catch (e) { log(`  could not record the attempt: ${e.message.slice(0, 120)}`); }
  return n;
}

// ---------------------------------------------------------------- one part

/** Run a node script with a time limit; true when it exits 0. */
function runNode(args, extraEnv, minutes) {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env: { ...env, ...extraEnv }, timeout: minutes * 60000, killSignal: 'SIGKILL' });
  if (r.error?.code === 'ETIMEDOUT' || r.signal) log(`  timed out or killed after ${minutes} min (${r.signal || r.error.code})`);
  return r.status === 0;
}

let lastFailure = '';
/** Fetch one part into WORK/root, pack it, upload tar then sidecar. Returns true on success. */
function fetchPart(tag, cfg, id, minutes) {
  const root = path.join(WORK, 'root');
  fs.mkdirSync(root, { recursive: true });
  // Throttled for a few minutes on this runner's IP: give up the part (the next run, on a fresh runner, retries
  // it) rather than wait out soda-fetch's 30 minute budget. A token is throttled per token, not per IP.
  const common = {
    BUILD_ANCHOR: cfg.anchor,
    SODA_RETRY_BUDGET_MS: env.SODA_RETRY_BUDGET_MS || (env.SODA_APP_TOKEN ? '' : String(6 * 60000)),
    SODA_MAX_WAIT_MS: env.SODA_MAX_WAIT_MS || (env.SODA_APP_TOKEN ? '' : '120000'),
  };
  const start = new Date().toISOString();
  let ok, entries;
  if (id === 'global') {
    ok = runNode(['scripts/build-data.mjs'], { ...common, BUILD_PHASE: 'global', BUILD_PARTS_DIR: root }, minutes);
    entries = ['global'];
  } else if (id.startsWith('data-')) {
    if (!fs.existsSync(path.join(root, 'global', 'global.json'))) unpackParts(tag, ['global'], root);
    ok = runNode(['scripts/build-data.mjs'], { ...common, BUILD_PHASE: 'state', STATES: id.slice(5), BUILD_PARTS_DIR: root }, minutes);
    entries = [id];
  } else if (id.startsWith('viol-')) {
    const st = id.slice(5);
    ok = runNode(['--max-old-space-size=1024', 'scripts/build-violations.mjs'], { ...common, STATES: st, VIOL_PARTS_DIR: path.join(root, 'viol'), VIOL_PARTS_ONLY: '1', RESUME: '' }, minutes);
    entries = [`viol/${st}.json`, `viol/${st}.carriers.ndjson`];
  } else if (id === 'schools') {
    fs.rmSync(path.join(root, 'schools-data'), { recursive: true, force: true });
    ok = runNode(['scripts/build-schools.mjs', path.join(root, 'schools-data')], {}, minutes);
    if (ok) { fs.rmSync(path.join(root, 'schools'), { recursive: true, force: true }); fs.renameSync(path.join(root, 'schools-data', 'schools'), path.join(root, 'schools')); }
    entries = ['schools'];
  } else throw new Error(`unknown part ${id}`);
  if (!ok) { lastFailure = `${id}: build exited with an error (see the log of run ${env.GITHUB_RUN_ID || 'local'})`; return false; }
  const end = new Date().toISOString();
  const names = S.assetNames(id);
  const tar = path.join(WORK, names.tar), side = path.join(WORK, names.json);
  execFileSync('tar', ['-czf', tar, '-C', root, ...entries]);
  const meta = { id, cycle: cfg.cycle, anchor: cfg.anchor, bytes: fs.statSync(tar).size, sha256: sha256(tar), fetch: { start, end }, run: env.GITHUB_RUN_ID || null };
  fs.writeFileSync(side, JSON.stringify(meta));
  store.upload(tag, tar);   // the tar first: the sidecar's presence means the tar is complete
  store.upload(tag, side);
  fs.rmSync(tar); fs.rmSync(side);
  log(`  ${id}: uploaded ${(meta.bytes / 1e6).toFixed(1)} MB, fetched ${start} to ${end}`);
  return true;
}

/** Download parts (tar + sidecar), check the sha256, unpack into root. */
function unpackParts(tag, ids, root) {
  const dl = path.join(WORK, 'dl');
  fs.rmSync(dl, { recursive: true, force: true });
  if (ids.length > 10) store.download(tag, 'part-*', dl);
  else for (const id of ids) { store.download(tag, S.assetNames(id).tar, dl); store.download(tag, S.assetNames(id).json, dl); }
  const sidecars = {};
  fs.mkdirSync(root, { recursive: true });
  for (const id of ids) {
    const n = S.assetNames(id);
    const side = JSON.parse(fs.readFileSync(path.join(dl, n.json), 'utf8'));
    const file = path.join(dl, n.tar);
    if (sha256(file) !== side.sha256) throw new Error(`${n.tar}: sha256 does not match ${n.json}; re-fetch the part (delete both assets)`);
    execFileSync('tar', ['-xzf', file, '-C', root]);
    fs.rmSync(file);
    sidecars[id] = side;
  }
  return sidecars;
}

// ---------------------------------------------------------------- commands

function progressLine(staging) {
  const done = S.doneParts(staging.assets, IDS);
  const missing = S.missingRequired(done, IDS);
  const req = IDS.filter(S.isRequired).length;
  const { eta, onTime } = S.estimate(req - missing.length, req, staging.cfg.anchor, new Date(), staging.cfg.deadline);
  const pace = eta ? `; at this pace every part is in around ${eta.toISOString().slice(0, 16).replace('T', ' ')} UTC${onTime ? '' : `, AFTER the deadline ${staging.cfg.deadline.slice(0, 16).replace('T', ' ')} UTC`}` : '';
  const tries = Object.entries(attemptsOf(staging)).map(([id, n]) => `${id} x${n}`);
  return `${done.size} of ${IDS.length} parts done; ${missing.length} required to go${missing.length ? ` (${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ', ...' : ''})` : ''}${pace}${tries.length ? `; failed before: ${tries.slice(0, 12).join(', ')}` : ''}`;
}

function plan() {
  const now = new Date();
  const list = store.list();
  const args = { now, event: env.EVENT || 'workflow_dispatch', mode: env.MODE || 'auto', tokenSet: env.TOKEN_SET === '1', dataTags: dataTags(list), restart: env.RESTART === 'true', force: env.FORCE === 'true', ids: IDS };
  const tagFor = (c) => `${S.STAGE_PREFIX}${c.id}`;
  // First pass finds the cycle (window, New Year or by hand), the second one reads its staging release.
  let d = S.decide({ ...args, staging: null });
  const cycle = d.cycle;
  if (cycle && ['create', 'fetch', 'assemble'].includes(d.action)) d = S.decide({ ...args, staging: stagingOf(tagFor(cycle)) });
  if (d.action === 'create') {
    const tag = tagFor(cycle);
    if (store.get(tag)) { log(`restart: deleting ${tag}`); store.remove(tag); }
    const cfg = { v: 1, cycle: cycle.id, kind: cycle.kind, anchor: now.toISOString(), deadline: cycle.deadline.toISOString() };
    store.create(tag, S.encodeNotes(cfg));
    log(`started ${tag}: anchor ${cfg.anchor}, deadline ${cfg.deadline}`);
    d = S.decide({ ...args, restart: false, staging: stagingOf(tag) });
  }
  const tag = d.cycle ? tagFor(d.cycle) : '';
  output('action', d.action);
  output('tag', tag);
  output('cycle', d.cycle?.id || '');
  const msg = `${d.action}: ${d.reason}`;
  if (d.level === 'error') console.log(`::error::${msg}`); else log(msg);
  summary(`### Weekly data plan\n\n${d.cycle ? `Cycle \`${d.cycle.id}\` (${d.cycle.kind}), deadline ${d.cycle.deadline.toISOString()}. ` : ''}**${d.action}**: ${d.reason}`);
  if (d.action === 'fetch') {
    const staging = stagingOf(tag);
    output('anchor', staging.cfg.anchor);
    let done = S.doneParts(staging.assets, IDS);
    // The global part first, here: every data-<ST> part needs it.
    if (!done.has('global')) {
      log('fetching the global part first');
      if (!fetchPart(tag, staging.cfg, 'global', Number(env.STAGE_PART_TIMEOUT_MIN) || 100)) console.log('::warning::global part failed: only violations and schools parts this run');
      done = S.doneParts(stagingOf(tag).assets, IDS);
    }
    const set = S.runSettings(d.cycle.kind, env);
    const matrix = S.assign(S.orderByAttempts(S.todoParts(done, IDS), attemptsOf(stagingOf(tag))), set.shards, set.perShard);
    output('budget', set.budgetMin);
    output('work', matrix.length ? 'true' : 'false');
    output('matrix', JSON.stringify(matrix.length ? matrix : [{ shard: 0, parts: '' }]));
    summary(`\n${progressLine(stagingOf(tag))}. This run: ${matrix.map((m) => `job ${m.shard}: ${m.parts}`).join('; ') || 'nothing to hand out'}.`);
  }
  if (d.level === 'error') process.exitCode = 1;
}

function fetchCmd(tag, ids) {
  const staging = stagingOf(tag);
  if (!staging) throw new Error(`no staging release ${tag}`);
  const budget = (Number(env.STAGE_BUDGET_MIN) || 40) * 60000;
  const partMin = Number(env.STAGE_PART_TIMEOUT_MIN) || 100;
  const t0 = Date.now();
  const res = { ok: [], failed: [], skipped: [] };
  let stop = '';
  for (const id of ids) {
    if (stop || Date.now() - t0 > budget) { res.skipped.push(id); continue; }
    if (S.doneParts(stagingOf(tag).assets, IDS).has(id)) { log(`${id}: already done`); continue; }
    log(`=== part ${id} ===`);
    let ok = false;
    lastFailure = '';
    try { ok = fetchPart(tag, staging.cfg, id, partMin); } catch (e) { lastFailure = e.message; }
    (ok ? res.ok : res.failed).push(id);
    if (!ok) {
      const n = recordAttempt(staging, id, lastFailure);
      console.log(`::warning::part ${id} failed (attempt ${n}): ${lastFailure.slice(0, 200)}. Finished parts are kept; a later run retries it.`);
      // Usually this runner's IP is throttled: stop here, the next run starts on a fresh runner.
      if (env.STAGE_STOP_ON_FAIL !== '0') stop = id;
    }
  }
  log(`done: ${res.ok.length} ok, ${res.failed.length} failed, ${res.skipped.length} left for later (${Math.round((Date.now() - t0) / 60000)} min)`);
  summary(`Parts fetched: ${res.ok.join(' ') || 'none'}${stop ? ` (stopped after ${stop} failed)` : ''}${res.failed.length ? `; failed: ${res.failed.join(' ')}` : ''}${res.skipped.length ? `; left for a later run (time budget): ${res.skipped.join(' ')}` : ''}.`);
  // A failed part never fails the run: finished parts are kept and the deadline run reports a missed week.
}

function status(tag) {
  const staging = stagingOf(tag);
  const missing = staging ? S.missingRequired(S.doneParts(staging.assets, IDS), IDS) : ['(no staging release)'];
  output('complete', missing.length ? 'false' : 'true');
  if (staging) { output('anchor', staging.cfg.anchor); log(progressLine(staging)); summary(`\n${progressLine(staging)}.`); }
}

function assemble(tag, dataDir) {
  const staging = stagingOf(tag);
  if (!staging) throw new Error(`no staging release ${tag}`);
  const done = S.doneParts(staging.assets, IDS);
  const missing = S.missingRequired(done, IDS);
  if (missing.length) throw new Error(`${tag}: ${missing.length} parts missing (${missing.join(', ')})`);
  const { anchor } = staging.cfg;
  const root = path.join(WORK, 'assemble');
  fs.rmSync(root, { recursive: true, force: true });
  const ids = IDS.filter((id) => done.has(id));
  const side = unpackParts(tag, ids, root);
  for (const [id, s] of Object.entries(side)) if (s.anchor !== anchor) throw new Error(`${id} was fetched for anchor ${s.anchor}, the cycle's is ${anchor}`);
  const fetchLog = Object.fromEntries(Object.entries(side).filter(([id]) => !id.startsWith('data-') && id !== 'global').map(([id, s]) => [id, s.fetch]));
  fs.writeFileSync(path.join(root, 'fetch-log.json'), JSON.stringify(fetchLog));
  const out = path.resolve(dataDir);
  const inRepo = out === path.join(ROOT, 'data');
  const big = Number(env.STAGE_ASSEMBLE_TIMEOUT_MIN) || 90;
  // build-data: national lists, carrier shards, MC files, search, meta.json, build.json; swapped into data/.
  if (!runNode(['scripts/build-data.mjs'], {
    BUILD_PHASE: 'assemble', BUILD_PARTS_DIR: root, STATES: env.STAGE_PLACES ? PLACES.join(',') : 'ALL', BUILD_ANCHOR: anchor,
    BUILD_FETCH_LOG: path.join(root, 'fetch-log.json'), ...(inRepo ? {} : { BUILD_OUT_DIR: out }),
  }, big)) throw new Error('build-data assembly failed');
  // Violations: every part is there, so the combine fetches nothing but code descriptions and dataset dates.
    if (!runNode(['--max-old-space-size=1024', 'scripts/build-violations.mjs'], {
    STATES: PLACES.join(','), VIOL_PARTS_DIR: path.join(root, 'viol'), VIOL_OUT_DIR: path.join(out, 'viol'),
    RESUME: '1', NATIONAL_STATES: PLACES.join(','), BUILD_ANCHOR: anchor, VIOL_PARTS_ONLY: '',
  }, big)) throw new Error('violations combine failed');
  // Schools: the staged part if it made it, else one try now; without either the release ships without
  // data/schools and a warning, exactly like the one-shot build.
  fs.rmSync(path.join(out, 'schools'), { recursive: true, force: true });
  if (fs.existsSync(path.join(root, 'schools'))) fs.cpSync(path.join(root, 'schools'), path.join(out, 'schools'), { recursive: true });
  else if (!runNode(['scripts/build-schools.mjs', out], {}, 20)) {
    console.log('::warning::build-schools failed: this release has no data/schools, so the CDL school pages are skipped until the next good run');
    fs.rmSync(path.join(out, 'schools'), { recursive: true, force: true });
  }
  log(`assembled ${tag} into ${out}`);
}

function mark(tag, what, text = '') {
  const name = what === 'published' ? S.MARKERS.published : what === 'guard-failed' ? S.MARKERS.guardFailed : null;
  if (!name) throw new Error('mark: published or guard-failed');
  fs.mkdirSync(WORK, { recursive: true });
  const f = path.join(WORK, name);
  fs.writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), run: env.GITHUB_RUN_ID || null, text }));
  store.upload(tag, f);
}

function prune() {
  const keepMs = (Number(env.STAGE_KEEP_DAYS) || 7) * 864e5;
  for (const r of store.list()) {
    if (!r.draft || !r.tag.startsWith(S.STAGE_PREFIX)) continue;
    let cfg; try { cfg = S.decodeNotes(r.body); } catch { continue; }
    if (Date.now() - Date.parse(cfg.deadline) > keepMs) { log(`delete ${r.tag} (deadline ${cfg.deadline})`); store.remove(r.tag); }
  }
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (cmd === 'plan') plan();
  else if (cmd === 'fetch') fetchCmd(rest[0], rest.slice(1).join(' ').split(/\s+/).filter(Boolean));
  else if (cmd === 'status') status(rest[0]);
  else if (cmd === 'assemble') assemble(rest[0], rest[1] || path.join(ROOT, 'data'));
  else if (cmd === 'mark') mark(rest[0], rest[1], rest.slice(2).join(' '));
  else if (cmd === 'prune') prune();
  else { console.error('usage: stage-data.mjs plan | fetch <tag> <id>... | status <tag> | assemble <tag> [dataDir] | mark <tag> <what> | prune'); process.exitCode = 2; }
} catch (e) {
  console.error(e);
  console.log(`::error::stage-data ${cmd}: ${e.message.slice(0, 500)}`);
  process.exitCode = 1;
}
