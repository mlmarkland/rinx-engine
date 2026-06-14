#!/usr/bin/env node
/**
 * Principal heartbeat — run daily via cron while alive.
 * node scripts/cog-heartbeat.mjs
 */
const API = process.env.RINX_API_URL || 'https://api.rinx.win';
const KEY = process.env.RINX_STAFF_API_KEY || '';

async function main() {
  if (!KEY) {
    console.error('Set RINX_STAFF_API_KEY');
    process.exit(1);
  }
  const res = await fetch(`${API}/v1/internal/cog/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-RINX-STAFF-KEY': KEY,
    },
    body: JSON.stringify({ actor: 'principal' }),
  });
  const body = await res.json();
  if (!res.ok) {
    console.error('heartbeat failed', res.status, body);
    process.exit(1);
  }
  console.log(JSON.stringify(body, null, 2));
}

main();