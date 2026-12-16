// Tests for scripts/stamp.mjs (cache busting and the version).  Run: node scripts/tests/stamp.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stampSite, SCRIPT_V_LINE } from '../stamp.mjs';

const site = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-stamp-'));
  const w = (p, s) => { fs.mkdirSync(path.dirname(path.join(d, p)), { recursive: true }); fs.writeFileSync(path.join(d, p), s); };
  w('assets/js/core.js', `${SCRIPT_V_LINE}\nexport const x = 1;\n`);
  w('assets/js/a.js', "import { x } from './core.js';\nexport const b = () => import('./b.js');\n");
  w('assets/js/b.js', "export const b = 2;\n");
  w('assets/js/unused.js', 'export const u = 3;\n');
  w('assets/css/site.css', 'body{}');
  w('assets/logo.png', 'png');
  w('index.html', '<head><link rel="stylesheet" href="/assets/css/site.css">\n<script type="module" src="/assets/js/a.js"></script></head><body><header class="site-header"><div class="wrap"><a href="/">x</a></div></header><footer><p>© 2026 DOTDecoded</p></footer></body>');
  w('stub.html', '<head></head><body>moved</body>');
  return d;
};
const mapOf = (d) => JSON.parse(fs.readFileSync(path.join(d, 'index.html'), 'utf8').match(/<script type="importmap">([^<]*)</)[1]).imports;

const s1 = site(), s2 = site();
fs.appendFileSync(path.join(s2, 'assets/js/b.js'), '// changed\n');
const r1 = stampSite(s1, s1), r2 = stampSite(s2, s2);
const m1 = mapOf(s1), m2 = mapOf(s2);
const changed = Object.keys(m1).filter((k) => m1[k] !== m2[k]);
assert.deepEqual(changed, ['/assets/js/b.js'], 'only the changed file gets a new stamp');
assert.deepEqual(Object.keys(m1), ['/assets/js/a.js', '/assets/js/b.js', '/assets/js/core.js'], 'the map holds what the page can reach, nothing else');
const html = fs.readFileSync(path.join(s1, 'index.html'), 'utf8');
assert.match(html, /href="\/assets\/css\/site\.css\?v=[0-9a-f]{8}"/);
assert.match(html, /src="\/assets\/js\/a\.js\?v=[0-9a-f]{8}"/);
assert.ok(html.indexOf('type="importmap"') < html.indexOf('type="module"'), 'import map before the first module');
assert.ok(html.includes(`<span class="ver-wm" aria-hidden="true"><span>${r1.version}</span></span></div></header>`), 'watermark in the header');
assert.ok(html.includes(`<p>© 2026 DOTDecoded · Site version ${r1.version}</p>`), 'version in the footer');
assert.match(r1.version, /^v\d{4}\.\d\d\.\d\d · \S+$/);
assert.ok(fs.readFileSync(path.join(s1, 'assets/js/core.js'), 'utf8').startsWith(`const SCRIPT_V = ${JSON.stringify(r1.version)};`), 'version baked into core.js');
assert.equal(fs.readFileSync(path.join(s1, 'stub.html'), 'utf8'), '<head></head><body>moved</body>', 'pages without assets untouched');
assert.equal(r1.pages, 1);
const again = stampSite(s1, s1);
assert.equal(fs.readFileSync(path.join(s1, 'index.html'), 'utf8'), html, 'a second run on the same site changes nothing');
assert.equal(again.pages, 0);
for (const d of [s1, s2]) fs.rmSync(d, { recursive: true });
console.log('stamp: all tests passed');
