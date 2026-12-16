#!/usr/bin/env node
// Prunes old local data backups in dotdecoded-cache/backups (outside the site folder, never deployed).
// Backups are folders named backup-<kind>-<YYYYMMDD>-<HHMMSS>, made by hand before a local data/ swap
// (2026-12-15 rollout: backup-live-<places>-..., backup-viol-live-...). No script writes them since data
// ships as GitHub Releases (data-*), which are the real copies; keep a few locally for a quick rollback only.
// Usage: node scripts/prune-backups.mjs [backupsDir] [--keep N] [--yes]
//   backupsDir: default $DD_CACHE/backups, else ~/dotdecoded-cache/backups.
//   --keep N:   newest N folders kept per family (default 2). Families: backup-viol-* (violations) and every
//               other backup-* (data). Newest by the timestamp in the name, not the file dates.
//   --yes:      delete. Without it, a dry run that only lists what would go.
// Only touches direct child folders matching the name pattern; anything else is left alone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const NAME = /^backup-(.+)-(\d{8})-(\d{6})$/;

export function prunePlan(names, keep) {
  const fams = new Map();
  for (const n of names) {
    const m = n.match(NAME);
    if (!m) continue;
    const fam = m[1].startsWith('viol') ? 'viol' : 'data';
    (fams.get(fam) || fams.set(fam, []).get(fam)).push({ n, ts: `${m[2]}${m[3]}` });
  }
  const drop = [], kept = [];
  for (const list of fams.values()) {
    list.sort((a, b) => (b.ts === a.ts ? b.n.localeCompare(a.n) : b.ts.localeCompare(a.ts)));
    kept.push(...list.slice(0, keep).map((x) => x.n));
    drop.push(...list.slice(keep).map((x) => x.n));
  }
  return { kept: kept.sort(), drop: drop.sort() };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const args = process.argv.slice(2);
  const ki = args.indexOf('--keep');
  const keep = ki >= 0 ? Number(args[ki + 1]) : 2;
  if (!Number.isInteger(keep) || keep < 1) { console.error('--keep must be a whole number of at least 1'); process.exit(2); }
  const pos = args.filter((a, i) => !a.startsWith('--') && i !== ki + 1);
  const dir = path.resolve(pos[0] || path.join(process.env.DD_CACHE || path.join(os.homedir(), 'dotdecoded-cache'), 'backups'));
  if (!fs.existsSync(dir)) { console.log(`no backups folder at ${dir}`); process.exit(0); }
  const names = fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory());
  const { kept, drop } = prunePlan(names, keep);
  const yes = args.includes('--yes');
  console.log(`${dir}: keep ${kept.length} (${kept.join(', ') || 'none'}), ${yes ? 'deleting' : 'would delete'} ${drop.length}`);
  for (const n of drop) {
    console.log(`  ${yes ? 'delete' : 'would delete'} ${n}`);
    if (yes) fs.rmSync(path.join(dir, n), { recursive: true, force: true });
  }
  if (!yes && drop.length) console.log('dry run: add --yes to delete');
}
