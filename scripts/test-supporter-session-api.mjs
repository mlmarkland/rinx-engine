#!/usr/bin/env node
/**
 * Supporter session API smoke — session mint, PATCH role, verify $1, reject $0.50.
 * node scripts/test-supporter-session-api.mjs [baseUrl]
 */
const BASE = (process.env.RINX_API_BASE || process.argv[2] || 'https://api.rinx.win').replace(/\/$/, '');
const failures = [];

function fail(name, detail) {
  failures.push({ name, detail });
  console.error(`FAIL ${name} — ${detail}`);
}

function pass(name, detail = '') {
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
}

function parseCookies(setCookieHeader) {
  if (!setCookieHeader) return '';
  const parts = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  return parts.map((c) => c.split(';')[0]).join('; ');
}

async function api(path, { method = 'GET', body, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const raw = await res.text();
  let json = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    json = raw;
  }
  const setCookie = res.headers.getSetCookie?.() || res.headers.get('set-cookie');
  return { status: res.status, json, setCookie: parseCookies(setCookie) };
}

async function main() {
  const health = await api('/v1/health');
  if (health.status !== 200) {
    fail('health', `status=${health.status}`);
    process.exit(1);
  }
  pass('health', JSON.stringify(health.json).slice(0, 80));

  const mint = await api('/v1/public/supporter/session', { method: 'POST', body: {} });
  if (mint.status !== 200 || !mint.json?.sessionId) {
    fail('mint-session', `status=${mint.status} body=${JSON.stringify(mint.json)}`);
    process.exit(1);
  }
  const cookie = mint.setCookie || `rinx_sid=${mint.json.sessionId}`;
  pass('mint-session', mint.json.sessionId);

  const me = await api('/v1/public/supporter/me', { cookie });
  if (me.status !== 200 || me.json?.role !== 'unset') {
    fail('get-me', `status=${me.status} role=${me.json?.role}`);
  } else {
    pass('get-me', 'unset');
  }

  const patch = await api('/v1/public/supporter/me', {
    method: 'PATCH',
    cookie,
    body: { role: 'operator', roleSource: 'test_script' },
  });
  if (patch.status !== 200 || patch.json?.role !== 'operator') {
    fail('patch-role', `status=${patch.status} role=${patch.json?.role}`);
  } else {
    pass('patch-role', 'operator');
  }

  const badVerify = await api('/v1/public/supporter/verify', {
    method: 'POST',
    cookie,
    body: { amountUsd: 0.5, source: 'test_script' },
  });
  if (badVerify.status !== 400) {
    fail('verify-reject-050', `expected 400 got ${badVerify.status}`);
  } else {
    pass('verify-reject-050');
  }

  const verify = await api('/v1/public/supporter/verify', {
    method: 'POST',
    cookie,
    body: { amountUsd: 1, recurring: false, source: 'test_script' },
  });
  if (verify.status !== 200 || verify.json?.verified !== true) {
    fail('verify-one-dollar', `status=${verify.status} verified=${verify.json?.verified}`);
  } else {
    pass('verify-one-dollar', 'patron recorded');
  }

  if (verify.json?.role !== 'operator') {
    fail('verify-preserves-role', `role=${verify.json?.role}`);
  } else {
    pass('verify-preserves-role');
  }

  console.log(`\n${failures.length ? 0 : 6}/6 passed`);
  if (failures.length) process.exit(1);
}

main().catch((err) => {
  console.error('test-supporter-session-api failed:', err.message);
  process.exit(1);
});