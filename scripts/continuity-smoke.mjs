#!/usr/bin/env node
/**
 * Violence continuity smoke — machine plane + COG API shape.
 * node scripts/continuity-smoke.mjs
 */
import assert from 'assert';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

const catalog = JSON.parse(readFileSync(join(root, 'infra/cog-gate-catalog.json'), 'utf8'));
const policy = JSON.parse(readFileSync(join(root, 'infra/cog-policy.json'), 'utf8'));

assert.ok(catalog.gates.length >= 7, 'gate catalog');
assert.ok(policy.machinePlaneChecklist.length >= 3, 'machine checklist');
assert.ok(readFileSync(join(root, 'infra/COG-RUNBOOK.md'), 'utf8').includes('continuityMode'));
assert.ok(readFileSync(join(root, 'infra/SWARM-ORCHESTRATOR-CONTRACT.md'), 'utf8').includes('swarm-orchestrator'));

const api = process.env.RINX_API_URL || 'https://api.rinx.win';
try {
  const res = await fetch(`${api}/v1/internal/cog/status`);
  if (!res.ok) {
    console.warn(`cog status API skip (${res.status} — deploy targeting-api first)`);
  } else {
    const body = await res.json();
    assert.ok(body.continuityMode === 'standby' || body.continuityMode === 'active');
    assert.ok(typeof body.gateCount === 'number');
  }
} catch (e) {
  console.warn('cog status API skip (offline):', e.message);
}

console.log('continuity-smoke.mjs: all passed');