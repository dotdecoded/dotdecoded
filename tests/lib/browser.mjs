// Shared by the newer browser tests (tests/bar.mjs, tests/notfound.mjs): options, Playwright loading, a browser
// with Google's tag hosts unresolvable (no test counts as a visit) and a context with the cookie choice saved.
// Not a test itself: scripts/test.mjs only runs tests/*.mjs, never tests/lib/.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
export const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
export const flag = (name) => argv.includes(`--${name}`);
export const BASE = opt('base', 'http://127.0.0.1:8080').replace(/\/+$/, '');

/** playwright from tests/node_modules, else PLAYWRIGHT_PATH (playwright or playwright-core folder). */
export async function loadPlaywright() {
  const req = createRequire(import.meta.url);
  for (const n of ['playwright', 'playwright-core']) { try { return req(n); } catch { /* not installed here */ } }
  const p = process.env.PLAYWRIGHT_PATH;
  if (!p) throw new Error('playwright not found: run `npm install` in tests/, or set PLAYWRIGHT_PATH to its folder.');
  return req(fs.existsSync(path.join(p, 'package.json')) ? p : path.dirname(p));
}

const TAG_HOSTS = ['googletagmanager.com', 'google-analytics.com', 'analytics.google.com', 'doubleclick.net', 'googleadservices.com', 'googlesyndication.com'];
const NO_TAGS = `--host-resolver-rules=${TAG_HOSTS.flatMap((h) => [`MAP ${h} ~NOTFOUND`, `MAP *.${h} ~NOTFOUND`]).join(', ')}`;

/** Chrome (system channel, or --chrome / CHROME_PATH), Google tag hosts unresolvable. */
export async function launch() {
  const { chromium } = await loadPlaywright();
  const exe = opt('chrome', process.env.CHROME_PATH || '');
  return chromium.launch({ ...(exe ? { executablePath: exe } : { channel: 'chrome' }), args: [NO_TAGS] });
}

/** A context with localStorage dd-consent set (no cookie banner over the bar). */
export async function newCtx(browser, opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem('dd-consent', 'denied'); } catch { /* storage blocked */ } });
  return ctx;
}

/** Collects failures and counts checks; done() prints them and exits 1 on any. */
export function reporter(name) {
  const fails = [];
  let checks = 0;
  return {
    check(ok, what) { checks++; if (!ok) { fails.push(what); console.log(`  FAIL ${what}`); } return ok; },
    done() {
      console.log(`${name}: ${checks} checks, ${fails.length} failures`);
      process.exit(fails.length ? 1 : 0);
    },
  };
}
