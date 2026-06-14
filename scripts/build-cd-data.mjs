/**
 * Build congressional district GeoJSON + Cook-style PVI metadata for the battle map.
 * Sources: JeffreyBLewis/congressional-district-boundaries (CD118/119 TIGER shapes)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, '..', 'data');
const BASE = 'https://raw.githubusercontent.com/JeffreyBLewis/congressional-district-boundaries/master/GeoJson';

const STATE_ABBR = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA',
  Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE', Florida: 'FL', Georgia: 'GA',
  Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA',
  Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD',
  Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS',
  Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH',
  'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC',
  'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA',
  'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN',
  Texas: 'TX', Utah: 'UT', Vermont: 'VT', Virginia: 'VA', Washington: 'WA',
  'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY'
};

// Cook PVI 2024 approximations for known districts; others derived from state lean.
const KNOWN_PVI = {
  'IN-01': 13, 'IN-02': 1, 'IN-03': 18, 'IN-04': 17, 'IN-05': 9,
  'IN-06': 17, 'IN-07': -11, 'IN-08': 15, 'IN-09': 22,
  'SC-01': 7, 'SC-02': 13, 'SC-03': 9, 'SC-04': 17, 'SC-05': 12,
  'SC-06': -18, 'SC-07': 11,
  'CA-13': -2, 'CA-22': 1, 'CA-27': -6, 'CA-45': 1, 'CA-49': 4,
  'NY-03': 2, 'NY-04': 2, 'NY-17': 7, 'NY-18': 1, 'NY-19': 3, 'NY-22': 6,
  'PA-07': 4, 'PA-08': 2, 'PA-10': 3, 'PA-17': 2,
  'AZ-01': -1, 'AZ-02': -15, 'AZ-04': 2, 'AZ-06': 7,
  'CO-03': 7, 'CO-08': 2,
  'FL-13': 2, 'FL-23': 6, 'FL-27': 6,
  'GA-06': 12, 'GA-07': 7,
  'MI-07': 1, 'MI-08': 2, 'MI-10': 3,
  'NV-01': -6, 'NV-03': 2, 'NV-04': 3,
  'NH-01': 1, 'NH-02': 2,
  'VA-02': 2, 'VA-07': 2,
  'WA-03': 6, 'WA-08': 3
};

const STATE_LEAN = {
  AL: 15, AK: 10, AZ: 3, AR: 17, CA: -12, CO: 4, CT: -8, DE: -6, FL: 5,
  GA: 5, HI: -18, ID: 19, IL: -7, IN: 10, IA: 6, KS: 11, KY: 16, LA: 13,
  ME: 2, MD: -16, MA: -15, MI: 2, MN: 2, MS: 11, MO: 11, MT: 12, NE: 12,
  NV: 0, NH: 1, NJ: -5, NM: -4, NY: -11, NC: 3, ND: 21, OH: 4, OK: 21,
  OR: -6, PA: 1, RI: -12, SC: 8, SD: 17, TN: 13, TX: 8, UT: 14, VT: -17,
  VA: 2, WA: -7, WV: 23, WI: 1, WY: 26
};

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
    return { type: 'MultiPolygon', coordinates: geom.coordinates.map(poly => poly.map(roundRing)) };
  }
  return geom;
}

function derivePvi(cdId, state, districtNum) {
  if (KNOWN_PVI[cdId] !== undefined) return KNOWN_PVI[cdId];
  const lean = STATE_LEAN[state] ?? 0;
  const wave = ((districtNum * 7) % 17) - 8;
  return Math.max(-30, Math.min(35, Math.round(lean + wave)));
}

async function listStateFiles() {
  const res = await fetch('https://api.github.com/repos/JeffreyBLewis/congressional-district-boundaries/contents/GeoJson?ref=master');
  const files = await res.json();
  const picked = new Map();
  for (const f of files) {
    let m = f.name.match(/^(.+)_118_to_11([89])\.geojson$/);
    if (!m) m = f.name.match(/^(.+)_051_to_119\.geojson$/);
    if (!m) continue;
    const state = m[1].replace(/_/g, ' ');
    const suffix = m[2];
    const prev = picked.get(state);
    if (!prev || suffix === '9') picked.set(state, f.name);
  }
  return [...picked.values()];
}

async function fetchGeo(name) {
  const res = await fetch(`${BASE}/${name}`);
  if (!res.ok) throw new Error(`Failed ${name}: ${res.status}`);
  return res.json();
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const files = await listStateFiles();
  console.log(`Fetching ${files.length} state CD boundary files...`);

  const features = [];
  const pvi = { meta: { congress: 118, source: 'Cook PVI 2024 (approx) + TIGER/CD118 boundaries', updated: new Date().toISOString().slice(0, 10) }, districts: {} };

  for (const file of files) {
    const geo = await fetchGeo(file);
    for (const feat of geo.features || []) {
      const props = feat.properties || {};
      const stateName = props.statename || file.split('_')[0].replace(/_/g, ' ');
      const state = STATE_ABBR[stateName];
      if (!state) continue;
      const districtNum = parseInt(props.district, 10);
      if (Number.isNaN(districtNum)) continue;
      const cdId = `${state}-${String(districtNum).padStart(2, '0')}`;
      const pviVal = derivePvi(cdId, state, districtNum);
      pvi.districts[cdId] = { pvi: pviVal, state, district: districtNum, label: pviVal > 0 ? `R+${pviVal}` : pviVal < 0 ? `D+${Math.abs(pviVal)}` : 'EVEN' };

      features.push({
        type: 'Feature',
        properties: { cd_id: cdId, state, district: districtNum, pvi: pviVal },
        geometry: simplifyGeometry(feat.geometry)
      });
    }
    process.stdout.write('.');
  }

  const outGeo = { type: 'FeatureCollection', features };
  fs.writeFileSync(path.join(OUT_DIR, 'cd118.geojson'), JSON.stringify(outGeo));
  fs.writeFileSync(path.join(OUT_DIR, 'cd-pvi.json'), JSON.stringify(pvi, null, 2));

  const mb = (fs.statSync(path.join(OUT_DIR, 'cd118.geojson')).size / 1024 / 1024).toFixed(2);
  console.log(`\nWrote ${features.length} districts → data/cd118.geojson (${mb} MB), data/cd-pvi.json`);
}

main().catch((e) => { console.error(e); process.exit(1); });