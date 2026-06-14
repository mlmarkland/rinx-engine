#!/usr/bin/env node
/**
 * Publish Merkle holder attestation trace (hardline fallback B).
 * node scripts/cog-publish-trace.mjs
 */
const API = process.env.RINX_API_URL || 'https://api.rinx.win';
const KEY = process.env.RINX_STAFF_API_KEY || '';

async function main() {
  if (!KEY) {
    console.error('Set RINX_STAFF_API_KEY');
    process.exit(1);
  }
  const res = await fetch(`${API}/v1/internal/cog/trace/publish`, {
    method: 'POST',
    headers: { 'X-RINX-STAFF-KEY': KEY },
  });
  const body = await res.json();
  console.log(JSON.stringify(body, null, 2));
  process.exit(res.ok ? 0 : 1);
}

main();