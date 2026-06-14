/**
 * Unit tests for Strike Segments geography helpers (mirrors targeting-engine.js).
 * Run: node scripts/test-targeting-geo-logic.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/nc-counties-by-cd.json'), 'utf8'));

function cdNumFromId(cdId) {
  const match = /^[A-Z]{2}-(\d{2})$/.exec(cdId || '');
  return match ? match[1] : cdId;
}

function countiesForDistricts(districts, armGeoMeta) {
  const map = armGeoMeta?.countiesByCd || {};
  if (!districts.length || !Object.keys(map).length) return [];
  const out = new Set();
  districts.forEach((cdId) => {
    (map[cdNumFromId(cdId)] || []).forEach((county) => out.add(county));
  });
  return [...out].sort();
}

function parsePrecinctPaste(raw, counties) {
  const lines = String(raw || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    if (line.includes('|') || line.includes(':')) {
      const sep = line.includes('|') ? '|' : ':';
      const [county, precinct] = line.split(sep).map((s) => s.trim());
      if (county && precinct) out.push({ county: county.toUpperCase(), precinct });
    } else if (counties.length === 1) {
      out.push({ county: counties[0].toUpperCase(), precinct: line });
    }
  }
  return out;
}

function pruneArmGeography(geo, districts, armGeoMeta) {
  if (!geo) return null;
  const allowed = new Set(countiesForDistricts(districts, armGeoMeta));
  const counties = (geo.counties || []).map((c) => String(c).trim().toUpperCase()).filter((c) => allowed.has(c));
  const precincts = (geo.precincts || []).filter((p) => {
    const county = String(p.county || '').trim().toUpperCase();
    return county && allowed.has(county);
  });
  if (!counties.length && !precincts.length) return null;
  return { state: 'NC', counties, precincts };
}

function validateGeoCoversAllDistricts(districts, geo, armGeoMeta) {
  if (!geo || !armGeoMeta?.countiesByCd) return null;
  const touched = new Set([
    ...(geo.counties || []),
    ...(geo.precincts || []).map((p) => p.county),
  ]);
  for (const cdId of districts) {
    const cdNum = cdNumFromId(cdId);
    const allowed = new Set(armGeoMeta.countiesByCd[cdNum] || []);
    if (![...touched].some((c) => allowed.has(c))) {
      return `missing NC-${cdNum}`;
    }
  }
  return null;
}

function dedupeIds(ids) {
  return [...new Set(ids.map((id) => Number(id) || id))];
}

function formatApiError(body, fallback = 'Request failed') {
  if (!body) return fallback;
  if (typeof body.detail === 'string') return body.detail;
  if (Array.isArray(body.detail)) {
    return body.detail.map((d) => d.msg || d.message || String(d)).join('; ');
  }
  return body.error || fallback;
}

const tests = [
  () => {
    const d = countiesForDistricts(['NC-03'], meta);
    if (!d.includes('GREENE')) throw new Error('NC-03 missing GREENE');
  },
  () => {
    const pruned = pruneArmGeography({ counties: ['WAKE'] }, ['NC-03'], meta);
    if (pruned !== null) throw new Error('WAKE should prune away for NC-03-only');
  },
  () => {
    const pruned = pruneArmGeography({ counties: ['GREENE'] }, ['NC-03', 'NC-11'], meta);
    const err = validateGeoCoversAllDistricts(['NC-03', 'NC-11'], pruned, meta);
    if (!err?.includes('NC-11')) throw new Error('GREENE-only must fail Q2 coverage for NC-11');
  },
  () => {
    const err = validateGeoCoversAllDistricts(['NC-03', 'NC-11'], { state: 'NC', counties: ['GREENE'], precincts: [] }, meta);
    if (!err?.includes('NC-11')) throw new Error(`expected NC-11 error got ${err}`);
  },
  () => {
    const err = validateGeoCoversAllDistricts(
      ['NC-03', 'NC-11'],
      { state: 'NC', counties: ['GREENE', 'BUNCOMBE'], precincts: [] },
      meta,
    );
    if (err) throw new Error(`expected pass got ${err}`);
  },
  () => {
    const p = parsePrecinctPaste('GREENE|ARBA\nDUPLIN:ALBE', []);
    if (p.length !== 2 || p[0].county !== 'GREENE') throw new Error('parsePrecinctPaste pipe/colon');
  },
  () => {
    if (dedupeIds([29, 29, 30]).length !== 2) throw new Error('dedupeIds');
  },
  () => {
    const msg = formatApiError({ detail: [{ msg: 'County WAKE is not in strike-list districts' }] });
    if (!msg.includes('WAKE')) throw new Error('formatApiError array');
  },
];

let failed = 0;
for (const [i, t] of tests.entries()) {
  try {
    t();
    console.log(`PASS test ${i + 1}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL test ${i + 1}:`, err.message);
  }
}
process.exit(failed ? 1 : 0);