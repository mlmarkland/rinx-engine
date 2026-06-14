/**
 * Validate and submit rinx.win sitemap to Google Search Console.
 *
 * Automated submit requires a verified GSC property + service account:
 *   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\path\to\gsc-service-account.json"
 *   node scripts/submit-sitemap.mjs
 *
 * Manual fallback (no credentials): prints direct Search Console links.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITEMAP_LOCAL = path.join(ROOT, 'sitemap.xml');
const SITE_URL = process.env.RINX_SITE_URL || 'https://www.rinx.win/';
const SITEMAP_URL = `${SITE_URL.replace(/\/$/, '')}/sitemap.xml`;
const GSC_PROPERTY = process.env.GSC_PROPERTY || 'sc-domain:rinx.win';

function validateSitemap(xml) {
  const issues = [];
  if (!xml.includes('<urlset')) issues.push('Missing <urlset> root');
  if (xml.includes('https://rinx.win/') && !xml.includes('https://www.rinx.win/')) {
    issues.push('Uses apex rinx.win — canonical should be www.rinx.win');
  }
  if (!xml.includes('/llms.txt')) issues.push('Missing /llms.txt entry');
  return issues;
}

async function fetchSitemap(url) {
  const res = await fetch(url, { redirect: 'follow' });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text, finalUrl: res.url };
}

async function submitViaSearchConsoleApi() {
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!credPath || !fs.existsSync(credPath)) {
    return { submitted: false, reason: 'No GOOGLE_APPLICATION_CREDENTIALS file' };
  }

  let google;
  try {
    ({ google } = await import('googleapis'));
  } catch {
    return {
      submitted: false,
      reason: 'googleapis package not installed (npm install googleapis in dev/rinx if you want API submit)'
    };
  }

  const key = JSON.parse(fs.readFileSync(credPath, 'utf8'));
  const auth = new google.auth.GoogleAuth({
    credentials: key,
    scopes: ['https://www.googleapis.com/auth/webmasters']
  });
  const searchconsole = google.searchconsole({ version: 'v1', auth });
  const encodedSite = encodeURIComponent(GSC_PROPERTY);
  const feedpath = encodeURIComponent('sitemap.xml');

  await searchconsole.sitemaps.submit({
    siteUrl: GSC_PROPERTY,
    feedpath: 'https://www.rinx.win/sitemap.xml'
  });

  return { submitted: true, property: GSC_PROPERTY };
}

function manualInstructions(live) {
  const property = encodeURIComponent(GSC_PROPERTY);
  console.log('\n--- Google Search Console sitemap (Couldn\'t fetch troubleshooting) ---');
  console.log('1. Use ONE property: Domain → rinx.win (DNS TXT verified)');
  console.log('2. Delete duplicate sitemap entries (remove https://rinx.win/sitemap.xml if listed)');
  console.log('3. Submit ONLY: sitemap.xml  (or https://www.rinx.win/sitemap.xml)');
  console.log('4. Cloudflare → Security → Bots: ensure Googlebot is not blocked');
  console.log('   Bot Fight Mode / Super Bot Fight can block GSC fetch — allow Verified Bots');
  console.log('5. Wait 24–48h; GSC retries. Use URL Inspection → Test live URL on /sitemap.xml');
  console.log(`   Sitemaps UI: https://search.google.com/search-console/sitemaps?resource_id=${property}`);
  console.log('\nLive check now:', live?.ok ? 'sitemap reachable' : 'sitemap NOT reachable — fix deploy first');
  console.log('\n--- Bing Webmaster Tools (optional) ---');
  console.log('https://www.bing.com/webmasters → Submit: https://www.rinx.win/sitemap.xml');
}

async function main() {
  const localXml = fs.readFileSync(SITEMAP_LOCAL, 'utf8');
  const localIssues = validateSitemap(localXml);
  console.log('Local sitemap:', SITEMAP_LOCAL);
  if (localIssues.length) {
    console.warn('Local issues:', localIssues.join('; '));
  } else {
    console.log('Local validation: OK');
  }

  let live = null;
  try {
    live = await fetchSitemap(SITEMAP_URL);
    console.log(`Live sitemap: ${live.status} ${live.finalUrl}`);
    const liveIssues = validateSitemap(live.text);
    if (liveIssues.length) console.warn('Live issues:', liveIssues.join('; '));
    else console.log('Live validation: OK');
  } catch (e) {
    console.warn('Could not fetch live sitemap:', e.message);
  }

  try {
    const api = await submitViaSearchConsoleApi();
    if (api.submitted) {
      console.log('\nSubmitted to Google Search Console API:', api.property);
      return;
    }
    console.log('\nAPI submit skipped:', api.reason);
  } catch (e) {
    console.warn('API submit failed:', e.message);
  }

  manualInstructions(live?.ok);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});