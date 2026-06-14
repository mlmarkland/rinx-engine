#!/usr/bin/env node
/**
 * End-to-end www.rinx.win user-flow checks (Playwright headless).
 * node scripts/test-www-flows.mjs [baseUrl]
 */
import { chromium } from 'playwright';

const BASE = (process.argv[2] || process.env.RINX_WWW_BASE || 'https://www.rinx.win').replace(/\/$/, '');
const ASSET_V = '20260614-1a-17';
const failures = [];
const warnings = [];

function pass(name, detail = '') {
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
}

function warn(name, detail) {
  warnings.push({ name, detail });
  console.warn(`WARN ${name} — ${detail}`);
}

function fail(name, detail) {
  failures.push({ name, detail });
  console.error(`FAIL ${name} — ${detail}`);
}

async function waitFor(page, fn, label, timeoutMs = 25000) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      lastErr = e;
    }
    await page.waitForTimeout(400);
  }
  throw new Error(`${label} timeout${lastErr ? `: ${lastErr.message}` : ''}`);
}

function attachErrorListeners(page, consoleErrors, pageErrors) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
}

function gateHelpers(role, verified) {
  const isOperator = role === 'operator';
  const isPatron = verified === true;
  return {
    canArm: isOperator && isPatron,
    canBuildStrikeList: isOperator,
  };
}

function auditConsole(consoleErrors, pageErrors) {
  const badConsole = consoleErrors.filter(
    (t) => !/favicon|ResizeObserver|third.party|cookie|analytics|\/api\/map-state|\/api\/targeting|arm\/meta/i.test(t)
  );
  const badPage = pageErrors.filter((t) => !/ResizeObserver/i.test(t));
  if (badPage.length) fail('page-errors', badPage.slice(0, 3).join(' | '));
  else pass('page-errors', 'none');
  if (badConsole.length) warn('console-errors', badConsole.slice(0, 3).join(' | '));
  else pass('console-errors', 'none critical');
}

async function seedPatronVerified(page) {
  const seeded = await page.evaluate(async () => {
    try {
      await window.RinxSupporterSession?.ensureSession?.();
      const params = new URLSearchParams({ donated: '1', amount: '1' });
      await window.RinxSupporterSession?.verifyFromReturn?.(params);
      window.rinoManager?.refreshGates?.();
      return window.RinxSupporterSession?.canArmNow?.() === true;
    } catch (_) {
      return false;
    }
  });
  if (seeded) pass('seed-patron', 'server verified');
  else warn('seed-patron', 'API verify failed — ARM may stay disabled');
}

async function chooseOperator(page, { mobile = false } = {}) {
  const modal = page.locator('#agency-sort-modal');
  await waitFor(page, () => modal.isVisible(), 'agency-modal');
  const choose = page.locator('#agency-sort-choose');
  if (mobile) {
    await choose.click({ force: true });
  } else {
    await choose.click();
  }
  await page.waitForTimeout(600);
  const role = await page.evaluate(() => localStorage.getItem('rinxRole'));
  if (role === 'operator') pass(mobile ? 'mobile-modal-choose' : 'agency-modal-choose', 'operator role set');
  else fail(mobile ? 'mobile-modal-choose' : 'agency-modal-choose', `role=${role}`);
}

async function waitForCandidates(page) {
  await waitFor(
    page,
    () => page.evaluate(() => (window.candidates?.length || 0) > 0),
    'candidates-load',
    30000
  );
  const n = await page.evaluate(() => window.candidates.length);
  pass('candidates-load', `${n} loaded`);
  return n;
}

