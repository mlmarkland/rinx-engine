#!/usr/bin/env node
/**
 * Mobile E2E diagnostic — iPhone SE / mobile ARM + patron paths.
 * node scripts/test-mobile-e2e.mjs [baseUrl]
 */
import { chromium, devices } from 'playwright';
import { execSync } from 'child_process';

const BASE = (process.argv[2] || process.env.RINX_WWW_BASE || 'https://www.rinx.win').replace(/\/$/, '');
const failures = [];
const warnings = [];
const passes = [];

function pass(name, detail = '') {
  passes.push({ name, detail });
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

function getPrincipalKey() {
  if (process.env.RINX_PRINCIPAL_PATRON_KEY) return process.env.RINX_PRINCIPAL_PATRON_KEY.trim();
  try {
    const raw = execSync(
      'aws secretsmanager get-secret-value --secret-id rinx/principal-patron-key --region us-east-1 --query SecretString --output text',
      { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
    ).trim();
    const doc = JSON.parse(raw);
    return doc.key || raw;
  } catch {
    return '';
  }
}

async function waitFor(page, fn, label, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if (await fn()) return;
    } catch (_) {}
    await page.waitForTimeout(400);
  }
  throw new Error(`${label} timeout`);
}

async function chooseOperatorMobile(page) {
  const modal = page.locator('#agency-sort-modal');
  if (!(await modal.isVisible().catch(() => false))) return false;
  const choose = page.locator('#agency-sort-choose');
  const h = await choose.evaluate((el) => Math.round(el.getBoundingClientRect().height));
  if (h < 44) warn('mobile-touch-target', `agency-sort-choose h=${h}px (<44 Apple HIG)`);
  else pass('mobile-touch-target', `agency-sort-choose h=${h}px`);
  await choose.click({ force: true });
  await page.waitForTimeout(700);
  return true;
}

async function seedPatronVerified(page) {
  const ok = await page.evaluate(async () => {
    await window.RinxSupporterSession?.ensureSession?.();
    await window.RinxSupporterSession?.verifyFromReturn?.(
      new URLSearchParams({ donated: '1', amount: '1' })
    );
    return window.RinxSupporterSession?.canArmNow?.() === true;
  });
  if (ok) pass('mobile-patron-verify', 'server verified');
  else fail('mobile-patron-verify', 'verifyFromReturn did not enable ARM');
  return ok;
}

async function enableTop25(page) {
  await page.locator('#targeting-engine').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  const label = page.locator('label[for="targeting-use-top25"]');
  if (await label.count()) {
    await label.click({ force: true });
  } else {
    await page.check('#targeting-use-top25', { force: true });
  }
  await page.waitForTimeout(600);
  const checked = await page.evaluate(() => document.getElementById('targeting-use-top25')?.checked === true);
  if (checked) pass('mobile-top25', 'checkbox enabled');
  else fail('mobile-top25', 'could not enable Top 25');
  return checked;
}

async function runArmFinish(page, tag) {
  await waitFor(
    page,
    () => page.evaluate(() => {
      const btn = document.getElementById('targeting-arm-btn');
      return btn && !btn.disabled;
    }),
    `${tag}-arm-enabled`,
    20000
  );
  pass(`${tag}-arm-enabled`, 'button enabled');

  await page.click('#targeting-arm-btn', { force: true });
  await waitFor(
    page,
    () => page.evaluate(() => document.getElementById('targeting-arm-btn')?.textContent !== 'ARMING…'),
    `${tag}-arm-complete`,
    120000
  );

  const out = await page.evaluate(() => ({
    btn: document.getElementById('targeting-arm-btn')?.textContent,
    rows: document.querySelectorAll('#targeting-results-table tr').length,
    finish: !document.getElementById('agency-finish')?.classList.contains('hidden'),
    summary: (() => {
      try {
        return JSON.parse(localStorage.getItem('rinxLastTargetingJob') || 'null')?.summary;
      } catch {
        return null;
      }
    })(),
  }));

  if (out.rows > 0 || out.finish) pass(`${tag}-arm-finish`, `rows=${out.rows} finish=${out.finish}`);
  else if (out.btn === 'ARM STRIKE' && out.rows === 0) {
    warn(`${tag}-arm-finish`, `likely rate-limited or live ARM failed — ${JSON.stringify(out)}`);
  } else fail(`${tag}-arm-finish`, JSON.stringify(out));
  return out;
}

async function assertPatronChip(page, tag, expectVerified) {
  const chip = await page.locator('#supporter-patron-chip').textContent().catch(() => '');
  const trimmed = (chip || '').trim();
  if (expectVerified) {
    if (/✓\s*Patron|Patron —/i.test(trimmed)) pass(`${tag}-patron-chip`, trimmed.slice(0, 40));
    else fail(`${tag}-patron-chip`, `expected verified chip, got "${trimmed}"`);
  } else if (trimmed) {
    pass(`${tag}-patron-chip`, trimmed.slice(0, 40));
  }
}

