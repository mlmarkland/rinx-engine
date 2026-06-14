/**
 * PR-3A — build simplified CD118 GeoJSON for web map (national zoom).
 * Source: data/cd118.geojson (full precision, dev/archive)
 * Output: data/cd118-web.geojson (deployed as data/cd118.geojson in production)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import simplify from '@turf/simplify';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'data', 'cd118.geojson');
const OUT = path.join(ROOT, 'data', 'cd118-web.geojson');
const TOLERANCE = 0.012;
const KEEP_PROPS = ['cd_id', 'state', 'district', 'pvi'];

function stripFeature(feature) {
  const props = feature.properties || {};
  const slim = {};
  for (const key of KEEP_PROPS) {
    if (props[key] !== undefined) slim[key] = props[key];
  }
  if (slim.pvi === undefined) slim.pvi = 0;
  return {
    type: 'Feature',
    properties: slim,
    geometry: feature.geometry
  };
}

export function buildWebGeojson({ src = SRC, out = OUT, tolerance = TOLERANCE } = {}) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing source GeoJSON: ${src}`);
  }

  const raw = JSON.parse(fs.readFileSync(src, 'utf8'));
  if (!raw.features?.length) {
    throw new Error('Source GeoJSON has no features');
  }

  const stripped = {
    type: 'FeatureCollection',
    features: raw.features.map(stripFeature)
  };

  const simplified = simplify(stripped, {
    tolerance,
    highQuality: true,
    mutate: false
  });

  simplified.features = simplified.features.filter((f) => f.geometry);

  const json = JSON.stringify(simplified);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, json);

  const srcKb = Math.round(fs.statSync(src).size / 1024);
  const outKb = Math.round(json.length / 1024);
  const pct = Math.round((1 - json.length / fs.statSync(src).size) * 100);

  return {
    src,
    out,
    features: simplified.features.length,
    srcKb,
    outKb,
    reductionPct: pct,
    tolerance
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const stats = buildWebGeojson();
  console.log(
    `cd118-web.geojson: ${stats.features} features, ${stats.outKb} KB (${stats.reductionPct}% smaller than ${stats.srcKb} KB source, tolerance ${stats.tolerance})`
  );
}