// The bottom bar of moving figures ("Page chrome" in CLAUDE.md: core.js tickerHtml, site.css @keyframes tk,
// edge-act.js crawl/barExtras), in Chrome, frame by frame.
//
//   PLAYWRIGHT_PATH=<.../node_modules/playwright-core> node tests/bar.mjs --base http://127.0.0.1:8080 \
//        [--pages /,/state/ga/] [--sizes 375x667,1440x900] [--rate 6] [--seconds 20] [--chrome <executable>]
//
// On each page and size, with animations sped up --rate times (CDP Animation.setPlaybackRate; it scales the CSS
// keyframe and the crawl's Web Animation alike) and every animation frame recorded in the page:
//  1. first paint: the band moves with no interaction at all, and edge-act.js is not loaded;
//  2. handover: the first interaction (pointer move, or a scroll on phones) hands the band to crawl(); across it
//     no text on screen steps backward or jumps forward more than the frame's own travel (plus 2 px);
//  3. go to bottom, then go to top (mouse left on the button, or a tap): still moving after each;
//  4. a run of --seconds with a rotation (phones) or resize (desktop) halfway: no fully blank frame, the widest
//     stretch of the window without text under GAP px, no jump, and the moving strip under STRIP px wide;
//  5. an hour later (Date.now shifted one hour): the next lap carries facts the last hour did not, with no jump;
//  6. desktop: the mouse resting on the figures pauses the band, leaving resumes it;
//  7. prefers-reduced-motion: the band stays still after an interaction too.
// Exit code 1 on any failure. Google tag hosts are blocked.
import { opt, BASE, launch, newCtx, reporter } from './lib/browser.mjs';

const PAGES = opt('pages', '/,/state/ga/').split(',');
const SIZES = opt('sizes', '375x667,1440x900').split(',').map((s) => s.split('x').map(Number));
const RATE = Number(opt('rate', 6));
const SECONDS = Number(opt('seconds', 20));
const V = 0.034; // px per ms, edge-act.js V
const GAP = 120; // widest stretch without text allowed in the window (one item gap is 33 to 47 px)
const STRIP = 6000; // the moving strip after the takeover (Safari stops painting moving layers of 16,000 px and more)
const FIRST = 16000; // the two copies of the first paint
const TOL = 2;

// In the page before any script: a clock offset (for the hourly lap) and a frame recorder over the bar's window.
const INIT = () => {
  let off = 0;
  const now = Date.now.bind(Date);
  Date.now = () => now() + off;
  const ids = new WeakMap();
  let n = 0;
  const R = (window.__bar = { rate: 1, frames: [], on: false, added: [], shift: (ms) => { off += ms; } });
  const key = (e) => (e.matches('.bb-u') ? `u:${e.firstElementChild?.textContent || ''}` : e.textContent.trim());
  let gen = 0;
  const frame = (g, ts) => {
    if (!R.on || g !== gen) return;
    const tr = document.querySelector('.ticker .tk-track'), box = tr?.parentElement;
    if (box) {
      const b = box.getBoundingClientRect(), rg = document.createRange(), items = [];
      for (const e of tr.querySelectorAll(':scope > *, :scope > .tk-dup > *')) {
        if (e.matches('.tk-dup')) continue;
        rg.selectNodeContents(e);
        const r = rg.getBoundingClientRect();
        if (r.width && r.right > b.left - 400 && r.left < b.right + 400) items.push([key(e), r.left - b.left, r.right - b.left, ids.get(e) ?? (ids.set(e, ++n), n)]);
      }
      // widest stretch of the window with no text
      const iv = items.map(([, l, r]) => [Math.max(0, l), Math.min(b.width, r)]).filter(([l, r]) => r > l).sort((x, y) => x[0] - y[0]);
      let gap = 0, x = 0;
      for (const [l, r] of iv) { gap = Math.max(gap, l - x); x = Math.max(x, r); }
      gap = Math.max(gap, b.width - x);
      R.frames.push({ t: ts, rate: R.rate, w: b.width, items, gap, blank: !iv.length, run: !!tr.tkRun, strip: tr.offsetWidth });
    }
    requestAnimationFrame((ts) => frame(g, ts));
  };
  R.start = () => { R.frames = []; R.on = true; const g = ++gen; requestAnimationFrame((ts) => frame(g, ts)); };
  R.stop = () => { R.on = false; return R.frames; };
  addEventListener('DOMContentLoaded', () => {
    const tr = document.querySelector('.ticker .tk-track');
    if (tr) new MutationObserver((ms) => { for (const m of ms) for (const e of m.addedNodes) if (e.nodeType === 1 && !e.matches('.bb-u')) R.added.push([Date.now(), e.textContent.trim()]); }).observe(tr, { childList: true });
  });
};