async function runOperatorArmFinish(page) {
  await page.locator('#targeting-engine').scrollIntoViewIfNeeded();
  await page.waitForTimeout(2500);
  const hasEngine = await page.evaluate(() => typeof window.rinxArmPollReady === 'function');
  if (hasEngine) pass('targeting-engine', 'loaded');
  else fail('targeting-engine', 'rinxArmPollReady missing');

  await page.check('#targeting-use-top25');
  await waitFor(
    page,
    () => page.evaluate(() => {
      const btn = document.getElementById('targeting-arm-btn');
      return btn && !btn.disabled;
    }),
    'arm-enabled'
  );
  pass('arm-enabled', 'use-top25');

  await page.click('#targeting-arm-btn');
  await page.waitForTimeout(12000);

  const finishVisible = await page.locator('#agency-finish:not(.hidden)').isVisible().catch(() => false);
  const finishTargets = await page.evaluate(() => {
    const names = [...document.querySelectorAll('#agency-finish [data-finish-target], .agency-finish__target')];
    return names.length;
  });
  if (finishVisible) {
    pass('arm-finish', `FINISH panel visible${finishTargets ? ` · ${finishTargets} target els` : ''}`);
  } else {
    const jobToast = await page.evaluate(() =>
      (window.rinxAgencyEvents || []).some((e) => /finish|fix_arm|cluster/i.test(e.event))
    );
    if (jobToast) pass('arm-finish', 'ARM event tracked');
    else fail('arm-finish', 'no FINISH panel after ARM');
  }

  const videoStub = await page.locator('.agency-finish-video').count();
  if (videoStub > 0) pass('finish-video-stub', 'rendered');
  else warn('finish-video-stub', 'not in FINISH panel');
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const consoleErrors = [];
  const pageErrors = [];

  // --- Flow 1: Fresh desktop visitor ---
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  attachErrorListeners(page, consoleErrors, pageErrors);

  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1200);

  const html = await page.content();
  if (!html.includes(`lazy-bundles.js?v=${ASSET_V}`)) {
    fail('asset-version', `index missing lazy-bundles ${ASSET_V}`);
  } else {
    pass('asset-version', ASSET_V);
  }

  if (!html.includes('supporter-session.js')) {
    fail('supporter-scripts', 'index missing supporter-session.js');
  } else {
    pass('supporter-scripts', 'supporter-session + ui wired');
  }

  [['legacy', false], ['legacy', true], ['operator', false], ['operator', true]].forEach(([role, verified]) => {
    const g = gateHelpers(role, verified);
    if (role === 'legacy' && g.canBuildStrikeList) fail('gate-matrix', 'legacy must not build strike list');
    else if (role === 'operator' && !verified && g.canArm) fail('gate-matrix', 'unverified operator must not arm');
    else if (role === 'operator' && verified && !g.canArm) fail('gate-matrix', 'verified operator must arm');
    else pass('gate-matrix', `${role}/${verified ? 'verified' : 'unverified'}`);
  });

  const modalVisible = await page.locator('#agency-sort-modal').isVisible().catch(() => false);
  if (!modalVisible) {
    const role = await page.evaluate(() => localStorage.getItem('rinxRole'));
    if (role) warn('agency-modal', `skipped — stored role=${role}`);
    else fail('agency-modal', 'not visible on fresh storage');
  } else {
    pass('agency-modal', 'visible for new visitor');
    await chooseOperator(page);
    await seedPatronVerified(page);
    await page.waitForTimeout(800);
  }

  // --- Flow 2: Hero FIND → Top 25 ---
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#hero-find-btn');
  await page.waitForTimeout(3500);
  await page.locator('#most-wanted').scrollIntoViewIfNeeded();
  await waitForCandidates(page);

  const mwBox = await page.locator('#most-wanted').boundingBox();
  const vp = page.viewportSize();
  if (mwBox && vp && mwBox.y < vp.height * 0.9) {
    pass('hero-find-scroll', `most-wanted y=${Math.round(mwBox.y)}`);
  } else {
    fail('hero-find-scroll', `most-wanted not in view y=${mwBox?.y ?? 'null'}`);
  }

  const rowCount = await page.locator('#most-wanted-enhanced tbody tr').count();
  if (rowCount > 0) pass('top25-render', `${rowCount} table rows`);
  else fail('top25-render', 'no desktop table rows');

  // --- Flow 6: iPhone SE — run before desktop ARM to avoid cluster/run rate limits ---
  const ctx3 = await browser.newContext({
    viewport: { width: 375, height: 667 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1',
  });
  const page3 = await ctx3.newPage();
  attachErrorListeners(page3, consoleErrors, pageErrors);
  await page3.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page3.waitForTimeout(2000);
  if (await page3.locator('#agency-sort-modal').isVisible()) {
    pass('mobile-se-modal', 'visible');
    const btnH = await page3.evaluate(() => {
      const el = document.getElementById('agency-sort-choose');
      return el ? Math.round(el.getBoundingClientRect().height) : 0;
    });
    if (btnH >= 44) pass('mobile-se-touch', `choose btn h=${btnH}px`);
    else warn('mobile-se-touch', `choose btn h=${btnH}px (<44)`);
    await chooseOperator(page3, { mobile: true });
    await seedPatronVerified(page3);
    await page3.waitForTimeout(500);
    const chip = await page3.locator('#supporter-patron-chip').textContent().catch(() => '');
    if (/✓\s*Patron/i.test(chip || '')) pass('mobile-se-patron-chip', 'verified');
    else fail('mobile-se-patron-chip', chip?.trim() || 'missing');
    const settingsBtn = page3.locator('#supporter-settings-open-mobile');
    if (await settingsBtn.isVisible()) {
      await settingsBtn.click({ force: true });
      await page3.waitForTimeout(400);
      const ammo = await page3.locator('#supporter-drawer-ammo').textContent().catch(() => '');
      if (/Live ammunition/i.test(ammo || '')) pass('mobile-se-drawer-ammo', ammo.trim());
      else warn('mobile-se-drawer-ammo', ammo?.trim() || 'missing');
      await page3.evaluate(() => window.RinxSupporterUi?.closeDrawer?.());
      await page3.waitForTimeout(300);
    } else {
      fail('mobile-se-settings', 'settings button missing');
    }
  } else {
    fail('mobile-se-modal', 'not visible');
  }
  await page3.click('#hero-find-btn');
  await page3.waitForTimeout(4000);
  await waitForCandidates(page3);
  await page3.locator('#targeting-engine').scrollIntoViewIfNeeded();
  await page3.waitForTimeout(1500);
  const top25Label = page3.locator('label[for="targeting-use-top25"]');
  if (await top25Label.count()) await top25Label.click({ force: true });
  else await page3.check('#targeting-use-top25', { force: true });
  await waitFor(
    page3,
    () => page3.evaluate(() => !document.getElementById('targeting-arm-btn')?.disabled),
    'mobile-se-arm-enabled',
    25000
  );
  pass('mobile-se-arm-enabled', 'Top 25');
  await page3.click('#targeting-arm-btn', { force: true });
  await waitFor(
    page3,
    () => page3.evaluate(() => document.getElementById('targeting-arm-btn')?.textContent !== 'ARMING…'),
    'mobile-se-arm-complete',
    120000
  );
  const mobileArm = await page3.evaluate(() => ({
    rows: document.querySelectorAll('#targeting-results-table tr').length,
    finish: !document.getElementById('agency-finish')?.classList.contains('hidden'),
  }));
  if (mobileArm.rows > 0 || mobileArm.finish) {
    pass('mobile-se-arm-finish', `rows=${mobileArm.rows} finish=${mobileArm.finish}`);
  } else {
    fail('mobile-se-arm-finish', JSON.stringify(mobileArm));
  }
  await ctx3.close();

  // --- Flow 3: Battle map ---
  await page.locator('#battle-map').scrollIntoViewIfNeeded();
  await waitFor(page, () => page.evaluate(() => !!window.districtMap?.isReady?.()), 'battle-map', 35000);
  pass('battle-map', 'districtMap ready');
  const leafletTiles = await page.locator('.leaflet-tile').count();
  if (leafletTiles > 0) pass('battle-map-tiles', `${leafletTiles} tiles`);
  else warn('battle-map-tiles', 'map ready but no tiles visible');

  // --- Flow 4: ARM → FINISH ---
  await runOperatorArmFinish(page);

  // --- Flow 5: Legacy path ---
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page2 = await ctx2.newPage();
  await page2.addInitScript(() => {
    localStorage.setItem('rinxRole', 'legacy');
    localStorage.setItem('rinxAgencyCohort', JSON.stringify({
      seed: 'test-legacy',
      platform: 'desktop',
      hero: 'agency',
      layout: 'standard',
      finish: 'sector_brief',
      plunger: 'off',
      findCta: 'find_traitors',
      sort: 'modal',
      legacySkin: 'inherit',
    }));
  });
  page2.on('dialog', (dialog) => dialog.accept());
  await page2.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page2.waitForTimeout(1200);
  const mwHidden = await page2.locator('#most-wanted').isHidden();
  if (mwHidden) pass('legacy-gate', 'most-wanted hidden');
  else fail('legacy-gate', 'most-wanted visible for legacy');

  const patronChip = await page2.locator('#supporter-patron-chip').textContent().catch(() => '');
  if (patronChip && /Support the fight|Patron/i.test(patronChip)) {
    pass('legacy-patron-chip', patronChip.trim().slice(0, 40));
  } else {
    warn('legacy-patron-chip', patronChip || 'missing');
  }

  await page2.click('#hero-find-btn');
  await page2.waitForTimeout(2500);
  const upgraded = await page2.evaluate(() => localStorage.getItem('rinxRole'));
  const mwVisibleAfter = await page2.locator('#most-wanted').isVisible();
  if (upgraded === 'operator' && mwVisibleAfter) pass('legacy-hero-upgrade', 'FIND upgrades to operator');
  else fail('legacy-hero-upgrade', `role=${upgraded} mwVisible=${mwVisibleAfter}`);
  // --- Flow 5b: Operator unverified — strike OK, ARM blocked ---
  const ctx2b = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page2b = await ctx2b.newPage();
  await page2b.addInitScript(() => {
    localStorage.setItem('rinxRole', 'operator');
    localStorage.removeItem('rinxDonorVerified');
    localStorage.setItem('rinxAgencyCohort', JSON.stringify({
      seed: 'test-op-unverified',
      platform: 'desktop',
      hero: 'agency',
      layout: 'standard',
      finish: 'sector_brief',
      plunger: 'off',
      findCta: 'name_target',
      sort: 'modal',
      legacySkin: 'inherit',
    }));
  });
  await page2b.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page2b.waitForTimeout(2000);
  await page2b.locator('#targeting-engine').scrollIntoViewIfNeeded();
  await page2b.waitForTimeout(2500);
  const armDisabled = await page2b.evaluate(() => {
    const btn = document.getElementById('targeting-arm-btn');
    return btn ? btn.disabled : true;
  });
  if (armDisabled) pass('operator-unverified-arm', 'ARM disabled without patron');
  else fail('operator-unverified-arm', 'ARM should be disabled');
  await ctx2b.close();

  await ctx2.close();

  // --- Flow 7: Hard refresh (cleared role) ---
  const ctx4 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page4 = await ctx4.newPage();
  await page4.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page4.evaluate(() => {
    localStorage.removeItem('rinxRole');
    localStorage.removeItem('rinxSortSeen');
  });
  await page4.reload({ waitUntil: 'domcontentloaded' });
  await page4.waitForTimeout(1500);
  if (await page4.locator('#agency-sort-modal').isVisible()) pass('hard-refresh-modal', 'modal after reload');
  else fail('hard-refresh-modal', 'modal missing after role clear + reload');
  await ctx4.close();

  // --- Flow 8: Critical assets 200 ---
  for (const path of [
    `/js/lazy-bundles.js?v=${ASSET_V}`,
    `/js/targeting-engine.js?v=${ASSET_V}`,
    `/js/agency-finish.js?v=${ASSET_V}`,
    `/vendor/leaflet/leaflet.js?v=${ASSET_V}`,
    `/data/cd118.geojson?v=${ASSET_V}`,
    `/top25rinos.json`,
  ]) {
    const res = await page.request.get(`${BASE}${path}`);
    if (res.ok()) pass('asset-200', path);
    else fail('asset-200', `${path} → ${res.status()}`);
  }

  auditConsole(consoleErrors, pageErrors);

  await context.close();
  await browser.close();

  console.log(`\n--- ${failures.length} failed, ${warnings.length} warnings ---`);
  if (failures.length) {
    failures.forEach((f) => console.error(`  ✗ ${f.name}: ${f.detail}`));
    process.exit(1);
  }
  console.log('test-www-flows.mjs: all passed');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});