/**
 * Build district-level targeting manifest from top25rinos.json
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const HOUSE_CD = {
  'Rodney Davis': 'IL-13',
  'Tom Reed': 'NY-23',
  'Peter King': 'NY-02',
  'Jeff Fortenberry': 'NE-01',
  'Ken Calvert': 'CA-41',
  'Maria Elvira Salazar': 'FL-27',
  'David Schweikert': 'AZ-01',
  'Larry Bucshon': 'IN-08',
  'Greg Pence': 'IN-06',
  'Mike Kelly': 'PA-16',
  'Mike Simpson': 'ID-02',
  'Ann Wagner': 'MO-02',
  'Chris Smith': 'NJ-04',
  'Victoria Spartz': 'IN-05',
  'Brian Fitzpatrick': 'PA-01',
  'Gregory Murphy': 'NC-03',
  'Chuck Edwards': 'NC-11'
};

function loadPvi() {
  const pviPath = path.join(ROOT, 'data', 'cd-pvi.json');
  const raw = JSON.parse(fs.readFileSync(pviPath, 'utf8'));
  const byState = new Map();
  for (const [cdId, d] of Object.entries(raw.districts || {})) {
    if (!byState.has(d.state)) byState.set(d.state, []);
    byState.get(d.state).push({ cd_id: cdId, pvi: d.pvi });
  }
  for (const list of byState.values()) list.sort((a, b) => a.pvi - b.pvi);
  return byState;
}

function proxyDistricts(state, chamber, pviByState, count = 2) {
  const list = (pviByState.get(state) || []).filter((d) => d.pvi > 0);
  if (chamber === 'U.S. Senate') return list.slice(0, Math.min(3, list.length)).map((d) => d.cd_id);
  return list.slice(0, count).map((d) => d.cd_id);
}

function resolveTargeting(candidate, pviByState) {
  const cd = candidate.district
    ? `${candidate.state}-${String(candidate.district).padStart(2, '0')}`
    : HOUSE_CD[candidate.name] || null;

  if (candidate.chamber === 'U.S. House' && cd) {
    return { targetScope: 'district', targetDistricts: [cd], district: cd };
  }

  const districts = proxyDistricts(candidate.state, candidate.chamber, pviByState, 3);
  return {
    targetScope: candidate.chamber === 'U.S. Senate' ? 'state-senate' : 'state-leg',
    targetDistricts: districts,
    district: cd
  };
}

function main() {
  const srcPath = path.join(ROOT, 'top25rinos.json');
  const data = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  const pviByState = loadPvi();

  const byCandidateId = {};
  const byDistrict = {};

  for (const c of data.candidates || []) {
    const t = resolveTargeting(c, pviByState);
    byCandidateId[String(c.id)] = {
      id: c.id,
      name: c.name,
      state: c.state,
      chamber: c.chamber,
      upset: c.upset,
      ...t
    };
    for (const cdId of t.targetDistricts) {
      if (!byDistrict[cdId]) byDistrict[cdId] = { candidateIds: [], names: [] };
      if (!byDistrict[cdId].candidateIds.includes(c.id)) {
        byDistrict[cdId].candidateIds.push(c.id);
        byDistrict[cdId].names.push(c.name);
      }
    }
  }

  const out = {
    meta: {
      source: 'top25rinos.json',
      updated: new Date().toISOString().slice(0, 10),
      congress: 118
    },
    byCandidateId,
    byDistrict
  };

  fs.writeFileSync(path.join(ROOT, 'data', 'district-targeting.json'), JSON.stringify(out, null, 2));

  const enriched = (data.candidates || []).map((c) => {
    const t = byCandidateId[String(c.id)];
    return {
      ...c,
      district: t?.district?.split('-')[1] ? parseInt(t.district.split('-')[1], 10) : c.district,
      targetDistricts: t?.targetDistricts || [],
      targetScope: t?.targetScope || 'state-leg'
    };
  });

  fs.writeFileSync(srcPath, JSON.stringify({ ...data, candidates: enriched }, null, 2));
  console.log(`Targeting: ${Object.keys(byCandidateId).length} candidates, ${Object.keys(byDistrict).length} districts`);
}

main();