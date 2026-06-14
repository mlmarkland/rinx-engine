/**
 * PR-14 smoke: staff_ops sync via targeting API.
 */
const API = process.env.TARGETING_API_URL || 'https://api.rinx.win';
const STAFF_KEY = process.env.RINX_STAFF_API_KEY || '';

async function main() {
  const health = await fetch(`${API}/v1/health`).then((r) => r.json());
  console.log('Health:', health);
  if (!health.staffOpsSync) {
    throw new Error('staffOpsSync not enabled on API — redeploy targeting-api with staff_ops.py');
  }

  const jobId = `clu_smoke_${Date.now().toString(36)}`;
  const job = {
    jobId,
    status: 'complete',
    strikeList: [1],
    preset: 'balanced',
    districts: ['NC-09'],
    featureSource: 'aurora',
    featureSet: 'pr-12-nc-history',
    summary: { segmentCount: 1, totalVoters: 100, districtCount: 1 },
    segments: [{ id: 'nc_09_alpha', cdId: 'NC-09', voterCount: 100 }],
    completedAt: new Date().toISOString()
  };

  const headers = { 'Content-Type': 'application/json' };
  if (STAFF_KEY) headers['X-RINX-STAFF-KEY'] = STAFF_KEY;

  const sync = await fetch(`${API}/v1/staff/jobs/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ job, actor: 'smoke-staff-ops' })
  });
  const syncBody = await sync.json();
  if (!sync.ok) throw new Error(`Sync failed: ${JSON.stringify(syncBody)}`);
  console.log('OK: staff sync', syncBody);

  const review = await fetch(`${API}/v1/staff/jobs/${jobId}/review`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ reviewedBy: 'smoke-test', reviewNote: 'PR-14 smoke', reviewStatus: 'reviewed' })
  });
  const reviewBody = await review.json();
  if (!review.ok) throw new Error(`Review failed: ${JSON.stringify(reviewBody)}`);
  console.log('OK: mark reviewed', reviewBody);
}

main().catch((err) => {
  console.error('STAFF OPS SMOKE FAILED:', err.message);
  process.exit(1);
});