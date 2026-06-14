/**
 * RINX local preview + lightweight API for PVI overrides and district targeting.
 * Production: deploy behind Node/host that serves static files + these /api routes.
 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3001;
const API_KEY = process.env.RINX_API_KEY || 'rinx-dev-key';

const PVI_OVERRIDES = path.join(__dirname, 'data', 'pvi-overrides.json');
const TARGETING = path.join(__dirname, 'data', 'district-targeting.json');
const BASE_PVI = path.join(__dirname, 'data', 'cd-pvi.json');
const DISTRICT_META = path.join(__dirname, 'data', 'district-meta.json');
const ENDORSEMENTS = path.join(__dirname, 'endorsements.json');
const VOTER_FEATURES = path.join(__dirname, 'data', 'voter-features-demo.json');
const CLUSTER_OVERLAY = path.join(__dirname, 'data', 'cluster-overlay.json');
const TARGETING_JOBS_DIR = path.join(__dirname, 'data', 'targeting-jobs');
const TARGETING_API_URL = process.env.TARGETING_API_URL || 'http://127.0.0.1:8000';
const STAFF_API_KEY = process.env.RINX_STAFF_API_KEY || '';

const runRateLimit = new Map();
const RUN_RATE_MAX = 5;
const RUN_RATE_WINDOW_MS = 60_000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function send(res, status, body, type = 'application/json') {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, PATCH, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-RINX-API-Key'
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve(null);
      try { resolve(JSON.parse(raw)); }
      catch (e) { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function auth(req) {
  const key = req.headers['x-rinx-api-key'] || req.headers['x-api-key'];
  return key === API_KEY;
}

function mergePvi() {
  const base = readJson(BASE_PVI, { districts: {} });
  const overrides = readJson(PVI_OVERRIDES, { overrides: {} });
  const merged = { meta: { ...base.meta, overridesUpdated: overrides.meta?.updated || null }, districts: { ...base.districts } };
  for (const [cdId, o] of Object.entries(overrides.overrides || {})) {
    const prev = merged.districts[cdId] || {};
    const pvi = typeof o.pvi === 'number' ? o.pvi : prev.pvi;
    merged.districts[cdId] = {
      ...prev,
      pvi,
      label: pvi > 0 ? `R+${pvi}` : pvi < 0 ? `D+${Math.abs(pvi)}` : 'EVEN',
      override: true,
      note: o.note || prev.note
    };
  }
  return merged;
}

function mapStateVersion(parts) {
  return crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 12);
}

function buildMapState() {
  const pvi = mergePvi();
  const targeting = readJson(TARGETING, { byCandidateId: {}, byDistrict: {} });
  const overrides = readJson(PVI_OVERRIDES, { meta: {}, overrides: {} });
  const districtMeta = readJson(DISTRICT_META, { districts: {} });
  const overlayMeta = readJson(CLUSTER_OVERLAY, { activeJobId: null });
  let clusterOverlay = null;
  if (overlayMeta.activeJobId) {
    const job = readJob(overlayMeta.activeJobId);
    if (job?.status === 'complete') {
      clusterOverlay = {
        activeJobId: overlayMeta.activeJobId,
        committedAt: overlayMeta.committedAt,
        strikeList: job.strikeList || overlayMeta.strikeList || [],
        districts: job.districts || [],
        byDistrict: job.byDistrict || {},
        segments: job.segments || []
      };
    }
  }
  const stamps = {
    pvi: pvi.meta?.updated || null,
    overrides: overrides.meta?.updated || null,
    targeting: targeting.meta?.updated || null,
    districtMeta: districtMeta.meta?.updated || null,
    clusterOverlay: overlayMeta.committedAt || null
  };
  const version = mapStateVersion(stamps);
  return {
    version,
    updated: new Date().toISOString(),
    stamps,
    pvi,
    targeting,
    districtMeta,
    clusterOverlay
  };
}

function newJobId() {
  return `clu_${crypto.randomBytes(4).toString('hex')}`;
}

function jobPath(jobId) {
  return path.join(TARGETING_JOBS_DIR, `${jobId}.json`);
}

function readJob(jobId) {
  return readJson(jobPath(jobId), null);
}

function writeJob(jobId, data) {
  fs.mkdirSync(TARGETING_JOBS_DIR, { recursive: true });
  writeJson(jobPath(jobId), data);
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket?.remoteAddress || 'local';
}

function checkRunRateLimit(req) {
  const ip = clientIp(req);
  const now = Date.now();
  const hits = (runRateLimit.get(ip) || []).filter((t) => now - t < RUN_RATE_WINDOW_MS);
  if (hits.length >= RUN_RATE_MAX) return false;
  hits.push(now);
  runRateLimit.set(ip, hits);
  return true;
}

function resolveStrikeDistricts(strikeList) {
  const targeting = readJson(TARGETING, { byCandidateId: {}, byDistrict: {} });
  const districts = new Set();
  const linkedByDistrict = {};

  for (const id of strikeList || []) {
    const t = targeting.byCandidateId?.[String(id)];
    if (!t) continue;
    for (const cdId of t.targetDistricts || []) {
      districts.add(cdId);
      if (!linkedByDistrict[cdId]) linkedByDistrict[cdId] = [];
      linkedByDistrict[cdId].push({
        id: t.id,
        name: t.name,
        upset: t.upset ?? 0.75,
        state: t.state
      });
    }
  }

  return {
    districts: [...districts].sort(),
    linkedByDistrict
  };
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchTargetingJob(jobId) {
  const res = await fetch(`${TARGETING_API_URL}/v1/cluster/run/${jobId}`, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.detail || data.error || res.statusText;
    throw new Error(`Targeting API ${res.status}: ${msg}`);
  }
  return data;
}

async function pollTargetingJob(jobId, { intervalMs = 2000, maxMs = 120000 } = {}) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const job = await fetchTargetingJob(jobId);
    if (job.status === 'failed') {
      throw new Error(job.error || 'ARM run failed');
    }
    if (job.status === 'complete' && job.segments) {
      return job;
    }
    await sleep(intervalMs);
  }
  throw new Error('ARM timed out waiting for targeting API');
}

async function callTargetingApi(payload) {
  const res = await fetch(`${TARGETING_API_URL}/v1/cluster/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.detail || data.error || res.statusText;
    throw new Error(`Targeting API ${res.status}: ${msg}`);
  }
  if (data.status === 'running' && data.jobId) {
    const completed = await pollTargetingJob(data.jobId);
    return { jobId: data.jobId, status: 'complete', result: completed };
  }
  return data;
}

async function syncStaffOps(job, { commitAction = null, actor = 'serve.mjs' } = {}) {
  if (!job?.jobId) return;
  const headers = { 'Content-Type': 'application/json' };
  if (STAFF_API_KEY) headers['X-RINX-STAFF-KEY'] = STAFF_API_KEY;
  try {
    const res = await fetch(`${TARGETING_API_URL}/v1/staff/jobs/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ job, commitAction, actor })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      console.warn('[RINX] staff sync failed:', data.detail || res.statusText);
    }
  } catch (err) {
    console.warn('[RINX] staff sync error:', err.message);
  }
}

function listCompletedJobs(limit = 25) {
  if (!fs.existsSync(TARGETING_JOBS_DIR)) return [];
  return fs.readdirSync(TARGETING_JOBS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(path.join(TARGETING_JOBS_DIR, f), null))
    .filter((job) => job?.status === 'complete')
    .sort((a, b) => new Date(b.completedAt || 0) - new Date(a.completedAt || 0))
    .slice(0, limit)
    .map((job) => ({
      jobId: job.jobId,
      status: job.status,
      strikeList: job.strikeList || [],
      preset: job.preset || 'balanced',
      districts: job.districts || [],
      completedAt: job.completedAt,
      summary: job.summary || {}
    }));
}

function latestCompletedJob() {
  return listCompletedJobs(1)[0] || null;
}

function readOverlayMeta() {
  return readJson(CLUSTER_OVERLAY, { activeJobId: null, committedAt: null, strikeList: [], districts: [] });
}

async function handleTargetingRunApi(req, res, urlPath) {
  const runMatch = urlPath.match(/^\/api\/targeting\/run\/([^/]+)$/);
  const commitMatch = urlPath.match(/^\/api\/targeting\/runs\/([^/]+)\/commit$/);

  if (urlPath === '/api/targeting/runs/latest' && req.method === 'GET') {
    const job = latestCompletedJob();
    send(res, 200, job || { status: 'none' });
    return true;
  }

  if (urlPath === '/api/targeting/runs' && req.method === 'GET') {
    if (!auth(req)) { send(res, 401, { error: 'Unauthorized' }); return true; }
    send(res, 200, { runs: listCompletedJobs(25) });
    return true;
  }

  if (urlPath === '/api/targeting/overlay' && req.method === 'GET') {
    if (!auth(req)) { send(res, 401, { error: 'Unauthorized' }); return true; }
    const overlayMeta = readOverlayMeta();
    let activeJob = null;
    if (overlayMeta.activeJobId) {
      const job = readJob(overlayMeta.activeJobId);
      if (job?.status === 'complete') {
        activeJob = {
          jobId: job.jobId,
          strikeList: job.strikeList || [],
          preset: job.preset,
          districts: job.districts || [],
          completedAt: job.completedAt,
          summary: job.summary || {}
        };
      }
    }
    send(res, 200, { ...overlayMeta, activeJob });
    return true;
  }

  if (urlPath === '/api/targeting/overlay' && req.method === 'DELETE') {
    if (!auth(req)) { send(res, 401, { error: 'Unauthorized' }); return true; }
    const prev = readOverlayMeta();
    writeJson(CLUSTER_OVERLAY, { activeJobId: null, committedAt: null, strikeList: [], districts: [] });
    if (prev.activeJobId) {
      const job = readJob(prev.activeJobId);
      if (job) syncStaffOps(job, { commitAction: 'clear', actor: 'admin' });
    }
    send(res, 200, { ok: true, cleared: true });
    return true;
  }

  if (commitMatch && req.method === 'PUT') {
    if (!auth(req)) { send(res, 401, { error: 'Unauthorized' }); return true; }
    const jobId = commitMatch[1];
    const job = readJob(jobId);
    if (!job || job.status !== 'complete') {
      send(res, 404, { error: 'Complete job not found' });
      return true;
    }
    writeJson(CLUSTER_OVERLAY, {
      activeJobId: jobId,
      committedAt: new Date().toISOString(),
      strikeList: job.strikeList || [],
      districts: job.districts || []
    });
    syncStaffOps(job, { commitAction: 'commit', actor: 'admin' });
    send(res, 200, { ok: true, activeJobId: jobId, committedAt: new Date().toISOString() });
    return true;
  }

  if (runMatch && req.method === 'GET') {
    const job = readJob(runMatch[1]);
    if (!job) { send(res, 404, { error: 'Job not found' }); return true; }
    send(res, 200, job);
    return true;
  }

  if (urlPath === '/api/targeting/run' && req.method === 'POST') {
    if (!checkRunRateLimit(req)) {
      send(res, 429, { error: 'Rate limit exceeded (5 runs/min)' });
      return true;
    }
    try {
      const body = await readBody(req);
      const strikeList = Array.isArray(body.strikeList) ? body.strikeList.map(Number).filter(Boolean) : [];
      const preset = ['balanced', 'hardline', 'turnout'].includes(body.preset) ? body.preset : 'balanced';
      const { districts, linkedByDistrict } = resolveStrikeDistricts(strikeList);

      if (!districts.length) {
        send(res, 400, { error: 'No districts resolved — add valid strike list targets first' });
        return true;
      }

      const jobId = newJobId();
      writeJob(jobId, {
        jobId,
        status: 'running',
        strikeList,
        preset,
        districts,
        createdAt: new Date().toISOString()
      });

      const apiPayload = {
        strikeList,
        preset,
        districts,
        linkedByDistrict,
        options: {
          kPerDistrict: body.options?.kPerDistrict ?? 4,
          minPrimaryPropensity: body.options?.minPrimaryPropensity ?? 0.35,
          featureSource: process.env.RINX_FEATURE_SOURCE || 'demo'
        }
      };

      const apiRes = await callTargetingApi(apiPayload);
      const result = apiRes.result || apiRes;
      const job = {
        jobId,
        status: 'complete',
        strikeList,
        preset,
        districts,
        createdAt: readJob(jobId)?.createdAt || new Date().toISOString(),
        completedAt: new Date().toISOString(),
        summary: result.summary,
        segments: result.segments,
        byDistrict: result.byDistrict
      };
      writeJob(jobId, job);
      syncStaffOps(job);
      send(res, 202, { jobId, status: 'complete', districts, estimatedMs: 1200, summary: job.summary });
      return true;
    } catch (e) {
      send(res, 503, { error: e.message, hint: 'Start targeting-api on port 8000' });
      return true;
    }
  }

  if (urlPath === '/api/targeting/features' && req.method === 'GET') {
    send(res, 200, readJson(VOTER_FEATURES, { segments: [] }));
    return true;
  }

  return false;
}

async function handleApi(req, res, urlPath) {
  if (req.method === 'OPTIONS') {
    send(res, 204, '');
    return true;
  }

  if (urlPath === '/api/health') {
    let targetingApi = false;
    try {
      const h = await fetch(`${TARGETING_API_URL}/v1/health`, { signal: AbortSignal.timeout(1500) });
      targetingApi = h.ok;
    } catch { /* offline */ }
    send(res, 200, {
      ok: true,
      service: 'rinx-api',
      port: PORT,
      targetingApi,
      targetingApiUrl: TARGETING_API_URL
    });
    return true;
  }

  if (urlPath === '/api/pvi' && req.method === 'GET') {
    send(res, 200, mergePvi());
    return true;
  }

  if (urlPath === '/api/map-state' && req.method === 'GET') {
    send(res, 200, buildMapState());
    return true;
  }

  if (urlPath === '/api/district-meta' && req.method === 'GET') {
    send(res, 200, readJson(DISTRICT_META, { districts: {} }));
    return true;
  }

  if (urlPath === '/api/pvi/overrides') {
    if (req.method === 'GET') {
      send(res, 200, readJson(PVI_OVERRIDES, { overrides: {} }));
      return true;
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      if (!auth(req)) { send(res, 401, { error: 'Unauthorized' }); return true; }
      try {
        const body = await readBody(req);
        const next = {
          meta: {
            ...(body.meta || {}),
            updated: new Date().toISOString()
          },
          overrides: body.overrides || body
        };
        if (!next.overrides || typeof next.overrides !== 'object' || Array.isArray(next.overrides)) {
          send(res, 400, { error: 'Body must include overrides object' });
          return true;
        }
        writeJson(PVI_OVERRIDES, next);
        send(res, 200, { ok: true, count: Object.keys(next.overrides).length, updated: next.meta.updated });
        return true;
      } catch (e) {
        send(res, 400, { error: e.message });
        return true;
      }
    }
  }

  const patchMatch = urlPath.match(/^\/api\/pvi\/overrides\/([A-Z]{2}-\d{2})$/);
  if (patchMatch && (req.method === 'PATCH' || req.method === 'PUT')) {
    if (!auth(req)) { send(res, 401, { error: 'Unauthorized' }); return true; }
    const cdId = patchMatch[1];
    try {
      const body = await readBody(req);
      const file = readJson(PVI_OVERRIDES, { meta: {}, overrides: {} });
      if (body.pvi === null || body.remove) {
        delete file.overrides[cdId];
      } else if (typeof body.pvi === 'number') {
        file.overrides[cdId] = { pvi: body.pvi, note: body.note || '' };
      } else {
        send(res, 400, { error: 'Provide pvi number or remove: true' });
        return true;
      }
      file.meta.updated = new Date().toISOString();
      writeJson(PVI_OVERRIDES, file);
      send(res, 200, { ok: true, cdId, override: file.overrides[cdId] || null });
      return true;
    } catch (e) {
      send(res, 400, { error: e.message });
      return true;
    }
  }

  if (urlPath === '/api/endorsements') {
    if (req.method === 'GET') {
      const data = readJson(ENDORSEMENTS, []);
      const body = Array.isArray(data) ? { endorsements: data } : data;
      send(res, 200, body);
      return true;
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      if (!auth(req)) { send(res, 401, { error: 'Unauthorized' }); return true; }
      try {
        const body = await readBody(req);
        const list = Array.isArray(body) ? body : (body.endorsements || body);
        if (!Array.isArray(list)) {
          send(res, 400, { error: 'Body must be an array or { endorsements: [] }' });
          return true;
        }
        writeJson(ENDORSEMENTS, list);
        send(res, 200, { ok: true, count: list.length, updated: new Date().toISOString() });
        return true;
      } catch (e) {
        send(res, 400, { error: e.message });
        return true;
      }
    }
  }

  if (await handleTargetingRunApi(req, res, urlPath)) return true;

  if (urlPath === '/api/targeting') {
    if (req.method === 'GET') {
      send(res, 200, readJson(TARGETING, { byCandidateId: {}, byDistrict: {} }));
      return true;
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      if (!auth(req)) { send(res, 401, { error: 'Unauthorized' }); return true; }
      try {
        const body = await readBody(req);
        body.meta = { ...(body.meta || {}), updated: new Date().toISOString() };
        writeJson(TARGETING, body);
        send(res, 200, { ok: true, updated: body.meta.updated });
        return true;
      } catch (e) {
        send(res, 400, { error: e.message });
        return true;
      }
    }
  }

  return false;
}

