/**
 * Merge tailwind + styles + theme into one render-blocking stylesheet.
 * Run: node scripts/build-app-css.mjs  (also called from build-deploy.mjs)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'css', 'app.css');

const PARTS = [
  { file: 'css/tailwind.css', label: 'tailwind.css' },
  { file: 'styles.css', label: 'styles.css' },
  { file: 'theme.css', label: 'theme.css' }
];

export function buildAppCss() {
  const chunks = [`/* RINX app.css — built ${new Date().toISOString()} */`];
  for (const { file, label } of PARTS) {
    const src = path.join(ROOT, file);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing ${file} — run build:css first if tailwind.css is absent`);
    }
    chunks.push(`\n/* --- ${label} --- */\n`);
    chunks.push(fs.readFileSync(src, 'utf8'));
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, chunks.join(''));
  const kb = (fs.statSync(OUT).size / 1024).toFixed(1);
  console.log(`app.css: ${kb} KB (${PARTS.map((p) => p.label).join(' + ')})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildAppCss();
}