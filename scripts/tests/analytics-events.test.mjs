#!/usr/bin/env node
// Every analytics event the browser code sends is listed in CLAUDE.md "Analytics events", and every event listed
// there has a call site. Events are the string names in the first argument of track(...) or send(...) in assets/js
// (ternaries included: track(x ? 'a' : 'b', ...)). Usage: node scripts/tests/analytics-events.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
walk(path.join(ROOT, 'assets/js'));

const inCode = new Map();
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\b(?:track|send)\(([^{\n]{0,120})/g)) {
    const head = m[1].includes("',") ? m[1].slice(0, m[1].indexOf("',") + 1) : m[1]; // the event name(s), not the params
    for (const [, name] of head.matchAll(/'([a-z][a-z0-9_]*)'/g)) {
      if (!inCode.has(name)) inCode.set(name, new Set());
      inCode.get(name).add(path.relative(ROOT, f));
    }
  }
}

const md = fs.readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8');
const start = md.indexOf('### Analytics events');
if (start < 0) throw new Error('CLAUDE.md has no "### Analytics events" section');
const lines = md.slice(start).split('\n').slice(1);
const first = lines.findIndex((l) => l.startsWith('|'));
const table = lines.slice(first, lines.findIndex((l, i) => i > first && !l.startsWith('|'))).slice(2);
const inDoc = new Set();
for (const row of table) for (const [, name] of row.split('|')[1].matchAll(/`([a-z][a-z0-9_]*)`/g)) inDoc.add(name);

const fails = [];
for (const [name, where] of inCode) if (!inDoc.has(name)) fails.push(`${name} is sent by ${[...where].join(', ')} but not listed in CLAUDE.md "Analytics events"`);
for (const name of inDoc) if (!inCode.has(name)) fails.push(`${name} is listed in CLAUDE.md "Analytics events" but no code sends it`);
if (inCode.size < 30) fails.push(`only ${inCode.size} events found in assets/js: the scan is broken`);

if (fails.length) { console.log(`analytics-events: FAIL\n${fails.join('\n')}`); process.exit(1); }
console.log(`analytics-events: ${inCode.size} events, every one documented and every documented one sent`);
