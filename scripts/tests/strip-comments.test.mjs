// Tests for scripts/strip-comments.mjs (deploy-time comment stripping of assets/).  Run: node scripts/tests/strip-comments.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripJs, stripCss, parsesAsModule } from '../strip-comments.mjs';

const js = (lines) => `${lines.join('\n')}\n`;

// Comment-only lines and blank lines go; code and trailing comments stay.
assert.equal(stripJs(js(['// head', '', 'const a = 1; // keep', '  /** doc', '   * more */', 'export { a };'])), js(['const a = 1; // keep', 'export { a };']));
// A "comment" line inside a template literal is text, never stripped (also inside ${ } nesting).
const tpl = js(['const t = `', '// not a comment', '/* nor this */', '${x ? `', '// inner', '` : \'\'}', '`;']);
assert.equal(stripJs(tpl), tpl);
// Regex literals with quotes, slashes and backticks do not confuse the scanner; obj.do / x is a division.
const rx = js(['const e = (s) => s.replace(/[&<>"\'`]/g, "");', 'const r = /\\/\\/x/.test(s);', 'const d = sum.do / sum.di;', '// gone', 'const q = d / 2; // half']);
assert.equal(stripJs(rx), js(['const e = (s) => s.replace(/[&<>"\'`]/g, "");', 'const r = /\\/\\/x/.test(s);', 'const d = sum.do / sum.di;', 'const q = d / 2; // half']));
// "//" inside strings is not a comment.
assert.equal(stripJs(js(["const u = 'https://x.y/'; ", '// z'])), js(["const u = 'https://x.y/';"]));
// Unterminated input: returned unchanged.
assert.equal(stripJs('const a = `open\n// x\n'), 'const a = `open\n// x\n');
assert.equal(stripJs('/* never closed\nconst a = 1;\n'), '/* never closed\nconst a = 1;\n');

// CSS: comments anywhere outside strings; strings keep "/*".
assert.equal(stripCss('/* a */\n.x { color: red; } /* b */\n\n.y::before { content: "/* keep */"; }\n'), '.x { color: red; }\n.y::before { content: "/* keep */"; }\n');

// Every real asset still parses after stripping, and the kept lines are the source's lines in order.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
let n = 0;
for (const f of walk(path.join(ROOT, 'assets')).filter((x) => x.endsWith('.js'))) {
  const src = fs.readFileSync(f, 'utf8'), out = stripJs(src);
  assert.ok(parsesAsModule(out), `${f} parses after stripping`);
  const kept = out.split('\n'); let k = 0;
  for (const l of src.split('\n')) if (k < kept.length && l.replace(/[ \t]+$/, '') === kept[k]) k++;
  assert.ok(k >= kept.length - 1, `${f}: stripped output is the source's lines in order`);
  n++;
}
console.log(`strip-comments: ok (${n} assets)`);