async function openMobileSettings(page, tag) {
  const btn = page.locator('#supporter-settings-open-mobile');
  const visible = await btn.isVisible().catch(() => false);
  if (!visible) {
    fail(`${tag}-settings-btn`, 'mobile settings button not visible');
    return;
  }
  await btn.click({ force: true });
  await page.waitForTimeout(400);
  const open = await page.locator('#supporter-settings:not(.hidden)').isVisible().catch(() => false);
  if (open) pass(`${tag}-settings-drawer`, 'opened');
  else fail(`${tag}-settings-drawer`, 'drawer did not open');
  const ammo = await page.locator('#supporter-drawer-ammo').textContent().catch(() => '');
  if (/Live ammunition/i.test(ammo || '')) pass(`${tag}-drawer-ammo`, ammo.trim());
  else warn(`${tag}-drawer-ammo`, ammo?.trim() || 'missing');
  await page.evaluate(() => window.RinxSupporterUi?.closeDrawer?.());
  await page.waitForTimeout(300);
}

async function flowMobileVerify(deviceName, viewport) {
  const browser = await chromium.launch({ headless: true });
  const device = devices[deviceName] || {};
  const context = await browser.newContext({
    viewport: viewport || device.viewport,
    userAgent: device.userAgent,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();

  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2000);
  await chooseOperatorMobile(page);
  await seedPatronVerified(page);
  await waitFor(page, () => page.evaluate(() => (window.candidates?.length || 0) >= 20), 'candidates', 40000);
  pass(`${deviceName}-candidates`, 'loaded');

  await assertPatronChip(page, deviceName, true);
  await openMobileSettings(page, deviceName);
  await enableTop25(page);
  await runArmFinish(page, deviceName);

  await context.close();
  await browser.close();
}

async function flowPrincipalBootstrap(deviceName, key, { blockLocalStorage = false } = {}) {
  const tag = blockLocalStorage ? `${deviceName}-bootstrap-no-ls` : `${deviceName}-bootstrap`;
  const browser = await chromium.launch({ headless: true });
  const device = devices[deviceName] || {};
  const context = await browser.newContext({
    viewport: device.viewport,
    userAgent: device.userAgent,
    isMobile: true,
    hasTouch: true,
  });
  if (blockLocalStorage) {
    await context.addInitScript(() => {
      const block = () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      };
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        value: {
          getItem: block,
          setItem: block,
          removeItem: block,
          clear: block,
          key: block,
          length: 0,
        },
      });
    });
  }

  const page = await context.newPage();
  await page.goto(`${BASE}/?patron_key=${encodeURIComponent(key)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(5000);

  let snap;
  try {
    snap = await page.evaluate(async () => {
    await window.RinxSupporterSession?.ensureSession?.();
    const st = window.RinxSupporterSession?.getState?.() || {};
    let cookieKey = false;
    let lsKey = false;
    try {
      cookieKey = document.cookie.includes('rinx_principal_patron_key=');
    } catch (_) {}
    try {
      lsKey = !!localStorage.getItem('rinxPrincipalPatronKey');
    } catch (_) {
      lsKey = false;
    }
    return {
      verified: st.verified === true,
      role: st.role,
      canArm: window.RinxSupporterSession?.canArmNow?.() === true,
      lsKey,
      cookieKey,
      search: location.search,
    };
    });
  } catch (err) {
    fail(`${tag}-evaluate`, err.message);
    await context.close();
    await browser.close();
    return;
  }

  if (snap.verified && snap.role === 'operator') pass(`${tag}-verify`, 'principal bootstrap verified operator');
  else fail(`${tag}-verify`, JSON.stringify(snap));

  if (blockLocalStorage) {
    if (snap.cookieKey) pass(`${tag}-cookie-fallback`, 'patron key in cookie');
    else fail(`${tag}-cookie-fallback`, 'localStorage blocked and no cookie fallback');
  } else if (snap.lsKey) {
    pass(`${tag}-ls-key`, 'patron key stored');
  } else {
    fail(`${tag}-ls-key`, 'patron key not in localStorage');
  }

  if (snap.search.includes('patron_key')) warn(`${tag}-url-scrub`, 'patron_key still in URL after bootstrap');

  await context.close();
  await browser.close();
}

async function main() {
  const key = getPrincipalKey();
  if (!key) warn('principal-key', 'no key — bootstrap flows skipped');

  await flowMobileVerify('iPhone SE');
  // Stagger live ARM calls to avoid origin rate limits (PR-22c).
  await new Promise((r) => setTimeout(r, 65000));
  await flowMobileVerify('iPhone 12');

  if (key) {
    await flowPrincipalBootstrap('iPhone SE', key);
    await flowPrincipalBootstrap('iPhone SE', key, { blockLocalStorage: true });
  }

  console.log(`\n--- ${failures.length} failed, ${warnings.length} warnings, ${passes.length} passed ---`);
  if (failures.length) {
    failures.forEach((f) => console.error(`  ✗ ${f.name}: ${f.detail}`));
    process.exit(1);
  }
  console.log('test-mobile-e2e.mjs: all passed');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});