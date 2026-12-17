#!/usr/bin/env node
// Sortable tables and sticky header rows, in a real browser, on every kind of page that has tables.
//
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node tests/tables.mjs --base http://127.0.0.1:8080 \
//        [--pages /,/states/,...] [--widths 390,1280] [--chrome <executable>]
//
// For each page and width, on every table in a .table-wrap: clicking a header button sets aria-sort and
// reorders the rows, a second click reverses them, and a click beside the label (in the header cell)
// sorts too. On the tallest table: once its top is scrolled under the site header the floating header
// copy is on screen just below the site header (and on top: elementFromPoint hits it), a click on the
// copy sorts the real table without moving the page, and once the table is scrolled past its copy is
// gone (the next table's copy may show). Every table, top to bottom: one copy at most, each only while its own
// table is under the site header. Any page error or console error fails. Google tag hosts are blocked. Exit code 1 on any failure.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const BASE = opt('base', 'http://127.0.0.1:8080').replace(/\/+$/, '');
const WIDTHS = opt('widths', '390,1280').split(',').map(Number);
const CHROME = opt('chrome', process.env.CHROME_PATH || '');

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try { return req('playwright'); } catch { /* not installed here */ }
  const p = process.env.PLAYWRIGHT_PATH;
  if (p) return req(fs.existsSync(path.join(p, 'package.json')) ? p : path.dirname(p));
  throw new Error('playwright not found: run `npm install` in tests/, or set PLAYWRIGHT_PATH to its folder.');
}

/** One page of each kind with tables: from --pages, else picked from the build's pages.json. */
async function pickPages() {
  if (opt('pages', '')) return opt('pages').split(',');
  const { kinds } = await fetch(`${BASE}/pages.json`).then((r) => r.json());
  const first = {}; // per kind: the first Georgia page (a big state, long tables), else the first page
  for (const [p, k] of Object.entries(kinds)) if (!first[k] || (p.includes('/ga/') && !first[k].includes('/ga/'))) first[k] = p;
  return [...new Set(['/', '/states/', ...Object.values(first), '/learn/mcs-150/'])];
}

const { chromium } = loadPlaywright();
const browser = await chromium.launch(CHROME ? { executablePath: CHROME } : { channel: 'chrome' });
const pages = await pickPages();
const fails = [];
let tables = 0;

