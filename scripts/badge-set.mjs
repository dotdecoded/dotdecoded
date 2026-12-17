// Which companies carry the safety badge (assets/js/badge-rule.js), read once from the release's carrier shards
// at page-build time, so list tables can mark them. The compact rows of the ranking and city files do not say
// whether an out-of-service order is in effect, so the rows alone cannot decide; the shards can. No data file
// is written: the set lives only in the build. About 5 s on a full release (the same read towing does).
import fs from 'node:fs';
import path from 'node:path';
import { carrierShardPath, CARRIER_FIELDS } from '../assets/js/datalayout.js';
import { badgeQualifies, BADGE_MIN } from '../assets/js/badge-rule.js';

const F = Object.fromEntries(CARRIER_FIELDS.map((k, i) => [k, i]));

/** The compact shard record's badge facts, in badgeQualifies' shape. */
export const shardFacts = (r) => {
  const ins = r[F.insp] || [];
  return { pu: r[F.pu] || 0, drv: r[F.drv] || 0, di: ins[2] || 0, do: ins[3] || 0, vi: ins[4] || 0, vo: ins[5] || 0, oos: !!r[F.oos], rating: r[F.rating] || '' };
};

/**
 * { dots: Set of USDOT numbers with the badge, byState: { ST: count }, total, carriers } or null when the
 * release has no layout 2 shards (or one is missing: a partial count would leave real holders unmarked).
 */
export function loadBadgeSet(DATA, meta) {
  if (!meta || meta.layout !== 2 || !Number.isInteger(meta.carrierShards)) return null;
  const min = meta.thresholds?.safest || BADGE_MIN;
  const dots = new Set(), byState = {};
  let carriers = 0;
  for (let i = 0; i < meta.carrierShards; i++) {
    const f = path.join(DATA, carrierShardPath(i, meta).replace(/^data\//, ''));
    if (!fs.existsSync(f)) return null;
    const shard = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const [dot, r] of Object.entries(shard)) {
      if (!Array.isArray(r)) continue;
      carriers++;
      if (!r[F.insp] || !badgeQualifies(shardFacts(r), meta.national, min)) continue;
      dots.add(Number(dot));
      byState[r[F.st]] = (byState[r[F.st]] || 0) + 1;
    }
  }
  return { dots, byState, total: dots.size, carriers };
}
