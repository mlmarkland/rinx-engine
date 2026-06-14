/**
 * Fetch Cook PVI for all House districts from Wikipedia wikitext
 * and merge into data/cd-pvi.json (+ refresh cd118.geojson PVI props).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PVI_PATH = path.join(ROOT, 'data', 'cd-pvi.json');
const GEO_PATH = path.join(ROOT, 'data', 'cd118.geojson');
const META_PATH = path.join(ROOT, 'data', 'district-meta.json');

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

function pviLabel(pvi) {
  return pvi > 0 ? `R+${pvi}` : pvi < 0 ? `D+${Math.abs(pvi)}` : 'EVEN';
}

function toCdId(stateName, districtRaw) {
  const state = STATE_ABBR[stateName];
  if (!state) return null;
  const d = String(districtRaw).toUpperCase();
  const num = d === 'AL' || d === 'AT-LARGE' || d === 'AT LARGE' ? 1 : parseInt(districtRaw, 10);
  if (!num) return null;
  return `${state}-${String(num).padStart(2, '0')}`;
}

function parseParty(line) {
  if (/Democratic/i.test(line)) return 'D';
  if (/Republican/i.test(line)) return 'R';
  return null;
}

async function fetchWikiPvi() {
  const url = 'https://en.wikipedia.org/w/api.php?action=parse&page=Cook_Partisan_Voting_Index&prop=wikitext&format=json';
  const res = await fetch(url, { headers: { 'User-Agent': 'RINX-PAC/1.0 (district map data build)' } });
  if (!res.ok) throw new Error(`Wikipedia API ${res.status}`);
  const data = await res.json();
  const text = data.parse?.wikitext?.['*'] || '';
  const re = /\{\{ushr\|([^|]+)\|([^|]+)\|X\}\}\s*\n\|\s*\{\{Shading PVI\|([RD])\|(\d+)\}\}\s*\n\|([^\n]+)/g;
  const districts = {};
  const meta = {};
  let m;
  while ((m = re.exec(text)) !== null) {
    const cdId = toCdId(m[1], m[2]);
    if (!cdId) continue;
    const pvi = m[3] === 'R' ? parseInt(m[4], 10) : -parseInt(m[4], 10);
    const [state, dist] = cdId.split('-');
    districts[cdId] = {
      pvi,
      state,
      district: parseInt(dist, 10),
      label: pviLabel(pvi),
      source: 'cook-wikipedia-2024'
    };
    const party = parseParty(m[5]);
    if (party) meta[cdId] = { party, source: 'cook-wikipedia-2024' };
  }
  return { districts, meta };
}

function mergeIntoFiles(wikiDistricts, wikiMeta) {
  const existing = JSON.parse(fs.readFileSync(PVI_PATH, 'utf8'));
  const merged = { ...existing.districts };
  for (const [cdId, d] of Object.entries(wikiDistricts)) {
    merged[cdId] = { ...merged[cdId], ...d, source: 'cook-wikipedia-2024' };
  }

  const out = {
    meta: {
      ...existing.meta,
      source: 'Cook PVI (Wikipedia 2024 table) + CD118 boundaries',
      updated: new Date().toISOString().slice(0, 10),
      wikiDistricts: Object.keys(wikiDistricts).length
    },
    districts: merged
  };
  fs.writeFileSync(PVI_PATH, JSON.stringify(out, null, 2));

  const prevMeta = fs.existsSync(META_PATH) ? JSON.parse(fs.readFileSync(META_PATH, 'utf8')) : { districts: {} };
  const mergedMeta = { ...prevMeta.districts };
  for (const [cdId, d] of Object.entries(wikiMeta)) {
    mergedMeta[cdId] = { ...mergedMeta[cdId], ...d };
  }
  fs.writeFileSync(META_PATH, JSON.stringify({
    meta: { updated: new Date().toISOString().slice(0, 10), source: 'Cook PVI Wikipedia + RINX targeting' },
    districts: mergedMeta
  }, null, 2));

  if (fs.existsSync(GEO_PATH)) {
    const geo = JSON.parse(fs.readFileSync(GEO_PATH, 'utf8'));
    for (const f of geo.features || []) {
      const cdId = f.properties?.cd_id;
      if (cdId && merged[cdId]) f.properties.pvi = merged[cdId].pvi;
    }
    fs.writeFileSync(GEO_PATH, JSON.stringify(geo));
  }

  return { updated: Object.keys(wikiDistricts).length, total: Object.keys(merged).length };
}

async function main() {
  console.log('Fetching Cook PVI from Wikipedia…');
  const { districts, meta } = await fetchWikiPvi();
  console.log(`Parsed ${Object.keys(districts).length} districts, ${Object.keys(meta).length} party tags`);
  const { updated, total } = mergeIntoFiles(districts, meta);
  console.log(`Merged ${updated} → data/cd-pvi.json (${total} total districts)`);
}

main().catch((e) => { console.error(e); process.exit(1); });