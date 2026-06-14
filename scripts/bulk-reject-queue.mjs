#!/usr/bin/env node
/**
 * Bulk-reject all unreviewed pending_review ARM jobs (break-glass ops).
 * Usage: STAFF_KEY=... node scripts/bulk-reject-queue.mjs [--note "..."]
 */
const apiBase = process.env.RINX_API_BASE || 'https://api.rinx.win';
const key = process.env.STAFF_KEY || process.env.KEY;
const note =
  process.argv.includes('--note')
    ? process.argv[process.argv.indexOf('--note') + 1]
    : 'Bulk-reject dev/test ARM artifacts (eng script)';

if (!key) {
  console.error('Set STAFF_KEY or KEY');
  process.exit(1);
}

const headers = { 'X-RINX-STAFF-KEY': key, 'Content-Type': 'application/json' };

const list = await fetch(`${apiBase}/v1/staff/jobs?limit=200`, { headers }).then((r) =>
  r.json(),
);
const pending = (list.jobs || []).filter(
  (j) =>
    j.reviewStatus === 'unreviewed' &&
    j.status === 'pending_review' &&
    (j.segmentCount || 0) > 0,
);

console.log('awaiting (from list filter):', pending.length);

if (!pending.length) {
  const q = await fetch(`${apiBase}/v1/staff/jobs/queue-summary`, { headers }).then((r) =>
    r.json(),
  );
  console.log('queue-summary:', JSON.stringify(q));
  process.exit(0);
}

const body = {
  reviewedBy: 'eng-bulk-reject-script',
  decisions: pending.map((j) => ({
    jobId: j.jobId,
    reviewStatus: 'rejected',
    reviewNote: note,
  })),
};

const res = await fetch(`${apiBase}/v1/staff/jobs/bulk-review`, {
  method: 'POST',
  headers,
  body: JSON.stringify(body),
});
const out = await res.json();
console.log('bulk-review:', res.status, JSON.stringify(out, null, 2));

const q = await fetch(`${apiBase}/v1/staff/jobs/queue-summary`, { headers }).then((r) =>
  r.json(),
);
console.log('queue-summary after:', JSON.stringify(q));