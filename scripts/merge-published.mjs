#!/usr/bin/env node
// Merges first-publish dates recorded by a deploy (build-pages.mjs --record) into scripts/published.json on main.
// Used by the "record" job of .github/workflows/deploy.yml; safe to run by hand.
// Usage: node scripts/merge-published.mjs <incoming.json> <target.json> <dataDate YYYY-MM-DD>
// Rules: a path keeps its EARLIEST date (a recorded date is never moved later or earlier than it first was);
// no date may be later than the data date (the feed check: pubDate <= data date); output is canonical
// (dates ascending, paths sorted, one line), so the same inputs always write the same bytes.
// Prints `added=<n>` (paths new to the target) and writes the target only when it changes.
import fs from 'node:fs';

export function mergePublished(target, incoming, dataDate) {
  const best = new Map();
  const add = (j) => { for (const [d, list] of Object.entries(j || {})) for (const p of list) if (!best.has(p) || d < best.get(p)) best.set(p, d); };
  add(target);
  const before = best.size;
  add(incoming);
  const late = [...best].filter(([, d]) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || d > dataDate);
  if (late.length) throw new Error(`dates after the data date ${dataDate} or malformed: ${late.slice(0, 5).map(([p, d]) => `${p} ${d}`).join(', ')}`);
  const byDate = {};
  for (const [p, d] of best) (byDate[d] ||= []).push(p);
  const out = Object.fromEntries(Object.keys(byDate).sort().map((d) => [d, byDate[d].sort()]));
  return { out, added: best.size - before };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [inFile, outFile, dataDate] = process.argv.slice(2);
  if (!inFile || !outFile || !/^\d{4}-\d{2}-\d{2}$/.test(dataDate || '')) { console.error('usage: merge-published.mjs <incoming.json> <target.json> <YYYY-MM-DD>'); process.exit(2); }
  const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
  const { out, added } = mergePublished(read(outFile), read(inFile), dataDate);
  const text = `${JSON.stringify(out)}\n`;
  if (!fs.existsSync(outFile) || fs.readFileSync(outFile, 'utf8') !== text) fs.writeFileSync(outFile, text);
  console.log(`added=${added}`);
}
