/**
 * Smoke test: www.rinx.win public surface + same-origin /api proxy after obfuscation.
 * Run: node scripts/smoke-www-proxy.mjs
 */
const WWW = (process.env.RINX_WWW_BASE || 'https://www.rinx.win').replace(/\/$/, '');

async function get(path, { expectJson = true } = {}) {
  const url = `${WWW}${path}`;
  const res = await fetch(url, { cache: 'no-store' });
  const text = await res.text();
  let body = text;
  if (expectJson && text) {
    try {
      body = JSON.parse(text);
    } catch {
      /* html/plain */
    }
  }
  return { url, status: res.status, body, text };
}

async function pollJob(jobId, maxMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const { status, body } = await get(`/api/v1/cluster/run/${jobId}`);
    if (status !== 200) throw new Error(`poll ${jobId}: HTTP ${status}`);
    if (body.status !== 'running') return body;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`timeout polling ${jobId}`);
}

const checks = [];

function ok(name, detail) {
  checks.push({ name, ok: true, detail });
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
}

function fail(name, detail) {
  checks.push({ name, ok: false, detail });
  console.error(`FAIL ${name} — ${detail}`);
}

async function main() {
  const home = await get('/', { expectJson: false });
  if (home.status === 200 && home.text.includes('rinx-targeting-api') && home.text.includes('content="/api"')) {
    ok('homepage', '200 + meta /api');
  } else {
    fail('homepage', `status=${home.status} meta=${home.text.includes('content="/api"')}`);
  }

  const llms = await get('/llms.txt', { expectJson: false });
  if (llms.status === 200 && llms.text.includes('Staff surfaces') && !/ops\.rinx\.win|api\.rinx\.win|staff\.rinx\.win/.test(llms.text)) {
    ok('llms.txt', 'obfuscated staff section');
  } else {
    fail('llms.txt', `status=${llms.status}`);
  }

  const methodology = await get('/methodology.html', { expectJson: false });
  if (methodology.status === 200 && !/ops\.rinx\.win|api\.rinx\.win/.test(methodology.text)) {
    ok('methodology.html', '200 + no staff hostnames');
  } else {
    fail('methodology.html', `status=${methodology.status}`);
  }

  const health = await get('/api/v1/health');
  if (health.status === 200 && health.body?.ok !== false) {
    ok('api proxy health', JSON.stringify(health.body).slice(0, 80));
  } else {
    fail('api proxy health', `status=${health.status} body=${JSON.stringify(health.body)}`);
  }

  const mapState = await get('/api/v1/public/map-state');
  if (mapState.status === 200 && mapState.body && typeof mapState.body === 'object') {
    ok('api proxy map-state', `keys=${Object.keys(mapState.body).slice(0, 5).join(',')}`);
  } else {
    fail('api proxy map-state', `status=${mapState.status}`);
  }

  const armMeta = await get('/api/v1/public/arm/meta');
  if (armMeta.status === 404) {
    ok('arm/meta via proxy', '404 expected (static fallback used)');
  } else if (armMeta.status === 200 && armMeta.body?.countiesByCd) {
    ok('arm/meta via proxy', '200 with countiesByCd');
  } else {
    fail('arm/meta via proxy', `status=${armMeta.status}`);
  }

  const counties = await get('/data/nc-counties-by-cd.json');
  if (counties.status === 200 && counties.body?.countiesByCd) {
    ok('static county fallback', 'nc-counties-by-cd.json');
  } else {
    fail('static county fallback', `status=${counties.status}`);
  }

  const te = await get('/js/targeting-engine.js', { expectJson: false });
  if (te.status === 200 && te.text.includes("return fromMeta || '/api'") && te.text.includes("return '/api'")) {
    ok('targeting-engine.js', 'deployed /api fallback');
  } else {
    fail('targeting-engine.js', 'missing /api fallback in bundle');
  }

  const runRes = await fetch(`${WWW}/api/v1/cluster/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      strikeList: [29],
      preset: 'balanced',
      districts: ['NC-03'],
      linkedByDistrict: { 'NC-03': [{ name: 'Gregory Murphy', upset: 0.72 }] },
      options: { kPerDistrict: 4, minPrimaryPropensity: null, featureSource: 'aurora' },
    }),
    cache: 'no-store',
  });
  const created = await runRes.json();
  if (!runRes.ok) {
    fail('ARM cluster/run POST', `status=${runRes.status} ${JSON.stringify(created).slice(0, 200)}`);
  } else {
    const job = created.status === 'running' && created.jobId
      ? await pollJob(created.jobId)
      : created;
    if (job.status === 'complete' && job.segments?.length > 0) {
      ok('ARM cluster/run', `${job.segments.length} segments · ${job.summary?.totalVoters || 0} voters`);
    } else {
      fail('ARM cluster/run', `status=${job.status} error=${job.error || 'none'}`);
    }
  }

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} passed`);
  if (failed.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('SMOKE FAILED:', err.message);
  process.exit(1);
});