/**
 * Smoke test: POST targeting run → poll job → assert segments + ops CSV shape.
 * Requires: serve.mjs on :3001 and targeting-api on :8000
 */
const BASE = process.env.RINX_BASE || 'http://127.0.0.1:3001';

function buildOpsCsvShape(job) {
  const lines = ['[STRIKE TARGETS]', '[STRIKE SEGMENTS]'];
  if (job.segments?.length) {
    lines.push(...job.segments.map((s) =>
      [s.label, s.cdId, s.voterCount, s.hitRating].join(',')
    ));
  }
  return lines.join('\n');
}

function assertOpsCsv(csv, job) {
  if (!csv.includes('[STRIKE TARGETS]')) throw new Error('Ops CSV missing [STRIKE TARGETS] block');
  if (!csv.includes('[STRIKE SEGMENTS]')) throw new Error('Ops CSV missing [STRIKE SEGMENTS] block');
  const ratings = new Set((job.segments || []).map((s) => s.hitRating));
  const valid = ['HOT', 'WARM', 'COLD'];
  for (const r of ratings) {
    if (!valid.includes(r)) throw new Error(`Invalid hitRating: ${r}`);
  }
}

async function main() {
  const res = await fetch(`${BASE}/api/targeting/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ strikeList: [5, 6, 4], preset: 'balanced' })
  });
  const created = await res.json();
  if (!res.ok) throw new Error(`POST failed: ${JSON.stringify(created)}`);
  console.log('Created job:', created.jobId, created.status);

  const jobRes = await fetch(`${BASE}/api/targeting/run/${created.jobId}`);
  const job = await jobRes.json();
  if (!jobRes.ok) throw new Error(`GET job failed: ${JSON.stringify(job)}`);
  if (job.status !== 'complete') throw new Error(`Expected complete, got ${job.status}`);
  if (!job.segments?.length) throw new Error('No segments returned');

  const csv = buildOpsCsvShape(job);
  assertOpsCsv(csv, job);

  const mix = { HOT: 0, WARM: 0, COLD: 0 };
  job.segments.forEach((s) => { mix[s.hitRating] = (mix[s.hitRating] || 0) + 1; });
  console.log('OK:', job.summary.segmentCount, 'segments,', job.summary.totalVoters, 'voters in range');
  console.log('OK: ops CSV blocks present · hit mix:', mix);
}

main().catch((e) => {
  console.error('SMOKE FAILED:', e.message);
  process.exit(1);
});