const PREVIEW_BUILD = process.env.RINX_PREVIEW_BUILD || '2026-06-10-strike-segments';
const CANONICAL_HOST = (process.env.RINX_CANONICAL_HOST || 'www.rinx.win').toLowerCase();
const ENFORCE_CANONICAL_HOST = process.env.RINX_ENFORCE_CANONICAL_HOST !== '0';

function redirect(res, status, location) {
  res.writeHead(status, { Location: location });
  res.end();
}

function requestHost(req) {
  const raw = req.headers['x-forwarded-host'] || req.headers.host || '';
  return raw.split(',')[0].trim().split(':')[0].toLowerCase();
}

function maybeCanonicalHostRedirect(req, res, urlPath) {
  if (!ENFORCE_CANONICAL_HOST) return false;
  const host = requestHost(req);
  if (!host || host === CANONICAL_HOST) return false;
  if (!host.endsWith('rinx.win')) return false;
  const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  redirect(res, 301, `https://${CANONICAL_HOST}${urlPath}${qs}`);
  return true;
}

function maybeWellKnownRedirect(res, urlPath) {
  if (urlPath === '/.well-known/llms.txt') {
    redirect(res, 301, '/llms.txt');
    return true;
  }
  return false;
}

function resolveStaticFile(urlPath) {
  if (urlPath.toLowerCase() === '/llms.txt') {
    return path.join(__dirname, 'llms.txt');
  }
  return path.join(__dirname, urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, ''));
}

