#!/usr/bin/env node
/**
 * Activate violence continuity mode.
 * node scripts/cog-activate-continuity.mjs --actor swarm --reason principal_unreachable
 */
const API = process.env.RINX_API_URL || 'https://api.rinx.win';
const KEY = process.env.RINX_STAFF_API_KEY || '';

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  if (!KEY) {
    console.error('Set RINX_STAFF_API_KEY');
    process.exit(1);
  }
  const actor = arg('--actor', 'swarm-orchestrator');
  const reason = arg('--reason', 'principal_unreachable');
  const res = await fetch(`${API}/v1/internal/cog/activate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-RINX-STAFF-KEY': KEY,
    },
    body: JSON.stringify({ actor, reason }),
  });
  const body = await res.json();
  console.log(JSON.stringify(body, null, 2));
  process.exit(res.ok ? 0 : 1);
}

main();