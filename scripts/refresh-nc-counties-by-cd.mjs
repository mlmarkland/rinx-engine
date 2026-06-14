/**
 * Refresh data/nc-counties-by-cd.json from GET /v1/public/arm/meta (or staff meta fallback).
 * Run: node scripts/refresh-nc-counties-by-cd.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'nc-counties-by-cd.json');
const API = (process.env.RINX_TARGETING_API_URL || 'https://api.rinx.win').replace(/\/$/, '');
const STAFF_KEY = (process.env.RINX_STAFF_API_KEY || '').trim();

async function fetchMeta() {
  const publicUrl = `${API}/v1/public/arm/meta`;
  try {
    const res = await fetch(publicUrl, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data.ok && data.countiesByCd) return data;
    }
  } catch {
    /* fall through */
  }

  if (!STAFF_KEY) {
    throw new Error(
      'Public meta unavailable and RINX_STAFF_API_KEY unset — cannot refresh fallback JSON'
    );
  }
  const staffUrl = `${API}/v1/staff/segments/meta`;
  const res = await fetch(staffUrl, {
    headers: { 'X-RINX-STAFF-KEY': STAFF_KEY },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Staff meta failed: ${res.status}`);
  const data = await res.json();
  return {
    ok: true,
    state: 'NC',
    congressionalDistricts: data.congressionalDistricts || [],
    countiesByCd: data.countiesByCd || {},
    precinctLabel: 'Precinct',
    geoHelp:
      'Select counties within your strike-list districts. Precinct: COUNTY|PRECINCT per line.',
  };
}

const meta = await fetchMeta();
fs.writeFileSync(OUT, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
console.log(`Wrote ${OUT} (${Object.keys(meta.countiesByCd || {}).length} CDs)`);