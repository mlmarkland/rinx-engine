import { chromium } from 'playwright';

const url = process.argv[2] || 'https://www.rinx.win/#battle-map';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const logs = [];
page.on('console', (msg) => logs.push(`[${msg.type()}] ${msg.text()}`));
page.on('pageerror', (err) => logs.push(`[pageerror] ${err.message}`));

await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(8000);

const status = await page.locator('#map-live-status').textContent().catch(() => '');
const mapHtml = await page.locator('#cd-map').innerHTML().catch(() => '');
const hasLeaflet = await page.evaluate(() => !!window.L && !!window.districtMap?.isReady?.());

console.log('URL:', url);
console.log('map-live-status:', status?.trim());
console.log('districtMap ready:', hasLeaflet);
console.log('cd-map snippet:', mapHtml.slice(0, 200).replace(/\s+/g, ' '));
console.log('--- console ---');
logs.filter((l) => /RINX|map|Geo|Worker|district|failed|error/i.test(l)).forEach((l) => console.log(l));

await browser.close();