for (const w of WIDTHS) for (const p of pages) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
  await ctx.route(/googletagmanager\.com|google-analytics\.com|doubleclick\.net/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('dd-consent', 'denied'); } catch { /* ignore */ } });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) errs.push(m.text()); });
  const at = `${w}px ${p}`;
  const res = await page.goto(BASE + p, { waitUntil: 'load' });
  if (!res || !res.ok()) { fails.push(`${at}: HTTP ${res?.status()}`); await ctx.close(); continue; }
  await page.waitForTimeout(300);
  const n = await page.$$eval('.table-wrap:not(.thead-float) > table', (ts) => ts.filter((t) => t.tHead && t.tBodies[0]?.rows.length > 1).length);
  if (!n && p !== '/learn/mcs-150/' && p !== '/blog/' && !/\/(new-this-week)\//.test(p)) fails.push(`${at}: no data table found`);

  // Sorting, every table: the column whose first click changes the order most visibly.
  for (let i = 0; i < n; i++) {
    tables++;
    const r = await page.evaluate(async (i) => {
      const t = [...document.querySelectorAll('.table-wrap:not(.thead-float) > table')].filter((x) => x.tHead && x.tBodies[0]?.rows.length > 1)[i];
      const name = t.caption?.textContent || t.closest('.table-wrap').getAttribute('aria-label') || `table ${i + 1}`;
      const order = () => [...t.tBodies[0].rows].map((r) => r.textContent).join('|');
      const wait = () => new Promise((res) => setTimeout(res, 250));
      const ths = [...t.tHead.rows[0].cells];
      if (!ths.length || !ths.every((th) => th.querySelector('button'))) return `${name}: header cell without a button`;
      for (const [k, th] of ths.entries()) {
        const before = order();
        th.querySelector('button').click(); await wait();
        const a1 = th.getAttribute('aria-sort'), o1 = order();
        th.querySelector('button').click(); await wait();
        const a2 = th.getAttribute('aria-sort'), o2 = order();
        if (!a1 || !a2 || a1 === a2) return `${name}: column ${k + 1} aria-sort ${a1} then ${a2}`;
        if (o1 !== before && o2 !== o1) {
          // A click beside the label, in the same cell, sorts too.
          const c = th.getBoundingClientRect(), b = th.querySelector('button').getBoundingClientRect();
          return { name, k, cell: { x: c.right - 2, y: c.bottom - 2 }, label: b, a2 };
        }
      }
      return t.tBodies[0].rows.length > 2 ? `${name}: no column reorders the rows` : { name, skip: true };
    }, i);
    if (typeof r === 'string') { fails.push(`${at}: ${r}`); continue; }
    if (r.skip) continue;
    // The same list as above (tables with a header and more than one body row), or the index points at another table.
    const th = await page.evaluateHandle((i) => [...document.querySelectorAll('.table-wrap:not(.thead-float) > table')].filter((x) => x.tHead && x.tBodies[0]?.rows.length > 1)[i], i);
    const cell = await th.asElement().$(`thead th:nth-child(${r.k + 1})`);
    await cell.scrollIntoViewIfNeeded();
    // A point in the cell, off its label, that is not covered (sticky columns, fixed buttons).
    const pt = await cell.evaluate((c) => {
      const r = c.getBoundingClientRect(), b = c.querySelector('button');
      for (let y = r.bottom - 2; y > r.top; y -= 4) for (let x = r.left + 2; x < r.right; x += 4) {
        const e = document.elementFromPoint(x, y);
        if (e && !b.contains(e) && e.closest('th') === c) return { x, y };
      }
      return null;
    });
    if (pt) {
      await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(250);
      if (await cell.getAttribute('aria-sort') === r.a2) fails.push(`${at}: ${r.name}: a click in the header cell beside the label does not sort`);
    }
  }

  // Sticky header, every table, the whole page top to bottom: at most one copy at a time, a copy only while its
  // own table's top is under the site header and some of its body is below the copy, and a copy for every table
  // whose header is scrolled away with plenty of body left (so each copy hides after its own table, not later).
  const sweep = await page.evaluate(async () => {
    const frame = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const hdr = document.querySelector('.site-header');
    const top = () => (hdr && getComputedStyle(hdr).position === 'sticky' ? Math.max(0, hdr.getBoundingClientRect().bottom) : 0);
    const ts = [...document.querySelectorAll('.table-wrap:not(.thead-float) > table')].filter((t) => t.tHead?.rows[0]);
    if (!ts.length) return [];
    window.scrollTo(0, 1); await new Promise((res) => setTimeout(res, 400)); // loads sticky-head.js
    const bad = [];
    for (let y = 0; y < document.documentElement.scrollHeight && bad.length < 3; y += 60) {
      window.scrollTo(0, y); await frame();
      const T = top();
      const shown = [...document.querySelectorAll('.thead-float')].filter((f) => !f.hidden);
      const name = (t) => t.caption?.textContent || 'table';
      if (shown.length > 1) bad.push(`${shown.length} copies shown at scroll ${y}`);
      for (const f of shown) {
        const t = f.previousElementSibling?.querySelector(':scope > table'), r = t?.getBoundingClientRect();
        if (!r || !(r.top < T && r.bottom > T + f.offsetHeight)) bad.push(`copy of ${t ? name(t) : '?'} shown at scroll ${y} (table ${r?.top | 0} to ${r?.bottom | 0}, header ${T | 0})`);
      }
      for (const t of ts) {
        const r = t.getBoundingClientRect();
        if (t.offsetParent && r.top < T - 2 && r.bottom > T + 3 * t.tHead.offsetHeight && !shown.some((f) => f.previousElementSibling === t.parentElement)) bad.push(`no copy for ${name(t)} at scroll ${y}`);
      }
    }
    window.scrollTo(0, 0); await frame();
    return bad;
  });
  for (const b of sweep) fails.push(`${at}: sticky header: ${b}`);

  // Sticky header, on the tallest table.
  const s = await page.evaluate(async () => {
    const t = [...document.querySelectorAll('.table-wrap:not(.thead-float) > table')].filter((x) => x.tHead).sort((a, b) => b.offsetHeight - a.offsetHeight)[0];
    if (!t || t.offsetHeight < 600) return 'short';
    const wait = () => new Promise((res) => setTimeout(res, 300));
    const hdr = document.querySelector('.site-header');
    const top = () => (hdr && getComputedStyle(hdr).position === 'sticky' ? Math.max(0, hdr.getBoundingClientRect().bottom) : 0);
    window.scrollTo(0, 0); await wait();
    for (let y = 0; y < scrollY + t.getBoundingClientRect().top + 300; y += 200) { window.scrollTo(0, y); await wait(); }
    const f = [...document.querySelectorAll('.thead-float')].find((x) => !x.hidden);
    if (!f) return 'no floating header while inside the table';
    const r = f.getBoundingClientRect();
    if (Math.abs(r.top - top()) > 2 || r.height < 10) return `floating header at ${r.top.toFixed(0)} (want ${top().toFixed(0)}), height ${r.height.toFixed(0)}`;
    // The copy scrolls sideways with the table: use a header button that is in view on it.
    const fr = f.getBoundingClientRect();
    const b = [...f.querySelectorAll('th button')].find((x) => { const q = x.getBoundingClientRect(); return q.width && q.left >= fr.left && q.right <= fr.right && x.closest('th').cellIndex > 0; });
    if (!b) return 'no header button in view on the floating header';
    const bb = b.getBoundingClientRect();
    if (!document.elementFromPoint(bb.x + bb.width / 2, bb.y + bb.height / 2)?.closest('.thead-float')) return 'floating header covered by something';
    return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2, col: b.closest('th').cellIndex, end: scrollY + t.getBoundingClientRect().bottom + 50 };
  });
  if (typeof s === 'string') { if (s !== 'short') fails.push(`${at}: sticky header: ${s}`); }
  else {
    const y0 = await page.evaluate(() => scrollY);
    const before = await page.evaluate((c) => [...document.querySelectorAll('.table-wrap:not(.thead-float) > table')].sort((a, b) => b.offsetHeight - a.offsetHeight)[0].tHead.rows[0].cells[c].getAttribute('aria-sort'), s.col);
    await page.mouse.click(s.x, s.y); await page.waitForTimeout(300);
    const after = await page.evaluate((c) => [...document.querySelectorAll('.table-wrap:not(.thead-float) > table')].sort((a, b) => b.offsetHeight - a.offsetHeight)[0].tHead.rows[0].cells[c].getAttribute('aria-sort'), s.col);
    if (after === before || !after) fails.push(`${at}: a click on the floating header does not sort`);
    if (Math.abs((await page.evaluate(() => scrollY)) - y0) > 2) fails.push(`${at}: a click on the floating header moves the page`);
    await page.evaluate((y) => window.scrollTo(0, y), s.end); await page.waitForTimeout(300);
    // That table's own copy (inserted right after its box) must be gone; the next table's may show if it starts right below.
    if (await page.evaluate(() => { const t = [...document.querySelectorAll('.table-wrap:not(.thead-float) > table')].sort((a, b) => b.offsetHeight - a.offsetHeight)[0]; const f = t.parentElement.nextElementSibling; return !!f && f.classList.contains('thead-float') && !f.hidden; })) fails.push(`${at}: floating header still shown after the table`);
  }
  if (errs.length) fails.push(`${at}: errors: ${errs.join(' ; ')}`);
  await ctx.close();
}
await browser.close();
console.log(`tables: ${pages.length} pages x ${WIDTHS.length} widths, ${tables} tables sorted`);
if (fails.length) { console.log(`FAIL (${fails.length})\n${fails.join('\n')}`); process.exit(1); }
console.log('tables: all passed');