/** Frame-to-frame check: every item on screen must be found in the next frame (unless it can have left), same text, moved left by
 *  no more than its travel (2x the nominal speed, the keyframe's lap is an estimate) and never right. */
function analyse(frames, { from = 0 } = {}) {
  const out = { jumps: [], blank: 0, gap: 0, moved: 0, strip: 0, frames: frames.length };
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i], dt = b.t - a.t;
    if (b.t < from) continue;
    out.gap = Math.max(out.gap, b.gap); if (b.blank) out.blank++;
    if (b.run) out.strip = Math.max(out.strip, b.strip);
    const travel = 2 * V * b.rate * dt + TOL;
    for (const [k, l, r] of a.items) {
      if (r <= 0 || l >= Math.min(a.w, b.w)) continue; // not on screen
      const c = b.items.filter((x) => x[0] === k).map((x) => l - x[1]);
      if (!c.length) { if (r > travel) out.jumps.push(`"${k.slice(0, 40)}" gone at ${Math.round(l)} px`); continue; }
      const d = c.reduce((m, x) => (Math.abs(x - travel / 2) < Math.abs(m - travel / 2) ? x : m));
      if (d < -TOL || d > travel) out.jumps.push(`"${k.slice(0, 40)}" moved ${(-d).toFixed(1)} px in ${dt.toFixed(0)} ms (allowed 0 to -${travel.toFixed(1)})`);
    }
  }
  // how far the band moved: the middle item, followed by id
  const first = frames.find((f) => f.t >= from && f.items.length), last = frames[frames.length - 1];
  if (first && last) {
    const mid = first.items.find(([, l, r]) => l <= first.w / 2 && r >= first.w / 2) || first.items[0];
    const end = last.items.find((x) => x[3] === mid[3]);
    out.moved = end ? mid[1] - end[1] : Infinity; // dropped off the left: it moved
  }
  return out;
}

const browser = await launch();
const T = reporter('bar');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

