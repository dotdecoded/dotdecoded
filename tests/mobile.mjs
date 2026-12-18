#!/usr/bin/env node
// Drawers and pop-ups on phones and tablets, in a real browser with touch emulation.
//
//   PLAYWRIGHT_PATH=<.../node_modules/playwright> node tests/mobile.mjs --base http://127.0.0.1:8080 \
//        [--pages /,/state/ga/] [--sizes 375x667,390x844,768x1024] [--shots <dir>] [--chrome <executable>]
//
// On each page and size: every visible text field and select is 16 px or more (iOS Safari zooms the page on focus
// below that), and nothing is wider than the screen; each edge tab is 44 px wide, labelled 14 px or more and on top
// of the text it floats over. Then the left drawer (Driver tools), the right drawer (Lookup
// and checks), the company pop-up (first company link) and, where the header shows it, the Quick DOT lookup
// pop-up are opened one by one with the page scrolled down; for each: the panel fits the screen, focus is inside
// it, its fields are 16 px or more, a wheel and a touch drag over the page behind (and a drag past the end of the
// panel's own content) leave the page where it was (measured by where main is on screen), no sideways overflow, and on Escape the page is back at
// the same scroll position, unlocked (it scrolls again) and focus is back on what opened it.
// Exit code 1 on any failure. Google tag hosts are blocked.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const BASE = opt('base', 'http://127.0.0.1:8080').replace(/\/+$/, '');
const PAGES = opt('pages', '/,/state/ga/').split(',');
const SIZES = opt('sizes', '375x667,390x844,768x1024').split(',').map((s) => s.split('x').map(Number));
const SHOTS = opt('shots', '');
const CHROME = opt('chrome', process.env.CHROME_PATH || '');
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

async function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try { return req('playwright'); } catch { /* not installed here */ }
  const p = process.env.PLAYWRIGHT_PATH;
  if (!p) throw new Error('playwright not found: run `npm install` in tests/, or set PLAYWRIGHT_PATH to its folder.');
  const mod = await import(p.endsWith('.js') ? p : path.join(fs.existsSync(path.join(p, 'index.js')) ? p : path.dirname(p), 'index.js'));
  return mod.default || mod;
}

const { chromium } = await loadPlaywright();
const browser = await chromium.launch(CHROME ? { executablePath: CHROME } : { channel: 'chrome' });
const fails = [];
let checks = 0;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

/** Fields under 16 px, among the visible ones (inside sel). */
const smallFields = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(`${sel} input:not([type=checkbox]):not([type=radio]):not([type=hidden]), ${sel} select, ${sel} textarea`)]
  .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
  .map((e) => [e.id || e.name || e.className || e.tagName, parseFloat(getComputedStyle(e).fontSize)]).filter(([, f]) => f < 16), sel);
// Where the page is on screen: window.scrollY is 0 while a lock pins the body, so measure the content instead.
const at0 = (page) => page.evaluate(() => Math.round(-document.querySelector('main').getBoundingClientRect().top));
const wide = (page) => page.evaluate(() => {
  const w = innerWidth, out = [];
  if (document.documentElement.scrollWidth > w) out.push(`scrollWidth ${document.documentElement.scrollWidth} > ${w}`);
  for (const d of document.querySelectorAll('dialog[open], dialog[open] *')) {
    const r = d.getBoundingClientRect();
    if (r.width && (r.right > w + 1 || r.left < -1) && !d.closest('.table-wrap')) { out.push(`${d.tagName.toLowerCase()}.${d.className} ${Math.round(r.left)}..${Math.round(r.right)}`); break; }
  }
  return out;
});

