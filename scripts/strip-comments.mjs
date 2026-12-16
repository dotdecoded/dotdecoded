// Deploy-time comment stripping for assets/ (CLAUDE.md "Keep pages light"). The repo keeps the commented
// sources; the built site serves the same code without whole-line comments, which are about a third of
// the gzipped bytes of the bigger modules (datalayout.js 7.2 -> 4.6 KB gz, core.js 7.6 -> 5.7 KB gz).
//
// Conservative on purpose (no minifier, no dependency): in JS only comments that start a line (after
// indentation) are removed, and trailing `// ...` after code stays. A line that starts inside a template
// literal or a block comment is decided by a scanner that knows strings, templates (with ${} nesting),
// regex literals and comments. CSS: every /* */ comment outside a string. Blank lines go too.
// Any doubt (an unterminated string, template or comment at the end of the file) returns the source
// unchanged, and build-fixed.mjs checks each stripped module still parses.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// After one of these characters (or at the start), a '/' starts a regex literal, not a division.
const REGEX_AFTER = new Set([...'(,=:[!&|?{};+-*%<>~^']);
const REGEX_WORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);

/** JS source -> the same code without comment-only lines and blank lines; the source itself on any doubt. */
export function stripJs(src) {
  const out = [];
  let i = 0, line = '', lineStartsInCode = true, lineHasCode = false;
  const stack = []; // template nesting: 'T' inside template text, number = open braces inside ${ }
  let prev = ''; // last significant code token character or word, for the regex rule
  const n = src.length;
  const endLine = () => {
    // Keep the line unless it is all comment/blank AND it started in plain code (not inside a template).
    if (lineStartsInCode && !lineHasCode) { line = ''; return; }
    out.push(line.replace(/[ \t]+$/, ''));
    line = '';
  };
  const inTemplate = () => stack.length && stack[stack.length - 1] === 'T';
  let mode = 'code'; // code | block
  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      endLine();
      lineStartsInCode = !inTemplate(); // a line inside a dropped block comment is droppable too
      lineHasCode = false;
      i++;
      continue;
    }
    if (mode === 'block') {
      if (c === '*' && src[i + 1] === '/') { mode = 'code'; i += 2; continue; }
      i++; // only comments that start a line get here, and they are dropped whole
      continue;
    }
    if (inTemplate()) {
      line += c; lineHasCode = true;
      if (c === '\\') { line += src[i + 1] ?? ''; i += 2; continue; }
      if (c === '`') { stack.pop(); prev = ')'; i++; continue; }
      if (c === '$' && src[i + 1] === '{') { line += '{'; stack.push(0); prev = '{'; i += 2; continue; }
      i++;
      continue;
    }
    // plain code (possibly inside ${ })
    if (c === '/' && src[i + 1] === '/') {
      const end = src.indexOf('\n', i);
      const stop = end < 0 ? n : end;
      if (lineHasCode) line += src.slice(i, stop); // trailing comment after code: kept
      i = stop;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      if (lineHasCode) { line += '/*'; const end = src.indexOf('*/', i + 2); if (end < 0) return src; line += src.slice(i + 2, end + 2); if (src.slice(i, end).includes('\n')) return src; i = end + 2; continue; }
      mode = 'block'; i += 2; continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n && src[j] !== c) { if (src[j] === '\\') j++; if (src[j] === '\n') return src; j++; }
      if (j >= n) return src;
      line += src.slice(i, j + 1); lineHasCode = true; prev = 'x'; i = j + 1;
      continue;
    }
    if (c === '`') { line += c; lineHasCode = true; stack.push('T'); i++; continue; }
    if (c === '/') {
      if (!prev || REGEX_AFTER.has(prev) || REGEX_WORDS.has(prev)) {
        let j = i + 1, cls = false;
        while (j < n) {
          const d = src[j];
          if (d === '\n') return src;
          if (d === '\\') { j += 2; continue; }
          if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break;
          j++;
        }
        j++;
        while (j < n && /[a-z]/i.test(src[j])) j++;
        line += src.slice(i, j); lineHasCode = true; prev = 'x'; i = j;
        continue;
      }
      line += c; lineHasCode = true; prev = '/'; i++;
      continue;
    }
    if (c === '{' && stack.length) stack[stack.length - 1]++;
    if (c === '}' && stack.length) {
      if (stack[stack.length - 1] === 0) { stack.pop(); line += c; lineHasCode = true; i++; continue; } // back into the template text
      stack[stack.length - 1]--;
    }
    if (/[A-Za-z0-9_$]/.test(c)) {
      let j = i; while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++;
      const word = src.slice(i, j);
      line += word; lineHasCode = true; prev = prev !== '.' && REGEX_WORDS.has(word) ? word : 'x'; i = j; // obj.do is a name
      continue;
    }
    if (c !== ' ' && c !== '\t' && c !== '\r') { lineHasCode = true; prev = c === ')' || c === ']' || c === '}' ? 'x' : c; }
    line += c; i++;
  }
  if (mode !== 'code' || stack.length) return src;
  endLine();
  return `${out.join('\n')}\n`;
}

/** CSS source -> the same rules without comments and blank lines; the source itself on any doubt. */
export function stripCss(src) {
  let out = '', i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); if (end < 0) return src; i = end + 2; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) { if (src[j] === '\\') j++; if (src[j] === '\n') return src; j++; }
      if (j >= n) return src;
      out += src.slice(i, j + 1); i = j + 1; continue;
    }
    out += c; i++;
  }
  return `${out.split('\n').map((l) => l.replace(/[ \t]+$/, '')).filter((l) => l.trim()).join('\n')}\n`;
}

/** Strip every .js and .css file under dir in place. Returns { files, before, after } in raw bytes. */
export function stripTree(dir, check = () => true) {
  let files = 0, before = 0, after = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { walk(f); continue; }
      const kind = e.name.endsWith('.js') ? 'js' : e.name.endsWith('.css') ? 'css' : null;
      if (!kind) continue;
      const src = fs.readFileSync(f, 'utf8');
      const out = kind === 'js' ? stripJs(src) : stripCss(src);
      before += src.length;
      if (out !== src && check(f, out, kind)) { fs.writeFileSync(f, out); after += out.length; files++; } else after += src.length;
    }
  };
  walk(dir);
  return { files, before, after };
}

/** True when code parses as an ES module (node --check on a temporary .mjs copy). */
export function parsesAsModule(code) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dd-strip-')), 'm.mjs');
  fs.writeFileSync(f, code);
  const ok = spawnSync(process.execPath, ['--check', f], { stdio: 'ignore' }).status === 0;
  fs.rmSync(path.dirname(f), { recursive: true, force: true });
  return ok;
}
