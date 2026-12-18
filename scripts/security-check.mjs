#!/usr/bin/env node
// Security check (docs/SECURITY.md). Offline by default: reads a built site and this repository, prints findings,
// exits 1 on any error (warnings and notes never fail). --live is report only.
// Usage:
//   node scripts/security-check.mjs <siteDir>        built site (after build-fixed, build-pages, build-sitemaps)
//   node scripts/security-check.mjs                  the repository's own fixed pages (unbuilt) plus repo checks
//   node scripts/security-check.mjs --live https://dotdecoded.com   HTTPS redirect, HSTS and security headers
// Errors (built HTML): inline event handlers (onclick=...), javascript:, data: or any other non-http(s) link or
//   source, target=_blank without rel noopener, external scripts, stylesheets or frames not on ALLOW_EXTERNAL,
//   a meta refresh to another site.
// Errors (.github/workflows): no permissions: block (top level or on every job), pull_request_target, a secret
//   echoed or printed in a run line, an untrusted event field (issue title, PR body, head_ref, ...) put straight
//   into a run line.
// Warnings: actions not pinned to a commit SHA (first-party actions/* listed as notes), a secret interpolated
//   straight into a run line instead of through env, HTML template literals in assets/js that put a data field
//   (name, dba, city, url, ...) into the HTML without esc() (hits read by hand and found safe: REVIEWED, notes).
// The rule functions are exported for scripts/tests/security-check.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Hosts whose scripts, stylesheets or frames a page may load. Empty: the site loads only its own files
 *  (analytics is the first-party sender assets/js/ga.js; data is fetched, never loaded as a script). */
export const ALLOW_EXTERNAL = [];
/** Link schemes a page may use. Everything else (javascript:, data:, vbscript:, file:, blob:, ...) fails. */
const OK_SCHEMES = new Set(['http', 'https', 'mailto']);

const decodeEntities = (s) => s
  .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&(colon|tab|newline|amp|quot|apos|lt|gt);/gi, (_, n) => ({ colon: ':', tab: '\t', newline: '\n', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }[n.toLowerCase()]));

/** The scheme of a URL as a browser would read it (entities decoded, control characters and spaces dropped), or ''. */
export function schemeOf(raw) {
  const s = decodeEntities(String(raw || '')).replace(/[\u0000-\u0020\u007f]/g, '');
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  return m ? m[1].toLowerCase() : '';
}
const hostOf = (u) => { try { return new URL(u.startsWith('//') ? `https:${u}` : u).host.toLowerCase(); } catch { return ''; } };
const isExternal = (u) => /^(https?:)?\/\//i.test(String(u || '').trim());