for (const [w, h] of SIZES) for (const p of PAGES) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: true, deviceScaleFactor: 3, userAgent: UA });
  await ctx.route(/googletagmanager\.com|google-analytics\.com|doubleclick\.net/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('dd-consent', 'denied'); } catch { /* ignore */ } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const at = `${w}x${h} ${p}`;
  const fail = (m) => fails.push(`${at}: ${m}`);
  const res = await page.goto(BASE + p, { waitUntil: 'load' });
  // A missing address answers with the 404 page (status 404, as on GitHub Pages): checked like any page.
  if (!res?.ok() && !(res?.status() === 404 && await page.$('body[data-page="404"]'))) { fail(`HTTP ${res?.status()}`); await ctx.close(); continue; }
  await page.waitForTimeout(400);
  checks++;
  for (const [f, s] of await smallFields(page, 'body')) fail(`page field ${f} is ${s}px (iOS zooms under 16)`);
  for (const m of await wide(page)) fail(`page: ${m}`);
  // Edge tabs (owner 2026-12-18): they float over the text, so each is a full 44 px tap target with a 14 px+ label, on top.
  for (const m of await page.evaluate(() => [...document.querySelectorAll('.edge-tab')].flatMap((t) => {
    const r = t.getBoundingClientRect(), f = parseFloat(getComputedStyle(t).fontSize), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return [r.width < 44 && `${t.className} ${Math.round(r.width)}px wide (44 needed)`, f < 14 && `${t.className} label ${f}px`, !t.contains(hit) && `${t.className} covered by ${hit?.tagName}`].filter(Boolean);
  }))) fail(`edge tab: ${m}`);
  const drag = (x, y0, y1) => cdp.send('Input.synthesizeScrollGesture', { x, y: y0, yDistance: y0 - y1, gestureSourceType: 'touch', speed: 1200 }).catch(() => {});

  let y0c = null;
  const opens = [
    ['left', 'dialog.drv-drawer', async () => page.$eval('.edge-l', (b) => { b.focus({ preventScroll: true }); b.click(); })],
    ['right', 'dialog.look-drawer', async () => page.$eval('.edge-r', (b) => { b.focus({ preventScroll: true }); b.click(); })],
    ['company', 'dialog.co-modal', async () => { const a = page.locator('main a[href*="/carrier/?dot="]:not([data-full])').first(); if (!(await a.count())) return false; await a.evaluate((x) => x.scrollIntoView({ block: 'center' })); await page.waitForTimeout(150); y0c = await at0(page); await a.click(); }],
    ['lookup', 'dialog.lookup:not(.co-modal)', async () => { if (!(await page.locator('.hdr-lookup').isVisible())) return false; await page.$eval('.hdr-lookup', (b) => { b.focus({ preventScroll: true }); b.click(); }); }],
  ];
  for (const [name, sel, open] of opens) {
    await page.evaluate(() => scrollTo(0, Math.min(700, document.documentElement.scrollHeight - innerHeight - 50)));
    await page.waitForTimeout(150);
    let y0 = await at0(page); y0c = null;
    if ((await open()) === false) continue;
    if (y0c != null) y0 = y0c;
    try { await page.waitForSelector(`${sel}[open]`, { timeout: 5000 }); } catch { fail(`${name}: did not open`); continue; }
    await page.waitForTimeout(500);
    checks++;
    const y1 = await at0(page);
    if (Math.abs(y1 - y0) > 1) fail(`${name}: opening moved the page ${y0} -> ${y1}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${w}x${h}-${p.replace(/\W+/g, '_') || 'home'}.png`) });
    const box = await page.$eval(`${sel}[open]`, (d) => { const r = d.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, inside: d.contains(document.activeElement) }; });
    if (box.l < -1 || box.r > w + 1 || box.t < -1 || box.b > h + 1) fail(`${name}: panel ${Math.round(box.l)},${Math.round(box.t)} to ${Math.round(box.r)},${Math.round(box.b)} is off the ${w}x${h} screen`);
    if (!box.inside) fail(`${name}: focus is not inside the panel`);
    for (const [f, s] of await smallFields(page, `${sel}[open]`)) fail(`${name}: field ${f} is ${s}px`);
    for (const m of await wide(page)) fail(`${name}: ${m}`);
    // The page behind: a point outside the panel (or its top-left corner when it fills the screen).
    const out = box.r < w - 20 ? [w - 10, h / 2] : box.l > 20 ? [10, h / 2] : box.b < h - 40 ? [w / 2, h - 20] : [5, 5];
    await page.mouse.move(out[0], out[1]); await page.mouse.wheel(0, 600); await page.waitForTimeout(250);
    await drag(out[0], h * 0.7, h * 0.2); await page.waitForTimeout(250);
    // Inside the panel, dragged well past the end of its content (scroll chaining).
    const mid = [Math.max(box.l, 0) + 30, Math.min(box.b, h) - 60];
    for (let i = 0; i < 3; i++) await drag(mid[0], mid[1], Math.max(box.t, 0) + 40);
    await page.mouse.move(mid[0], mid[1]); await page.mouse.wheel(0, 3000); await page.waitForTimeout(300);
    const y2 = await at0(page);
    if (Math.abs(y2 - y0) > 1) fail(`${name}: the page behind scrolled ${y0} -> ${y2} while open`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    if (await page.$(`${sel}[open]`)) { fail(`${name}: Escape did not close it`); continue; }
    const after = await page.evaluate(() => ({ y: Math.round(-document.querySelector('main').getBoundingClientRect().top), tag: document.activeElement?.className || document.activeElement?.tagName }));
    if (Math.abs(after.y - y0) > 1) fail(`${name}: closed at ${after.y}, opened at ${y0}`);
    if (name !== 'company' && !/edge-|hdr-lookup/.test(after.tag)) fail(`${name}: focus went to ${after.tag}, not the opener`);
    await page.mouse.move(w / 2, h / 2); await page.mouse.wheel(0, 200); await page.waitForTimeout(300);
    if (Math.abs((await at0(page)) - after.y) < 1) fail(`${name}: the page does not scroll after closing`);
  }
  // Two at once: a number typed in the right drawer opens the Quick DOT lookup pop-up over it; Escape closes the
  // pop-up, then the drawer, and the page is back where it was.
  await page.evaluate(() => scrollTo(0, 500)); await page.waitForTimeout(150);
  const y0 = await at0(page);
  await page.$eval('.edge-r', (b) => { b.focus({ preventScroll: true }); b.click(); }); await page.waitForSelector('dialog.look-drawer[open]');
  await page.fill('#look-q', '21800'); await page.keyboard.press('Enter');
  try { await page.waitForSelector('dialog.lookup[open]:not(.co-modal)', { timeout: 5000 }); } catch { fail('stacked: the lookup pop-up did not open from the drawer'); }
  await page.waitForTimeout(300);
  await page.mouse.move(w / 2, h - 20); await page.mouse.wheel(0, 600); await drag(w / 2, h * 0.7, h * 0.2); await page.waitForTimeout(250);
  if (Math.abs((await at0(page)) - y0) > 1) fail('stacked: page behind scrolled');
  for (let i = 0; i < 2; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  if (await page.$('dialog[open]')) fail('stacked: a dialog is still open after two Escapes');
  if (Math.abs((await at0(page)) - y0) > 1) fail(`stacked: closed at ${await at0(page)}, opened at ${y0}`);
  for (const e of errs) fail(`page error: ${e}`);
  await ctx.close();
}
await browser.close();
for (const f of fails) console.log(`FAIL ${f}`);
console.log(`mobile: ${checks} checks, ${fails.length} failures`);
process.exit(fails.length ? 1 : 0);
