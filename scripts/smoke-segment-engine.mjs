/**
 * PR-20a smoke: segment engine meta + preview on api.rinx.win
 */
const API = process.env.TARGETING_API_URL || 'https://api.rinx.win';
const STAFF_KEY = process.env.RINX_STAFF_API_KEY || '';

const filter = {
  version: 1,
  state: 'NC',
  geography: { congressionalDistricts: ['03'] },
  registration: { status: ['A'], party: ['REP', 'UNA'] },
  elections: { all: [], any: [], none: [] },
  output: { columnSet: 'walk_list', maxRows: 5000 }
};

async function main() {
  const health = await fetch(`${API}/v1/health`).then((r) => r.json());
  console.log('Health:', health);
  if (!health.segmentEngine) {
    throw new Error('segmentEngine not enabled — set Aurora env on targeting-api');
  }

  const headers = { 'Content-Type': 'application/json' };
  if (STAFF_KEY) headers['X-RINX-STAFF-KEY'] = STAFF_KEY;

  const meta = await fetch(`${API}/v1/staff/segments/meta`, { headers });
  if (!meta.ok) throw new Error(`meta failed: ${meta.status} ${await meta.text()}`);
  const metaBody = await meta.json();
  if (!metaBody.ok || !metaBody.counties?.length) {
    throw new Error('meta missing counties');
  }
  console.log('OK: meta', metaBody.congressionalDistricts?.length, 'CDs', metaBody.counties.length, 'counties');

  const preview = await fetch(`${API}/v1/staff/segments/preview`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ filter, role: 'studio' })
  });
  const previewBody = await preview.json();
  if (!preview.ok) throw new Error(`preview failed: ${preview.status} ${JSON.stringify(previewBody)}`);
  if (typeof previewBody.count !== 'number') throw new Error('preview missing count');
  console.log('OK: preview count', previewBody.count, 'warnings', previewBody.warnings);
}

main().catch((err) => {
  console.error('SEGMENT ENGINE SMOKE FAILED:', err.message);
  process.exit(1);
});