for (const [w, h] of SIZES) for (const p of PAGES) {
  const phone = w < 641;
  const tag = `${p} ${w}x${h}`;
  console.log(tag);
  const ctx = await newCtx(browser, { viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  const errs = [], scripts = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('request', (r) => scripts.push(r.url()));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Animation.enable');
  const speed = async (r) => { await cdp.send('Animation.setPlaybackRate', { playbackRate: r }); await page.evaluate((r) => { window.__bar.rate = r; }, r); };
  const record = async (ms, fn) => { await page.evaluate(() => window.__bar.start()); if (fn) await fn(); await wait(ms); return page.evaluate(() => window.__bar.stop()); };
  const res = await page.goto(BASE + p, { waitUntil: 'load' });
  T.check(res.ok(), `${tag}: status ${res.status()}`);
  await page.evaluate(() => document.fonts.ready);
  await speed(RATE);

  // 1. first paint
  let f = await record(3000);
  let a = analyse(f);
  const firstStrip = f.length ? f[f.length - 1].strip : 0;
  T.check(f.length > 30, `${tag}: first paint: only ${f.length} frames recorded (no .ticker .tk-track?)`);
  T.check(a.moved > 3 * V * RATE * 1000 * 0.3, `${tag}: first paint: the band moved ${a.moved.toFixed(0)} px in 3 s with no interaction`);
  T.check(!scripts.some((u) => /edge-act\./.test(u)), `${tag}: first paint: edge-act.js loaded before any interaction`);
  T.check(!a.jumps.length, `${tag}: first paint: ${a.jumps.slice(0, 3).join('; ')}`);
  T.check(firstStrip <= FIRST, `${tag}: first paint strip ${firstStrip} px > ${FIRST}`);

  // 2. handover on the first interaction
  f = await record(4000, async () => {
    await wait(1000);
    if (phone) await page.evaluate(() => scrollBy(0, 2)); else await page.mouse.move(Math.round(w / 2), 120);
  });
  const ran = await page.evaluate(() => !!document.querySelector('.ticker .tk-track')?.tkRun);
  a = analyse(f);
  T.check(ran, `${tag}: handover: crawl() did not take over after the first interaction`);
  T.check(!a.jumps.length, `${tag}: handover: ${a.jumps.slice(0, 3).join('; ')}`);
  T.check(a.moved > 0, `${tag}: handover: band not moving`);
  await page.waitForLoadState('networkidle').catch(() => {});

  // 3. go to bottom, go to top
  await page.evaluate(() => scrollTo(0, 500));
  await wait(400);
  for (const d of ['dn', 'up']) {
    const btn = page.locator(`.ticker .bb-${d}`);
    if (!(await btn.isVisible())) { T.check(false, `${tag}: .bb-${d} not visible`); continue; }
    f = await record(2500, async () => { if (phone) await btn.tap(); else await btn.click(); await wait(1000); await page.evaluate(() => window.__bar.start()); });
    a = analyse(f);
    T.check(a.moved > 1.5 * V * RATE * 1000 * 0.3, `${tag}: after go to ${d === 'dn' ? 'bottom' : 'top'}: moved only ${a.moved.toFixed(0)} px in 1.5 s`);
    T.check(!a.jumps.length, `${tag}: after go to ${d === 'dn' ? 'bottom' : 'top'}: ${a.jumps.slice(0, 3).join('; ')}`);
  }
  if (!phone) await page.mouse.move(Math.round(w / 2), 120); // off the bar (the button sits there after the click)

  // 4. long run with a rotation or resize halfway
  const t0 = await page.evaluate(() => performance.now());
  f = await record(SECONDS * 1000, async () => {
    await wait(SECONDS * 500);
    await page.setViewportSize(phone ? { width: h, height: w } : { width: 1024, height: 768 });
  });
  a = analyse(f, { from: t0 + 1000 });
  T.check(!a.blank, `${tag}: run: ${a.blank} fully blank frames of ${a.frames}`);
  T.check(a.gap <= GAP, `${tag}: run: ${a.gap.toFixed(0)} px of the window without text (max ${GAP})`);
  T.check(!a.jumps.length, `${tag}: run with ${phone ? 'rotation' : 'resize'}: ${a.jumps.length} jumps: ${a.jumps.slice(0, 3).join('; ')}`);
  T.check(a.strip > 0 && a.strip <= STRIP, `${tag}: run: moving strip ${a.strip} px (max ${STRIP})`);
  console.log(`  first paint strip ${firstStrip} px, running strip max ${a.strip} px, widest gap ${a.gap.toFixed(0)} px, ${a.frames} frames over ${SECONDS} s at ${RATE}x`);
  await page.setViewportSize({ width: w, height: h });

  // 5. an hour later
  const before = new Set(await page.evaluate(() => window.__bar.added.map((x) => x[1])));
  await page.evaluate(() => window.__bar.shift(36e5));
  const tShift = await page.evaluate(() => Date.now());
  await speed(RATE * 3);
  f = await record(100, async () => {
    await page.waitForFunction(([t, b]) => window.__bar.added.some(([at, s]) => at >= t && !b.includes(s)), [tShift, [...before]], { timeout: 60000, polling: 250 }).catch(() => {});
  });
  const fresh = await page.evaluate(([t, b]) => window.__bar.added.filter(([at, s]) => at >= t && !b.includes(s)).length, [tShift, [...before]]);
  a = analyse(f);
  T.check(fresh > 0, `${tag}: an hour later: no new facts in the next lap within 60 s`);
  T.check(!a.jumps.length, `${tag}: hour change: ${a.jumps.slice(0, 3).join('; ')}`);
  await speed(RATE);

  // 6. desktop: mouse on the figures pauses, leaving resumes
  if (!phone) {
    const b = await page.locator('.ticker .tk-win').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await wait(300);
    f = await record(1000);
    a = analyse(f);
    T.check(Math.abs(a.moved) < 1, `${tag}: mouse on the figures: moved ${a.moved.toFixed(1)} px (should pause)`);
    await page.mouse.move(Math.round(w / 2), 120);
    await wait(300);
    f = await record(1000);
    a = analyse(f);
    T.check(a.moved > 0, `${tag}: mouse off the figures: band did not resume`);
  }
  T.check(!errs.length, `${tag}: page errors: ${errs.slice(0, 3).join('; ')}`);
  await ctx.close();

  // 7. reduced motion
  const rctx = await newCtx(browser, { viewport: { width: w, height: h }, reducedMotion: 'reduce', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  await rctx.addInitScript(INIT);
  const rp = await rctx.newPage();
  await rp.goto(BASE + p, { waitUntil: 'load' });
  await rp.evaluate(() => scrollBy(0, 2));
  if (!phone) await rp.mouse.move(Math.round(w / 2), 120);
  await wait(1500);
  await rp.evaluate(() => window.__bar.start());
  await wait(1500);
  const rf = await rp.evaluate(() => window.__bar.stop());
  const ra = analyse(rf);
  const still = await rp.evaluate(() => { const tr = document.querySelector('.ticker .tk-track'); return { anims: tr.getAnimations().filter((x) => x.playState === 'running').length, run: !!tr.tkRun }; });
  T.check(Math.abs(ra.moved) < 0.5 && !still.anims && !still.run, `${tag}: reduced motion: moved ${ra.moved.toFixed(1)} px, ${still.anims} running animations, crawl ${still.run ? 'on' : 'off'}`);
  await rctx.close();
}
await browser.close();
T.done();
