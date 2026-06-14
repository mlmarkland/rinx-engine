#!/usr/bin/env node
import { chromium, devices } from 'playwright';
import { execSync } from 'child_process';

const KEY = process.env.RINX_PRINCIPAL_PATRON_KEY || JSON.parse(
  execSync(
    'aws secretsmanager get-secret-value --secret-id rinx/principal-patron-key --region us-east-1 --query SecretString --output text',
    { encoding: 'utf8' }
  )
).key;

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ ...devices['iPhone SE'], hasTouch: true });
await ctx.addInitScript(() => {
  const block = () => {
    throw new DOMException('insecure', 'SecurityError');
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
const page = await ctx.newPage();
await page.goto(`https://www.rinx.win/?patron_key=${encodeURIComponent(KEY)}`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(6000);

const snap = await page.evaluate(async () => {
  try {
    await window.RinxSupporterSession?.ensureSession?.();
    const st = window.RinxSupporterSession?.getState?.() || {};
    return {
      ok: true,
      verified: st.verified === true,
      role: st.role,
      canArm: window.RinxSupporterSession?.canArmNow?.() === true,
      cookie: document.cookie.includes('rinx_principal_patron_key='),
    };
  } catch (e) {
    return { ok: false, err: String(e?.message || e) };
  }
});

console.log(JSON.stringify(snap, null, 2));
await browser.close();
process.exit(snap.ok && snap.verified && snap.canArm ? 0 : 1);