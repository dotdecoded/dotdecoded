#!/usr/bin/env node
// Copies the fixed pages and assets into the site folder and writes the old-name redirect stubs.
// Usage: node scripts/build-fixed.mjs <siteDir>
//   siteDir: the folder being published (_site in the deploy workflow). With "." (local preview) the
//   pages are already in place and only the stubs are written (they are gitignored).
// Every fixed page lives at a clean folder URL (/about/, /learn/mc-number/, ...; see routes.mjs). The old
// file (about.html) becomes a tiny noindex page with a canonical to the new URL that forwards at once,
// keeping the query string and hash, so links and bookmarks from before the move keep working.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXED } from './routes.mjs';
import { stripTree, parsesAsModule } from './strip-comments.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.resolve(process.argv[2] || '.');
const ORIGIN = 'https://dotdecoded.com';
const same = SITE === ROOT;

if (!same) {
  fs.cpSync(path.join(ROOT, 'assets'), path.join(SITE, 'assets'), { recursive: true });
  // The built site serves assets without comment lines (scripts/strip-comments.mjs); a module that would not parse stays as is.
  const s = stripTree(path.join(SITE, 'assets'), (f, out, kind) => kind !== 'js' || parsesAsModule(out) || (console.warn(`strip: kept ${f} unstripped (did not parse)`), false));
  console.log(`assets: comments stripped from ${s.files} files, ${(s.before / 1024).toFixed(0)} -> ${(s.after / 1024).toFixed(0)} KB raw`);
  for (const f of ['CNAME']) if (fs.existsSync(path.join(ROOT, f))) fs.copyFileSync(path.join(ROOT, f), path.join(SITE, f));
}
let pages = 0, stubs = 0;
for (const [url, old, src] of FIXED) {
  if (src && !same) {
    fs.mkdirSync(path.dirname(path.join(SITE, src)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, src), path.join(SITE, src));
    pages++;
  }
  if (old === src) continue;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Moved to ${url} | DOTDecoded</title>
<meta name="robots" content="noindex,follow">
<link rel="canonical" href="${ORIGIN}${url}">
<script>location.replace(${JSON.stringify(url)} + location.search + location.hash)</script>
<meta http-equiv="refresh" content="0; url=${url}">
</head><body><p>This page has moved to <a href="${url}">${ORIGIN}${url}</a>.</p></body></html>
`;
  fs.writeFileSync(path.join(SITE, old), html);
  stubs++;
}
console.log(`fixed pages: ${pages} copied, ${stubs} old-name redirect stubs`);
