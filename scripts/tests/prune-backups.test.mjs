// node scripts/tests/prune-backups.test.mjs
import assert from 'node:assert/strict';
import { prunePlan } from '../prune-backups.mjs';

const names = [
  'backup-live-ga-legacy-20261215-061445', 'backup-live-r49-20261215-105603', 'backup-live-r43-20261215-102954',
  'backup-viol-live-20261215-061610', 'backup-viol-live-20261215-105857', 'backup-viol-live-20261215-103404',
  'notes', 'backup-live-oops', 'backup-live-r50-20261216-000001',
];
const p = prunePlan(names, 2);
assert.deepEqual(p.kept, ['backup-live-r49-20261215-105603', 'backup-live-r50-20261216-000001', 'backup-viol-live-20261215-103404', 'backup-viol-live-20261215-105857']);
assert.deepEqual(p.drop, ['backup-live-ga-legacy-20261215-061445', 'backup-live-r43-20261215-102954', 'backup-viol-live-20261215-061610']);
assert.ok(!p.drop.includes('notes') && !p.drop.includes('backup-live-oops'));
assert.equal(prunePlan(names, 10).drop.length, 0);
console.log('prune-backups: ok');
