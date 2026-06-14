/**
 * PR-21 ARM + geography API stress tests (live api.rinx.win).
 * Run: node scripts/stress-arm-geo.mjs
 */
const API = (process.env.RINX_TARGETING_API_URL || 'https://api.rinx.win').replace(/\/$/, '');

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function pollJob(jobId, maxMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const res = await fetch(`${API}/v1/cluster/run/${jobId}`, { cache: 'no-store' });
    const job = await res.json();
    if (job.status !== 'running') return job;
    await sleep(2000);
  }
  throw new Error(`timeout ${jobId}`);
}

async function armRun(payload, label) {
  const res = await fetch(`${API}/v1/cluster/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const created = await res.json();
  if (!res.ok) {
    const detail = typeof created.detail === 'string'
      ? created.detail
      : JSON.stringify(created.detail || created);
    return { label, ok: false, status: res.status, detail };
  }
  const job = created.status === 'running'
    ? await pollJob(created.jobId)
    : created;
  return {
    label,
    ok: job.status === 'complete' && (job.segments?.length || 0) > 0,
    status: job.status,
    segments: job.segments?.length || 0,
    voters: job.summary?.totalVoters || 0,
    geography: job.geography || null,
    error: job.error || null,
    hasSegGeo: (job.segments || []).every((s) => s.geography?.counties?.length > 0 || s.voterCount > 0),
  };
}

const tests = [
  {
    label: 'NC-03 full CD',
    payload: {
      strikeList: [29],
      preset: 'balanced',
      districts: ['NC-03'],
      linkedByDistrict: { 'NC-03': [{ name: 'Gregory Murphy', upset: 0.72 }] },
      options: { kPerDistrict: 4, minPrimaryPropensity: null, featureSource: 'aurora' },
    },
    expectOk: true,
  },
  {
    label: 'NC-03 GREENE county only',
    payload: {
      strikeList: [29],
      preset: 'balanced',
      districts: ['NC-03'],
      geography: { state: 'NC', counties: ['GREENE'], precincts: [] },
      options: { kPerDistrict: 4, minPrimaryPropensity: null, featureSource: 'aurora' },
    },
    expectOk: true,
  },
  {
    label: 'NC-03 invalid WAKE county',
    payload: {
      strikeList: [29],
      preset: 'balanced',
      districts: ['NC-03'],
      geography: { state: 'NC', counties: ['WAKE'], precincts: [] },
      options: { kPerDistrict: 4, minPrimaryPropensity: null, featureSource: 'aurora' },
    },
    expectOk: false,
    expectStatus: 400,
  },
  {
    label: 'NC-03+NC-11 geo only GREENE (Q2 fail)',
    payload: {
      strikeList: [29, 30],
      preset: 'balanced',
      districts: ['NC-03', 'NC-11'],
      geography: { state: 'NC', counties: ['GREENE'], precincts: [] },
      options: { kPerDistrict: 4, minPrimaryPropensity: null, featureSource: 'aurora' },
    },
    expectOk: false,
    expectStatus: 400,
  },
  {
    label: 'NC-03+NC-11 multi-CD valid geo',
    payload: {
      strikeList: [29, 30],
      preset: 'balanced',
      districts: ['NC-03', 'NC-11'],
      geography: { state: 'NC', counties: ['GREENE', 'BUNCOMBE'], precincts: [] },
      options: { kPerDistrict: 4, minPrimaryPropensity: null, featureSource: 'aurora' },
    },
    expectOk: true,
  },
  {
    label: 'NC-03 precinct pair',
    payload: {
      strikeList: [29],
      preset: 'balanced',
      districts: ['NC-03'],
      geography: { state: 'NC', counties: [], precincts: [{ county: 'GREENE', precinct: 'ARBA' }] },
      options: { kPerDistrict: 4, minPrimaryPropensity: null, featureSource: 'aurora' },
    },
    expectOk: true,
  },
  {
    label: 'empty districts',
    payload: {
      strikeList: [29],
      preset: 'balanced',
      districts: [],
      options: { kPerDistrict: 4, minPrimaryPropensity: null, featureSource: 'aurora' },
    },
    expectOk: false,
    expectStatus: 400,
  },
  {
    label: 'non-NC district only',
    payload: {
      strikeList: [1],
      preset: 'balanced',
      districts: ['ME-02'],
      options: { kPerDistrict: 4, minPrimaryPropensity: null, featureSource: 'aurora' },
    },
    expectOk: false,
    expectComplete: true,
  },
];

let failed = 0;
for (const t of tests) {
  const result = await armRun(t.payload, t.label);
  const pass = t.expectStatus
    ? !result.ok && result.status === t.expectStatus
    : t.expectComplete
      ? result.status === 'complete' && (t.expectOk ? result.ok : !result.ok || result.segments === 0)
      : t.expectOk ? result.ok : !result.ok;
  if (!pass) {
    failed += 1;
    console.error('FAIL', t.label, JSON.stringify(result));
  } else {
    console.log('PASS', t.label, result.ok ? `${result.segments} segs` : result.detail || result.error || result.status);
  }
}

const metaRes = await fetch(`${API}/v1/public/arm/meta`);
const meta = await metaRes.json();
if (!meta.countiesByCd?.['03']?.includes('GREENE')) {
  console.error('FAIL public meta missing GREENE in NC-03');
  failed += 1;
} else {
  console.log('PASS public arm meta');
}

process.exit(failed ? 1 : 0);