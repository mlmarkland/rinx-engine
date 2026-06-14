/**
 * Build production deploy bundle — always writes TWO identical copies:
 *   1. dev/rinx/deploy/
 *   2. dev/rinx-deploy/   (redundant alias for upload/preview)
 * Run from repo: node scripts/build-deploy.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildTailwind } from './build-tailwind.mjs';
import { buildAppCss } from './build-app-css.mjs';
import { buildWebGeojson } from './simplify-geojson.mjs';
import { encodeHeroVideo } from './encode-hero-video.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST = path.join(ROOT, 'deploy');
const DEST_ALIAS = path.join(ROOT, '..', 'rinx-deploy');

const INCLUDE = [
  'admin.html',
  'endorsements.html',
  'endorsements.json',
  'favicon.ico',
  'index.html',
  'llms.txt',
  'manifest.webmanifest',
  'methodology.html',
  'mobile-msg.html',
  'og-image.jpg',
  'privacy-policy.html',
  'robots.txt',
  '_redirects',
  '_headers',
  'functions',
  'serve.mjs',
  'sitemap.xml',
  'css/app.css',
  'css/agency-loop.css',
  'css/agency-legacy.css',
  'sw.js',
  'top25rinos.json',
  'tos.html',
  'js/district-map.js',
  'js/geo-parse-worker.js',
  'js/agency-find-fx.js',
  'js/agency-ab.js',
  'js/agency-gates.js',
  'js/agency-copy.js',
  'js/agency-sort.js',
  'js/agency-effect-map.js',
  'js/agency-plunger.js',
  'js/agency-loop.js',
  'js/agency-finish-video.js',
  'js/agency-finish.js',
  'js/lazy-bundles.js',
  'js/supporter-session.js',
  'js/supporter-ui.js',
  'js/main.js',
  'js/rinx-features.js',
  'js/targeting-engine.js',
  'images',

  'data/cd-pvi.json',
  'data/cd118.geojson',
  'data/cluster-manifest.schema.json',
  'data/cluster-overlay.json',
  'data/district-meta.json',
  'data/district-targeting.json',
  'data/nc-counties-by-cd.json',
  'data/forecast-ratings.json',
  'data/pvi-overrides.json',
  'data/voter-features-demo.json',
  'data/voter-features.schema.json',
  'services/targeting-api/cluster.py',
  'services/targeting-api/main.py',
  'services/targeting-api/requirements.txt',
  'scripts/smoke-targeting.mjs',
  'docs/ROADMAP-2026-06-11.md'
];

const HERO_VIDEO_FILES = [
  'videos/hero-mobile.mp4',
  'videos/hero-desktop.mp4',
  'videos/hero-poster.webp'
];

const OVERLAY_SEED = {
  activeJobId: null,
  committedAt: null,
  strikeList: [],
  districts: []
};

function rmrf(dir) {
  if (!fs.existsSync(dir)) return;
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      copyRecursive(path.join(src, name), path.join(dst, name));
    }
    return;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function countFiles(dir) {
  let n = 0;
  let bytes = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      const sub = countFiles(p);
      n += sub.n;
      bytes += sub.bytes;
    } else {
      n += 1;
      bytes += fs.statSync(p).size;
    }
  }
  return { n, bytes };
}

function copyLeafletVendor(destRoot) {
  const leafletDist = path.join(ROOT, 'node_modules', 'leaflet', 'dist');
  if (!fs.existsSync(leafletDist)) {
    throw new Error('leaflet not installed — run npm install in dev/rinx');
  }
  const vendorDest = path.join(destRoot, 'vendor', 'leaflet');
  for (const rel of ['leaflet.css', 'leaflet.js']) {
    copyRecursive(path.join(leafletDist, rel), path.join(vendorDest, rel));
  }
  copyRecursive(path.join(leafletDist, 'images'), path.join(vendorDest, 'images'));
  console.log('COPY vendor/leaflet (self-hosted)');
}

buildTailwind();
buildAppCss();
encodeHeroVideo();
const geoStats = buildWebGeojson();
console.log(
  `BUILD cd118-web.geojson: ${geoStats.features} features, ${geoStats.outKb} KB (${geoStats.reductionPct}% smaller than source)`
);
copyLeafletVendor(ROOT);

if (fs.existsSync(DEST)) {
  console.log('Cleaning', DEST);
  rmrf(DEST);
}
fs.mkdirSync(DEST, { recursive: true });

for (const rel of INCLUDE) {
  const src = path.join(ROOT, rel);
  const dst = path.join(DEST, rel);
  if (!fs.existsSync(src)) {
    console.warn('SKIP missing:', rel);
    continue;
  }
  copyRecursive(src, dst);
  console.log('COPY', rel);
}

for (const rel of HERO_VIDEO_FILES) {
  const src = path.join(ROOT, rel);
  const dst = path.join(DEST, rel);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing hero video asset: ${rel} — run encode-hero-video.mjs`);
  }
  copyRecursive(src, dst);
  const kb = Math.round(fs.statSync(dst).size / 1024);
  console.log(`COPY ${rel} (${kb} KB)`);
}

copyLeafletVendor(DEST);

const webGeo = path.join(ROOT, 'data', 'cd118-web.geojson');
if (fs.existsSync(webGeo)) {
  const deployGeo = path.join(DEST, 'data', 'cd118.geojson');
  fs.mkdirSync(path.dirname(deployGeo), { recursive: true });
  fs.copyFileSync(webGeo, deployGeo);
  const kb = Math.round(fs.statSync(deployGeo).size / 1024);
  console.log(`COPY data/cd118-web.geojson → data/cd118.geojson (${kb} KB production map)`);
}

const llmsCanonical = path.join(DEST, 'llms.txt');
if (fs.existsSync(llmsCanonical)) {
  fs.copyFileSync(llmsCanonical, path.join(DEST, 'LLMs.txt'));
  console.log('COPY llms.txt → LLMs.txt (legacy alias)');
}

fs.mkdirSync(path.join(DEST, 'data', 'targeting-jobs'), { recursive: true });
fs.writeFileSync(path.join(DEST, 'data', 'targeting-jobs', '.gitkeep'), '');
fs.writeFileSync(
  path.join(DEST, 'data', 'cluster-overlay.json'),
  JSON.stringify(OVERLAY_SEED, null, 2)
);

const builtAt = new Date().toISOString();
fs.writeFileSync(
  path.join(DEST, 'BUILD.json'),
  JSON.stringify({
    builtAt,
    source: 'dev/rinx',
    script: 'scripts/build-deploy.mjs',
    release: process.env.RINX_RELEASE_TAG || 'rc'
  }, null, 2)
);

const readme = `# RINX production deploy bundle

Generated by \`node scripts/build-deploy.mjs\` from \`dev/rinx\`.
Upload **everything in this folder** to production — never partial file copies.

## Preview locally (deploy folder)

\`\`\`powershell
# Terminal 1 — Python (from this folder)
cd services/targeting-api
python -m venv .venv
.\\.venv\\Scripts\\Activate.ps1
$env:RINX_VOTER_FEATURES = (Resolve-Path "..\\..\\data\\voter-features-demo.json")
uvicorn main:app --host 127.0.0.1 --port 8000

# Terminal 2 — Node preview on port 3002
$env:PORT = "3002"
$env:TARGETING_API_URL = "http://127.0.0.1:8000"
$env:RINX_API_KEY = "your-production-key"
node serve.mjs
\`\`\`

Open http://localhost:3002/

## Production

See docs in source repo: dev/rinx/docs/DEPLOY-rinx.win.md

Built: ${builtAt}
`;

fs.writeFileSync(path.join(DEST, 'README.md'), readme);

const pointer = `FULL DEPLOY BUNDLE — upload every file in this folder to production.

Primary path:  C:\\dev\\rinx\\deploy
Alias copy:    C:\\dev\\rinx-deploy  (same contents)

Includes images/ (RINX logos, candidate photos), videos/, data/ (cd118.geojson ~8MB), services/targeting-api/

If you only see 4 files, you are in the WRONG place or have a stale partial copy.
Rebuild: cd C:\\dev\\rinx && node scripts/build-deploy.mjs

Built: ${builtAt}
Release: ${process.env.RINX_RELEASE_TAG || 'rc'}
`;
fs.writeFileSync(path.join(DEST, 'UPLOAD-THIS-FOLDER.txt'), pointer);

function mirrorToAlias() {
  if (fs.existsSync(DEST_ALIAS)) {
    console.log('Mirroring to', DEST_ALIAS);
    rmrf(DEST_ALIAS);
  }
  copyRecursive(DEST, DEST_ALIAS);
}

function assertMirrorsMatch() {
  const primary = countFiles(DEST);
  const alias = countFiles(DEST_ALIAS);
  if (primary.n !== alias.n || primary.bytes !== alias.bytes) {
    throw new Error(
      `Deploy mirror mismatch: deploy=${primary.n} files (${primary.bytes} B) vs rinx-deploy=${alias.n} files (${alias.bytes} B)`
    );
  }
  const buildPrimary = path.join(DEST, 'BUILD.json');
  const buildAlias = path.join(DEST_ALIAS, 'BUILD.json');
  if (!fs.existsSync(buildAlias)) {
    throw new Error(`Missing BUILD.json in alias copy: ${DEST_ALIAS}`);
  }
  if (fs.readFileSync(buildPrimary).compare(fs.readFileSync(buildAlias)) !== 0) {
    throw new Error('BUILD.json differs between deploy/ and rinx-deploy/');
  }
}

mirrorToAlias();
assertMirrorsMatch();

const stats = countFiles(DEST);
const aliasStats = countFiles(DEST_ALIAS);
console.log(`\nDeploy bundle: ${DEST}`);
console.log(`Alias copy:    ${DEST_ALIAS}`);
console.log(`Files: ${stats.n} · ${(stats.bytes / 1024 / 1024).toFixed(2)} MB (both folders — verified identical)`);
console.log('Preview: PORT=3002 TARGETING_API_URL=http://127.0.0.1:8000 node serve.mjs');