function serveStatic(req, res, urlPath) {
  let filePath = resolveStaticFile(urlPath);
  if (!filePath.startsWith(__dirname)) {
    send(res, 403, { error: 'Forbidden' });
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { send(res, 404, 'Not found', 'text/plain'); return; }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Pragma': 'no-cache',
      'X-RINX-Preview-Build': PREVIEW_BUILD
    };
    res.writeHead(200, headers);
    res.end(data);
  });
}

http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (maybeCanonicalHostRedirect(req, res, urlPath)) return;
  if (maybeWellKnownRedirect(res, urlPath)) return;
  if (urlPath.startsWith('/api/')) {
    const handled = await handleApi(req, res, urlPath);
    if (handled) return;
    send(res, 404, { error: 'API route not found' });
    return;
  }
  serveStatic(req, res, urlPath);
}).listen(PORT, () => {
  console.log(`RINX preview + API: http://localhost:${PORT}  (build: ${PREVIEW_BUILD})`);
  console.log(`  GET  /api/pvi`);
  console.log(`  GET  /api/pvi/overrides`);
  console.log(`  PUT  /api/pvi/overrides  (header X-RINX-API-Key)`);
  console.log(`  GET  /api/targeting`);
  console.log(`  POST /api/targeting/run`);
  console.log(`  GET  /api/targeting/run/:jobId`);
  console.log(`  GET  /api/targeting/runs/latest`);
  console.log(`  GET  /api/targeting/runs  (header X-RINX-API-Key)`);
  console.log(`  GET  /api/targeting/overlay  (header X-RINX-API-Key)`);
  console.log(`  DELETE /api/targeting/overlay  (header X-RINX-API-Key)`);
  console.log(`  PUT  /api/targeting/runs/:jobId/commit  (header X-RINX-API-Key)`);
  console.log(`  GET  /api/map-state  (live bundle for battle map polling)`);
  console.log(`  Targeting worker: ${TARGETING_API_URL}`);
  console.log(`  GET  /api/endorsements`);
  console.log(`  PUT  /api/endorsements  (header X-RINX-API-Key)`);
});