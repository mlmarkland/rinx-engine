/**
 * PR-16: Add missing CD118 features (at-large + RI) to data/cd118.geojson.
 * Source: JeffreyBLewis/congressional-district-boundaries.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GEO_PATH = path.join(__dirname, '..', 'data', 'cd118.geojson');
const PVI_PATH = path.join(__dirname, '..', 'data', 'cd-pvi.json');
const BASE = 'https://raw.githubusercontent.com/JeffreyBLewis/congressional-district-boundaries/master/GeoJson';

const AT_LARGE = [
  { state: 'ND', file: 'North%20Dakota_051_to_119.geojson', lean: 21 },
  { state: 'SD', file: 'South%20Dakota_051_to_119.geojson', lean: 17 },
  { state: 'WY', file: 'Wyoming_051_to_119.geojson', lean: 26 },
  { state: 'ID', file: 'Idaho_051_to_065.geojson', lean: 19 },
  { state: 'VT', file: 'Vermont_013_to_119.geojson', lean: -17 },
  { state: 'DE', file: 'Delaware_115_to_119.geojson', lean: -8 },
];

const MULTI_DISTRICT = [
  { state: 'RI', file: 'Rhode%20Island_115_to_119.geojson', districts: [1, 2] },
];

function roundCoord(n, places = 3) {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

function simplifyGeometry(geom, places = 3) {
  const roundRing = (ring) => ring.map(([x, y]) => [roundCoord(x, places), roundCoord(y, places)]);
  if (geom.type === 'Polygon') {
    return { type: 'Polygon', coordinates: geom.coordinates.map(roundRing) };
  }
  if (geom.type === 'MultiPolygon') {
    return { type: 'MultiPolygon', coordinates: geom.coordinates.map((poly) => poly.map(roundRing)) };
  }
  return geom;
}

function pviLabel(lean) {
  if (lean > 0) return `R+${lean}`;
  if (lean < 0) return `D+${Math.abs(lean)}`;
  return 'EVEN';
}

async function fetchGeo(file) {
  const res = await fetch(`${BASE}/${file}`);
  if (!res.ok) throw new Error(`Failed ${file}: ${res.status}`);
  return res.json();
}

async function fetchAtLarge(state, file, lean) {
  const geo = await fetchGeo(file);
  const feat = (geo.features || []).find((f) => Number(f.properties?.district) === 0);
  if (!feat) throw new Error(`No district 0 in ${file}`);
  const cdId = `${state}-00`;
  return {
    type: 'Feature',
    properties: { cd_id: cdId, state, district: 0, pvi: lean },
    geometry: simplifyGeometry(feat.geometry),
  };
}

async function fetchDistrictFeatures(state, file, districts, pviDistricts) {
  const geo = await fetchGeo(file);
  const out = [];
  for (const district of districts) {
    const cdId = `${state}-${String(district).padStart(2, '0')}`;
    const feat = (geo.features || []).find((f) => Number(f.properties?.district) === district);
    if (!feat) throw new Error(`No district ${district} in ${file}`);
    const lean = pviDistricts[cdId]?.pvi ?? 0;
    out.push({
      type: 'Feature',
      properties: { cd_id: cdId, state, district, pvi: lean },
      geometry: simplifyGeometry(feat.geometry),
    });
  }
  return out;
}

async function main() {
  const collection = JSON.parse(fs.readFileSync(GEO_PATH, 'utf8'));
  const existing = new Set(collection.features.map((f) => f.properties?.cd_id));
  const pvi = JSON.parse(fs.readFileSync(PVI_PATH, 'utf8'));
  const pviDistricts = pvi.districts || {};

  let added = 0;
  for (const entry of AT_LARGE) {
    const cdId = `${entry.state}-00`;
    if (existing.has(cdId)) {
      console.log(`skip ${cdId} (already present)`);
      continue;
    }
    const feature = await fetchAtLarge(entry.state, entry.file, entry.lean);
    collection.features.push(feature);
    pviDistricts[cdId] = {
      pvi: entry.lean,
      state: entry.state,
      district: 0,
      label: pviLabel(entry.lean),
    };
    existing.add(cdId);
    added += 1;
    console.log(`added ${cdId}`);
  }

  for (const entry of MULTI_DISTRICT) {
    const missing = entry.districts
      .map((d) => `${entry.state}-${String(d).padStart(2, '0')}`)
      .filter((cdId) => !existing.has(cdId));
    if (!missing.length) {
      console.log(`skip ${entry.state} districts (already present)`);
      continue;
    }
    const features = await fetchDistrictFeatures(entry.state, entry.file, entry.districts, pviDistricts);
    for (const feature of features) {
      const cdId = feature.properties.cd_id;
      if (existing.has(cdId)) continue;
      collection.features.push(feature);
      existing.add(cdId);
      added += 1;
      console.log(`added ${cdId}`);
    }
  }

  if (added > 0) {
    pvi.districts = pviDistricts;
    pvi.meta = pvi.meta || {};
    pvi.meta.updated = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(GEO_PATH, JSON.stringify(collection));
    fs.writeFileSync(PVI_PATH, JSON.stringify(pvi, null, 2));
  }
  console.log(`Done — ${collection.features.length} features (${added} added)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});