/** Attributes of one start tag: [[name, value]] (value '' when bare). */
function attrsOf(tag) {
  const out = [];
  const re = /\s([^\s"'<>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g;
  let m;
  const body = tag.replace(/^<[^\s>]+/, '').replace(/\/?>$/, '');
  while ((m = re.exec(` ${body}`))) out.push([m[1].toLowerCase(), m[2] ? m[2].replace(/^["']|["']$/g, '') : '']);
  return out;
}

/**
 * Findings for one HTML page: [{ level: 'error'|'warn'|'note', rule, file, text }]. Script and style bodies and
 * comments are skipped (the start tags are kept), so code that builds HTML is not read as markup.
 */
export function htmlFindings(html, file = '') {
  const out = [];
  const add = (level, rule, text) => out.push({ level, rule, file, text });
  let inline = 0;
  const src = String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi, (_, open, body) => {
      if (!/\bsrc\s*=/i.test(open) && !/type\s*=\s*["']?(application\/ld\+json|importmap|application\/json)/i.test(open) && body.trim()) inline++;
      return `${open}</script>`;
    })
    .replace(/(<style\b[^>]*>)[\s\S]*?<\/style\s*>/gi, '$1</style>');
  for (const m of src.matchAll(/<([a-z][a-z0-9-]*)\b[^>]*>/gi)) {
    const tag = m[0], name = m[1].toLowerCase(), attrs = attrsOf(tag), get = (k) => attrs.find(([n]) => n === k)?.[1];
    for (const [n, v] of attrs) {
      if (/^on[a-z]+$/.test(n)) add('error', 'inline-handler', `<${name} ${n}="${v.slice(0, 60)}">`);
      if (['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'data', 'background', 'cite'].includes(n)) {
        const sc = schemeOf(v);
        // data: only as an image (the inline SVG favicon, <img>): never a link, script or frame.
        const img = sc === 'data' && /^data:image\//i.test(v.trim()) && (name === 'img' || name === 'source' || name === 'link' && /\bicon\b/i.test(get('rel') || ''));
        if (sc && !OK_SCHEMES.has(sc) && !img) add('error', 'bad-scheme', `<${name} ${n}="${v.slice(0, 80)}">`);
      }
      if (n === 'srcset' && v.split(',').some((p) => { const sc = schemeOf(p.trim()); return sc && !OK_SCHEMES.has(sc); })) add('error', 'bad-scheme', `<${name} srcset="${v.slice(0, 80)}">`);
    }
    const target = get('target');
    if (target != null && target.toLowerCase() === '_blank') {
      const rel = (get('rel') || '').toLowerCase().split(/\s+/);
      if (!rel.includes('noopener') && !rel.includes('noreferrer')) add('error', 'blank-no-noopener', tag.slice(0, 140));
    }
    const ext = name === 'script' ? get('src') : name === 'iframe' || name === 'frame' || name === 'embed' ? get('src')
      : name === 'object' ? get('data') : name === 'link' && /\b(stylesheet|modulepreload|preload|import)\b/i.test(get('rel') || '') ? get('href') : null;
    if (ext && isExternal(ext) && !ALLOW_EXTERNAL.includes(hostOf(ext))) add('error', 'external-resource', `<${name}> loads ${ext.slice(0, 100)}`);
    if (name === 'meta' && /refresh/i.test(get('http-equiv') || '')) {
      const url = /url\s*=\s*(.+)$/i.exec(get('content') || '')?.[1]?.trim().replace(/^["']|["']$/g, '') || '';
      if (isExternal(url) || schemeOf(url)) add('error', 'refresh-offsite', `meta refresh to ${url.slice(0, 100)}`);
    }
  }
  if (inline) add('note', 'inline-script', `${inline} inline script${inline === 1 ? '' : 's'} (a CSP would need their hashes)`);
  return out;
}

const UNTRUSTED = /\$\{\{\s*(github\.(head_ref|event\.(issue\.(title|body)|pull_request\.(title|body|head\.(ref|label))|comment\.body|review\.body|review_comment\.body|discussion\.(title|body)|head_commit\.(message|author\.(name|email))|commits|pages|client_payload|workflow_run\.(head_branch|display_title|head_commit))))/;

/**
 * Findings for one workflow file. A light line reader, not a YAML parser: it knows top-level `on:`, `permissions:`
 * and `jobs:`, each job's own `permissions:`, `uses:` lines, `run:` lines and blocks, and env names set from
 * secrets (or github.token) anywhere in the file.
 */
export function workflowFindings(yml, file = '') {
  const out = [];
  const add = (level, rule, text, line) => out.push({ level, rule, file: line ? `${file}:${line}` : file, text });
  const lines = String(yml).split('\n');
  const top = (k) => lines.some((l) => new RegExp(`^${k}:`).test(l));
  // Jobs: keys two spaces in under jobs:, and whether each has permissions:.
  const jobs = [];
  let inJobs = false;
  lines.forEach((l, i) => {
    if (/^jobs:/.test(l)) { inJobs = true; return; }
    if (/^\S/.test(l)) inJobs = false;
    if (!inJobs) return;
    const j = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(l);
    if (j) jobs.push({ name: j[1], perms: false, line: i + 1 });
    else if (jobs.length && /^ {4}permissions:/.test(l)) jobs[jobs.length - 1].perms = true;
  });
  if (!top('permissions')) {
    const bare = jobs.filter((j) => !j.perms);
    if (!jobs.length || bare.length) add('error', 'no-permissions', `no top-level permissions: and job(s) without one: ${bare.map((j) => j.name).join(', ') || '(no jobs found)'}`);
  }
  // Triggers: `on: [a, b]`, `on: a` or a block under on:.
  let onText = '';
  for (let i = 0; i < lines.length; i++) {
    if (!/^(on|"on"|'on'):/.test(lines[i])) continue;
    onText = lines[i];
    for (let k = i + 1; k < lines.length && !/^\S/.test(lines[k]); k++) onText += `\n${lines[k]}`;
  }
  if (/\bpull_request_target\b/.test(onText)) add('error', 'pull-request-target', 'runs on pull_request_target (forks get a write token and secrets)');
  // Env names that carry a secret.
  const secretVars = new Set();
  for (const l of lines) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*):\s*\$\{\{\s*(secrets\.[A-Za-z0-9_]+|github\.token)\s*\}\}/.exec(l); // the value itself, not a test of it
    if (m) secretVars.add(m[1]);
  }
  // run: lines, single line or block (lines indented deeper than the run: key).
  const runLines = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const ind = m[1].length;
    if (m[2] && !/^[|>][-+]?\s*$/.test(m[2])) { runLines.push([m[2], i + 1]); continue; }
    for (let k = i + 1; k < lines.length; k++) {
      if (lines[k].trim() && lines[k].search(/\S/) <= ind) break;
      runLines.push([lines[k], k + 1]);
    }
  }
  for (const [l, n] of runLines) {
    const code = l.replace(/^\s*#.*$/, '');
    if (!code.trim()) continue;
    const prints = /(^|[;&|(]\s*|\s)(echo|printf|print)\b/.test(code);
    if (/\$\{\{\s*secrets\./.test(code)) {
      if (prints) add('error', 'secret-echo', `prints a secret: ${code.trim().slice(0, 120)}`, n);
      else add('warn', 'secret-inline', `secret put straight into a run line (pass it through env:): ${code.trim().slice(0, 120)}`, n);
    }
    if (prints) {
      for (const v of secretVars) {
        // An echo that only tests the variable ([ -z "$X" ] && echo ...) prints nothing secret: look at the echo's own words.
        const said = code.slice(code.search(/\b(echo|printf|print)\b/));
        if (new RegExp(`\\$\\{?${v}\\b`).test(said)) add('error', 'secret-echo', `prints $${v} (set from a secret): ${code.trim().slice(0, 120)}`, n);
      }
    }
    if (/\bset\s+-[a-z]*x/.test(code) && secretVars.size) add('warn', 'set-x', `set -x in a workflow that holds secrets (${[...secretVars].join(', ')}): traces can print them`, n);
    if (UNTRUSTED.test(code)) add('error', 'script-injection', `untrusted event text put straight into a run line: ${code.trim().slice(0, 120)}`, n);
  }
  // Actions: pinned to a full commit SHA, or a tag that can move.
  lines.forEach((l, i) => {
    const m = /^\s*(?:-\s+)?uses:\s*["']?([^\s"'#]+)/.exec(l);
    if (!m || m[1].startsWith('./')) return;
    const [repo, ref = ''] = m[1].split('@');
    if (/^[0-9a-f]{40}$/.test(ref)) return;
    if (m[1].startsWith('docker://')) add('warn', 'unpinned-action', `${m[1]} (docker image by tag, not digest)`, i + 1);
    else if (/^(actions|github)\//.test(repo)) add('note', 'tag-pinned-action', `${m[1]} (GitHub's own action, pinned to a tag)`, i + 1);
    else add('warn', 'unpinned-action', `${m[1]} (third-party action not pinned to a commit SHA)`, i + 1);
  });
  return out;
}

/** Index just past the template literal that starts at src[i] (a backtick), and its ${...} expressions. */
function scanTemplate(src, i) {
  const exprs = [];
  let k = i + 1;
  while (k < src.length) {
    const c = src[k];
    if (c === '\\') { k += 2; continue; }
    if (c === '`') return { end: k + 1, exprs };
    if (c === '$' && src[k + 1] === '{') {
      const e = scanExpr(src, k + 2);
      exprs.push(src.slice(k + 2, e));
      k = e + 1;
      continue;
    }
    k++;
  }
  return { end: k, exprs };
}
/** Index of the } that closes an expression starting at i (strings, templates and nested braces skipped). */
function scanExpr(src, i) {
  let depth = 0, k = i;
  while (k < src.length) {
    const c = src[k];
    if (c === "'" || c === '"') { k++; while (k < src.length && src[k] !== c) k += src[k] === '\\' ? 2 : 1; k++; continue; }
    if (c === '`') { k = scanTemplate(src, k).end; continue; }
    if (c === '{') depth++;
    if (c === '}') { if (!depth) return k; depth--; }
    k++;
  }
  return k;
}
/** Removes balanced calls of the given functions (their arguments are safe in HTML). */
function dropCalls(expr, fns) {
  const re = new RegExp(`\\b(${fns.join('|')})\\s*\\(`, 'g');
  let s = expr, m;
  while ((m = re.exec(s))) {
    let depth = 0, k = m.index + m[0].length - 1;
    for (; k < s.length; k++) {
      if (s[k] === '(') depth++;
      else if (s[k] === ')' && !--depth) break;
    }
    s = `${s.slice(0, m.index)}0${s.slice(k + 1)}`;
    re.lastIndex = m.index + 1;
  }
  return s;
}
/** Helpers whose output is safe in HTML: esc() and the number and date formatters. */
const SAFE_FNS = ['esc', 'int', 'compact', 'pct', 'plural', 'date', 'month', 'day', 'encodeURIComponent', 'Number', 'sourceText'];
/** Helpers that return data text as is (no escaping): a field inside them is still raw. */
const RAW_FNS = ['nice', 'carrierName', 'tidy', 'String'];
/** Fields that hold text from the data (company names, DBAs, cities, links, messages, labels). */
const DATA_FIELD = /\.(name|dba|city|cityName|web|website|url|href|title|label|text|provider|message|addr|street)\b(?!\s*\()/;

/** Drops a ternary's condition and the left side of && (neither is written into the HTML). */
function outputPart(e) {
  let depth = 0, q = -1, and = -1;
  for (let k = 0; k < e.length; k++) {
    const c = e[k];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (!depth && c === '?' && e[k + 1] !== '.' && e[k + 1] !== '?' && q === -1) q = k;
    else if (!depth && c === '&' && e[k + 1] === '&') and = k + 1;
  }
  return q !== -1 ? e.slice(q + 1) : and !== -1 ? e.slice(and + 1) : e;
}

/** html-sink hits read by hand and found safe (file|expression): code constants or HTML escaped where it was built.
 *  They print as notes, so a new hit stands out. Re-read one if its code changes. */
export const REVIEWED = new Set([
  'assets/js/carrier-table.js|c.label', // column labels are constants in the file
  'assets/js/lists.js|c.label', // same
  'assets/js/violations-page.js|c.label', // same
  'assets/js/driver-axle.js|r.title', // verdict text built in check(); the one data value (state name L.n) goes through esc()
  'assets/js/driver-axle.js|r.text', // same
  'assets/js/driver-near.js|q.href', // schoolsCityPath() and schoolsPagePath(): our own paths from a state code and a slug
  'assets/js/state-compare.js|v.text', // verdict(): fixed words plus name(), which is esc(x.n)
  'assets/js/violations-page.js|e.url', // ecfr(): an eCFR https URL built from the digits of a violation code
]);

/** True when an interpolated expression (nested templates and strings already flattened) writes a data field raw. */
export function rawDataField(expr) {
  let s = outputPart(dropCalls(expr, SAFE_FNS));
  // A data field inside nice(), carrierName() ... is still raw; any other call's arguments are its own business
  // (a builder such as tableView() or mcMissingHtml() escapes inside, and is read where it is defined).
  s = s.replace(new RegExp(`\\b(${RAW_FNS.join('|')})\\s*\\(`, 'g'), '(');
  s = s.replace(/[\w$.]+\s*\(/g, (m) => (m.trim() === '(' ? m : '@CALL(')).replace(/@CALL\(/g, 'call(');
  s = dropCalls(s, ['call']);
  return DATA_FIELD.test(s);
}

/** The ${...} expressions a template puts into HTML, nested templates' own expressions included. */
function exprsDeep(tpl) {
  const all = [];
  for (const e of tpl.exprs) {
    let flat = '', k = 0;
    while (k < e.length) {
      if (e[k] === '`') { const t = scanTemplate(e, k); all.push(...exprsDeep(t)); flat += '``'; k = t.end; continue; }
      if (e[k] === "'" || e[k] === '"') { const q = e[k]; let j = k + 1; while (j < e.length && e[j] !== q) j += e[j] === '\\' ? 2 : 1; flat += "''"; k = j + 1; continue; }
      flat += e[k++];
    }
    all.push(flat);
  }
  return all;
}

/**
 * Warnings for one browser module: every template literal that writes HTML (its own text holds a tag) and puts a
 * data field into it without esc() (or a number or date formatter). A heuristic: it reads the code as written, so a
 * field passed through a helper that escapes inside (highlight(), stateOptions(), tableView() ...) is trusted, and
 * a field copied into a plain variable first is not seen. One note per file counts its innerHTML-type sinks.
 */
export function sinkFindings(js, file = '') {
  const out = [];
  const sinks = (js.match(/\.(innerHTML|outerHTML)\s*\+?=|\.insertAdjacentHTML\s*\(|document\.write(ln)?\s*\(/g) || []).length;
  let k = 0, prev = '';
  while (k < js.length) {
    const c = js[k];
    if (c === '/' && js[k + 1] === '/') { k = js.indexOf('\n', k); if (k === -1) break; continue; }
    if (c === '/' && js[k + 1] === '*') { k = js.indexOf('*/', k + 2); if (k === -1) break; k += 2; continue; }
    if (c === "'" || c === '"') { k++; while (k < js.length && js[k] !== c && js[k] !== '\n') k += js[k] === '\\' ? 2 : 1; k++; prev = c; continue; }
    if (c === '/' && (!prev || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /\b(return|typeof|case|in|of)$/.test(js.slice(Math.max(0, k - 7), k).trimEnd()))) {
      // A regex literal: skip to its closing slash (a class [...] may hold one).
      let j = k + 1, cls = false;
      while (j < js.length && js[j] !== '\n') {
        if (js[j] === '\\') { j += 2; continue; }
        if (js[j] === '[') cls = true; else if (js[j] === ']') cls = false; else if (js[j] === '/' && !cls) break;
        j++;
      }
      k = j + 1; prev = '/'; continue;
    }
    if (c === '`') {
      const tpl = scanTemplate(js, k);
      const text = js.slice(k, tpl.end).replace(/\$\{[^}]*\}/g, '');
      if (/<[a-zA-Z]/.test(text)) {
        const line = js.slice(0, k).split('\n').length;
        for (const e of exprsDeep(tpl)) {
          if (!rawDataField(e)) continue;
          const seen = REVIEWED.has(`${file}|${e.trim()}`);
          out.push({ level: seen ? 'note' : 'warn', rule: seen ? 'html-sink-reviewed' : 'html-sink', file: `${file}:${line}`, text: `\${${e.trim().slice(0, 90)}} not passed through esc()` });
        }
      }
      k = tpl.end; prev = '`'; continue;
    }
    if (!/\s/.test(c)) prev = c;
    k++;
  }
  if (sinks) out.push({ level: 'note', rule: 'html-sinks', file, text: `${sinks} innerHTML-type sink(s)` });
  return out;
}

function walk(dir, keep, skip = new Set(['node_modules', '.git', 'data', 'tests'])) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p, keep, skip));
    else if (keep(e.name)) out.push(p);
  }
  return out;
}

/** Every offline finding for a site folder and the repository. */
export function runOffline(site, repo = ROOT) {
  const out = [];
  const pages = walk(site, (n) => n.endsWith('.html'));
  for (const p of pages) out.push(...htmlFindings(fs.readFileSync(p, 'utf8'), path.relative(site, p)));
  const wf = path.join(repo, '.github', 'workflows');
  if (fs.existsSync(wf)) for (const f of fs.readdirSync(wf).filter((n) => /\.ya?ml$/.test(n))) out.push(...workflowFindings(fs.readFileSync(path.join(wf, f), 'utf8'), `.github/workflows/${f}`));
  const js = path.join(repo, 'assets', 'js');
  if (fs.existsSync(js)) for (const f of walk(js, (n) => n.endsWith('.js'))) out.push(...sinkFindings(fs.readFileSync(f, 'utf8'), path.relative(repo, f)));
  return { pages: pages.length, findings: out };
}

/** --live: HTTPS redirect, HSTS and the usual security headers, report only. */
async function live(origin) {
  const base = origin.replace(/\/+$/, '');
  const host = new URL(base).host;
  const want = ['strict-transport-security', 'content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy'];
  try {
    const r = await fetch(`http://${host}/`, { redirect: 'manual' });
    const body = r.status === 200 ? await r.text() : '';
    // A DNS filter on the network answers plain http with its own block page: say so instead of a false finding.
    const filtered = /<title>[^<]*(filter|blocked)/i.test(body) || [...r.headers.values()].some((v) => /dnsfilter|blocked\./i.test(v));
    console.log(`http://${host}/ -> ${r.status} ${r.headers.get('location') || '(no redirect)'}${/^https:/.test(r.headers.get('location') || '') ? '  ok: redirects to HTTPS'
      : filtered ? '  (a network filter\'s block page answered, not the site: run from another network)' : '  NOT redirected to HTTPS'}`);
  } catch (e) { console.log(`http://${host}/ failed: ${e.cause?.code || e.message}`); }
  for (const p of ['/', '/states/', '/about/', '/saved/', '/no-such-page-security-check/']) {
    try {
      const r = await fetch(base + p, { redirect: 'manual' });
      console.log(`\n${base}${p} -> ${r.status}`);
      for (const h of want) console.log(`  ${h}: ${r.headers.get(h) ?? '(missing)'}`);
      console.log(`  server: ${r.headers.get('server') ?? '(none)'}`);
    } catch (e) {
      console.log(`${base}${p} failed: ${e.cause?.code || e.message} (a DNS filter or TLS interception on this network gives a certificate error: not a finding about the site)`);
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const li = args.indexOf('--live');
  if (li !== -1) { await live(args[li + 1] || 'https://dotdecoded.com'); return; }
  const site = path.resolve(args[0] || ROOT);
  const { pages, findings } = runOffline(site);
  const by = (lv) => findings.filter((f) => f.level === lv);
  // Notes repeat on every page (inline scripts): one line per rule with a count.
  const notes = {};
  for (const f of by('note')) (notes[f.rule] ||= []).push(f);
  for (const [lv, list] of [['error', by('error')], ['warn', by('warn')]]) {
    const rules = {};
    for (const f of list) (rules[f.rule] ||= []).push(f);
    for (const [rule, fs2] of Object.entries(rules)) {
      console.log(`\n${lv.toUpperCase()} ${rule}: ${fs2.length}`);
      for (const f of fs2.slice(0, 40)) console.log(`  ${f.file}  ${f.text}`);
      if (fs2.length > 40) console.log(`  ... and ${fs2.length - 40} more`);
    }
  }
  for (const [rule, list] of Object.entries(notes)) {
    console.log(`\nnote ${rule}: ${list.length}`);
    for (const f of list.slice(0, rule === 'inline-script' ? 3 : 20)) console.log(`  ${f.file}  ${f.text}`);
  }
  console.log(`\nsecurity-check: ${pages} pages, ${by('error').length} errors, ${by('warn').length} warnings, ${by('note').length} notes`);
  if (by('error').length) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
