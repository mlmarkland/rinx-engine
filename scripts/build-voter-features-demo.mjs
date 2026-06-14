/**
 * PR-1: Build synthetic precinct-aggregate voter feature rows for targeted CDs.
 * No PII — segment-level counts and scores only.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function rnd(seed, min, max) {
  const x = Math.sin(seed) * 10000;
  const f = x - Math.floor(x);
  return min + f * (max - min);
}

function main() {
  const targeting = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'district-targeting.json'), 'utf8')
  );
  const cds = Object.keys(targeting.byDistrict || {}).sort();
  const segments = [];
  const perCd = 10;

  for (const cdId of cds) {
    const base = hash(cdId);
    for (let i = 0; i < perCd; i++) {
      const seed = base + i * 97;
      segments.push({
        segmentId: `${cdId}-s${String(i + 1).padStart(2, '0')}`,
        cdId,
        voterCount: Math.round(rnd(seed, 800, 4200)),
        primaryPropensity: Number(rnd(seed + 1, 0.22, 0.78).toFixed(3)),
        generalTurnout: Number(rnd(seed + 2, 0.35, 0.92).toFixed(3)),
        borderScore: Number(rnd(seed + 3, 0.25, 0.98).toFixed(3)),
        spendingScore: Number(rnd(seed + 4, 0.25, 0.98).toFixed(3)),
        cultureScore: Number(rnd(seed + 5, 0.25, 0.98).toFixed(3)),
        establishmentLean: Number(rnd(seed + 6, 0.08, 0.75).toFixed(3))
      });
    }
  }

  const out = {
    meta: {
      updated: new Date().toISOString().slice(0, 10),
      source: 'build-voter-features-demo.mjs',
      granularity: 'synthetic-segment',
      districtCount: cds.length,
      segmentCount: segments.length
    },
    segments
  };

  const outPath = path.join(ROOT, 'data', 'voter-features-demo.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`Wrote ${segments.length} segments across ${cds.length} districts → ${outPath}`);
}

main();