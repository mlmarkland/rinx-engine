/**
 * PR-11 smoke: ARM STRIKE against real NC Aurora rows (districts NC-09, NC-03).
 * Requires targeting-api on :8000 with RINX_FEATURE_SOURCE=aurora (or DB ARNs set).
 */
const API = process.env.TARGETING_API_URL || 'http://127.0.0.1:8000';

async function main() {
  const health = await fetch(`${API}/v1/health`).then((r) => r.json());
  console.log('Health:', health);
  if (health.featureSource !== 'aurora') {
    throw new Error(`Expected featureSource=aurora, got ${health.featureSource}`);
  }

  const body = {
    strikeList: [],
    preset: 'balanced',
    districts: ['NC-09', 'NC-03'],
    linkedByDistrict: {
      'NC-09': [{ id: 99, name: 'NC-09 Test Target', upset: 0.82, state: 'NC' }],
      'NC-03': [{ id: 98, name: 'NC-03 Test Target', upset: 0.78, state: 'NC' }]
    },
    options: { kPerDistrict: 4, minPrimaryPropensity: 0.2, featureSource: 'aurora' }
  };

  const res = await fetch(`${API}/v1/cluster/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const job = await res.json();
  if (!res.ok) throw new Error(`Cluster run failed: ${JSON.stringify(job)}`);

  const result = job.result || job;
  if (result.status !== 'complete') throw new Error(`Job status: ${result.status}`);
  if (!result.segments?.length) throw new Error('No segments from Aurora');

  const mix = { HOT: 0, WARM: 0, COLD: 0 };
  result.segments.forEach((s) => { mix[s.hitRating] = (mix[s.hitRating] || 0) + 1; });

  console.log('OK:', result.featureSource, result.summary);
  console.log('OK: hit mix', mix);
  console.log('Sample segment:', result.segments[0].id, result.segments[0].cdId, result.segments[0].voterCount, result.segments[0].hitRating);
}

main().catch((err) => {
  console.error('AURORA SMOKE FAILED:', err.message);
  process.exit(1);
});